import { FieldValue } from 'firebase-admin/firestore';
import type { TradeTriggerSchedulerStatus, TradeTriggerWatchdogStatus } from '../../src/types/trading.js';
import { OWNER_EMAIL } from './auth.js';
import {
  getFirebaseAdminAuth,
  getFirebaseAdminFirestore,
  getTelegramAccountLink,
} from './firebaseAdmin.js';
import {
  countRecentTradeTriggerDeliveryFailures,
  getRecentTradeTriggerDeliveryFailureCount,
  getTradeTriggerSchedulerStatus,
} from './tradeTriggerScheduler.js';

const SCHEDULER_STATE = 'tradeTriggerScheduler';
const WATCHDOG_STATE = 'tradeTriggerWatchdog';
const STATE_ID = 'global';
const HEARTBEAT_STALE_MS = 3 * 60_000;
const CONSECUTIVE_FAILURE_THRESHOLD = 3;
const DELIVERY_FAILURE_THRESHOLD = 3;
const NOTIFICATION_LEASE_MS = 2 * 60_000;
const NOTIFICATION_RETRY_MS = 5 * 60_000;
const MAX_NOTIFICATION_RETRY_MS = 15 * 60_000;

export type TradeTriggerWatchdogIssue =
  | 'HEARTBEAT_STALE'
  | 'SCHEDULER_ERRORS'
  | 'QUOTE_FAILURES'
  | 'DELIVERY_FAILURES';

interface SchedulerObservationState {
  firstCheckedAt?: number;
  lastObservedRunAt?: number;
  consecutiveSchedulerFailures?: number;
  consecutiveQuoteFailures?: number;
}

export interface TradeTriggerWatchdogObservation {
  firstCheckedAt: number;
  lastObservedRunAt?: number;
  consecutiveSchedulerFailures: number;
  consecutiveQuoteFailures: number;
  recentDeliveryFailures: number;
  currentIssues: TradeTriggerWatchdogIssue[];
}

export function getTradeTriggerWatchdogNotificationKey(
  currentIssueKey: string,
  lastNotifiedIssueKey: string
): string {
  if (currentIssueKey) return 'ISSUE';
  return lastNotifiedIssueKey ? `RECOVERED:${lastNotifiedIssueKey}` : '';
}

export interface WatchdogTelegramResult {
  status: 'SENT' | 'FAILED' | 'UNKNOWN';
  retryable: boolean;
  error?: string;
  retryAfterMs?: number;
}

export type WatchdogTelegramSender = (
  chatId: string,
  message: string
) => Promise<WatchdogTelegramResult>;

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

function textValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isNotificationStatus(
  value: unknown
): value is NonNullable<TradeTriggerWatchdogStatus['notificationStatus']> {
  return (
    value === 'SENDING' ||
    value === 'SENT' ||
    value === 'FAILED' ||
    value === 'UNKNOWN'
  );
}

export function observeTradeTriggerHealth(
  scheduler: TradeTriggerSchedulerStatus,
  previous: SchedulerObservationState,
  now: number,
  recentDeliveryFailures = countRecentTradeTriggerDeliveryFailures(
    scheduler.deliveries,
    now
  )
): TradeTriggerWatchdogObservation {
  const firstCheckedAt = numberValue(previous.firstCheckedAt) ?? now;
  const lastRunAt = numberValue(scheduler.lastRunAt);
  const previousObservedRunAt = numberValue(previous.lastObservedRunAt);
  const isNewRun =
    lastRunAt !== undefined &&
    (previousObservedRunAt === undefined || lastRunAt > previousObservedRunAt);

  const consecutiveSchedulerFailures = isNewRun
    ? scheduler.lastError?.trim()
      ? (numberValue(previous.consecutiveSchedulerFailures) ?? 0) + 1
      : 0
    : numberValue(previous.consecutiveSchedulerFailures) ?? 0;
  const consecutiveQuoteFailures = isNewRun
    ? scheduler.scannedTrades > 0 && scheduler.staleQuotes > 0
      ? (numberValue(previous.consecutiveQuoteFailures) ?? 0) + 1
      : 0
    : numberValue(previous.consecutiveQuoteFailures) ?? 0;
  const heartbeatIsStale =
    lastRunAt === undefined
      ? now - firstCheckedAt > HEARTBEAT_STALE_MS
      : now - lastRunAt > HEARTBEAT_STALE_MS;

  const currentIssues: TradeTriggerWatchdogIssue[] = [];
  if (heartbeatIsStale) currentIssues.push('HEARTBEAT_STALE');
  if (consecutiveSchedulerFailures >= CONSECUTIVE_FAILURE_THRESHOLD) {
    currentIssues.push('SCHEDULER_ERRORS');
  }
  if (consecutiveQuoteFailures >= CONSECUTIVE_FAILURE_THRESHOLD) {
    currentIssues.push('QUOTE_FAILURES');
  }
  if (recentDeliveryFailures >= DELIVERY_FAILURE_THRESHOLD) {
    currentIssues.push('DELIVERY_FAILURES');
  }

  return {
    firstCheckedAt,
    ...(lastRunAt !== undefined
      ? { lastObservedRunAt: Math.max(lastRunAt, previousObservedRunAt ?? 0) }
      : previousObservedRunAt !== undefined
        ? { lastObservedRunAt: previousObservedRunAt }
        : {}),
    consecutiveSchedulerFailures,
    consecutiveQuoteFailures,
    recentDeliveryFailures,
    currentIssues,
  };
}

function issueDescription(issue: TradeTriggerWatchdogIssue): string {
  switch (issue) {
    case 'HEARTBEAT_STALE':
      return 'No trade scheduler check has completed in over three minutes.';
    case 'SCHEDULER_ERRORS':
      return 'The trade scheduler has failed three consecutive checks.';
    case 'QUOTE_FAILURES':
      return 'Trade quotes have been stale on three consecutive checks.';
    case 'DELIVERY_FAILURES':
      return 'At least three trade alert deliveries failed in the last ten minutes.';
  }
}

function buildNotificationMessage(
  issueKey: string,
  lastRunAt: number | undefined
): string {
  if (!issueKey) {
    return 'FBM FOREX trade alert monitoring has recovered.';
  }
  const issues = issueKey
    .split('|')
    .filter((issue): issue is TradeTriggerWatchdogIssue =>
      [
        'HEARTBEAT_STALE',
        'SCHEDULER_ERRORS',
        'QUOTE_FAILURES',
        'DELIVERY_FAILURES',
      ].includes(issue)
    );
  return [
    'FBM FOREX trade alert watchdog needs attention:',
    ...issues.map((issue) => `- ${issueDescription(issue)}`),
    lastRunAt === undefined
      ? 'No scheduler heartbeat has been recorded.'
      : `Last scheduler check: ${new Date(lastRunAt).toISOString()}`,
  ].join('\n');
}

async function getOwnerTelegramChatId(): Promise<string> {
  const owner = await getFirebaseAdminAuth().getUserByEmail(OWNER_EMAIL);
  const account = await getTelegramAccountLink(owner.uid);
  if (!account || !account.allowsWriteToPm) {
    throw new Error(
      'Connect Telegram from the owner account and start the bot to receive watchdog DMs.'
    );
  }
  return account.telegramUserId;
}

function notificationRetryDelay(result: WatchdogTelegramResult): number {
  const requestedDelay = numberValue(result.retryAfterMs);
  return Math.min(
    MAX_NOTIFICATION_RETRY_MS,
    Math.max(NOTIFICATION_RETRY_MS, requestedDelay ?? NOTIFICATION_RETRY_MS)
  );
}

export function getTradeTriggerWatchdogNotificationRetryAt(
  result: WatchdogTelegramResult,
  finishedAt: number
): number | undefined {
  return result.status === 'FAILED' && result.retryable
    ? finishedAt + notificationRetryDelay(result)
    : undefined;
}

export async function runTradeTriggerWatchdog(
  sendTelegramMessage: WatchdogTelegramSender,
  now = Date.now()
): Promise<{
  ok: boolean;
  currentIssues: TradeTriggerWatchdogIssue[];
  notificationStatus?: string;
  notificationError?: string;
  notificationRetryAt?: number;
}> {
  const firestore = getFirebaseAdminFirestore();
  const [status, recentDeliveryFailures] = await Promise.all([
    getTradeTriggerSchedulerStatus(),
    getRecentTradeTriggerDeliveryFailureCount(now),
  ]);
  const schedulerRef = firestore.collection(SCHEDULER_STATE).doc(STATE_ID);
  const watchdogRef = firestore.collection(WATCHDOG_STATE).doc(STATE_ID);

  const claim = await firestore.runTransaction(async (transaction) => {
    const [schedulerSnapshot, watchdogSnapshot] = await Promise.all([
      transaction.get(schedulerRef),
      transaction.get(watchdogRef),
    ]);
    const schedulerData = schedulerSnapshot.data() || {};
    const previous = watchdogSnapshot.data() || {};
    const scheduler: TradeTriggerSchedulerStatus = {
      ...(numberValue(schedulerData.lastRunAt) !== undefined
        ? { lastRunAt: numberValue(schedulerData.lastRunAt) }
        : {}),
      ...(typeof schedulerData.lastError === 'string'
        ? { lastError: schedulerData.lastError }
        : {}),
      scannedTrades: numberValue(schedulerData.scannedTrades) ?? 0,
      freshQuotes: numberValue(schedulerData.freshQuotes) ?? 0,
      staleQuotes: numberValue(schedulerData.staleQuotes) ?? 0,
      queuedTriggers: numberValue(schedulerData.queuedTriggers) ?? 0,
      deliveries: status.deliveries,
    };
    const observation = observeTradeTriggerHealth(
      scheduler,
      {
        firstCheckedAt: numberValue(previous.firstCheckedAt),
        lastObservedRunAt: numberValue(previous.lastObservedRunAt),
        consecutiveSchedulerFailures: numberValue(
          previous.consecutiveSchedulerFailures
        ),
        consecutiveQuoteFailures: numberValue(previous.consecutiveQuoteFailures),
      },
      now,
      recentDeliveryFailures
    );
    const issueKey = observation.currentIssues.join('|');
    const lastNotifiedIssueKey = textValue(previous.lastNotifiedIssueKey);
    const notificationKey = getTradeTriggerWatchdogNotificationKey(
      issueKey,
      lastNotifiedIssueKey
    );
    const lastNotificationKey = textValue(previous.lastNotificationKey);
    const notificationStatus = textValue(previous.notificationStatus);
    const notificationLeaseUntil =
      numberValue(previous.notificationLeaseUntil) ?? 0;
    const notificationRetryAt = numberValue(previous.notificationRetryAt) ?? 0;
    const observationUpdate = {
      ...observation,
      currentIssues: observation.currentIssues,
      lastCheckedAt: now,
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (!notificationKey) {
      transaction.set(watchdogRef, observationUpdate, { merge: true });
      return {
        action: 'NONE' as const,
        observation,
        notificationStatus: textValue(previous.notificationStatus) || undefined,
      };
    }

    if (notificationStatus === 'SENDING') {
      if (notificationLeaseUntil > now) {
        transaction.set(watchdogRef, observationUpdate, { merge: true });
        return {
          action: 'IN_PROGRESS' as const,
          observation,
          notificationStatus: 'SENDING',
        };
      }
      transaction.set(
        watchdogRef,
        {
          ...observationUpdate,
          notificationStatus: 'UNKNOWN',
          notificationError:
            'Notification lease expired; delivery outcome is unknown and was not retried.',
          notificationLeaseUntil: FieldValue.delete(),
        },
        { merge: true }
      );
      return {
        action: 'UNKNOWN' as const,
        observation,
        notificationStatus: 'UNKNOWN',
        error:
          'Notification delivery outcome is unknown; automatic retry was stopped.',
      };
    }

    if (lastNotificationKey === notificationKey) {
      if (notificationStatus === 'SENT' || notificationStatus === 'UNKNOWN') {
        transaction.set(watchdogRef, observationUpdate, { merge: true });
        return {
          action: notificationStatus === 'SENT' ? 'NONE' as const : 'UNKNOWN' as const,
          observation,
          notificationStatus,
          error: textValue(previous.notificationError) || undefined,
        };
      }
      if (notificationStatus === 'FAILED' && notificationRetryAt > now) {
        transaction.set(watchdogRef, observationUpdate, { merge: true });
        return {
          action: 'RETRY_WAIT' as const,
          observation,
          notificationStatus: 'FAILED',
          error: textValue(previous.notificationError) || undefined,
          retryAt: notificationRetryAt,
        };
      }
      if (notificationStatus === 'FAILED' && notificationRetryAt === 0) {
        transaction.set(watchdogRef, observationUpdate, { merge: true });
        return {
          action: 'FAILED' as const,
          observation,
          notificationStatus: 'FAILED',
          error: textValue(previous.notificationError) || undefined,
        };
      }
    }

    transaction.set(
      watchdogRef,
      {
        ...observationUpdate,
        lastNotificationKey: notificationKey,
        notificationStatus: 'SENDING',
        notificationLeaseUntil: now + NOTIFICATION_LEASE_MS,
        notificationLastAttemptAt: now,
        notificationRetryAt: FieldValue.delete(),
        notificationError: FieldValue.delete(),
      },
      { merge: true }
    );
    return {
      action: 'SEND' as const,
      observation,
      notificationKey,
      issueKey,
      lastRunAt: scheduler.lastRunAt,
    };
  });

  if (claim.action === 'NONE' || claim.action === 'IN_PROGRESS') {
    return {
      ok: true,
      currentIssues: claim.observation.currentIssues,
      ...(claim.notificationStatus
        ? { notificationStatus: claim.notificationStatus }
        : {}),
    };
  }
  if (
    claim.action === 'RETRY_WAIT' ||
    claim.action === 'UNKNOWN' ||
    claim.action === 'FAILED'
  ) {
    return {
      ok: true,
      currentIssues: claim.observation.currentIssues,
      notificationStatus: claim.action === 'UNKNOWN' ? 'UNKNOWN' : 'FAILED',
      ...(claim.error ? { notificationError: claim.error } : {}),
      ...(claim.action === 'RETRY_WAIT'
        ? { notificationRetryAt: claim.retryAt }
        : {}),
    };
  }
  if (claim.action !== 'SEND') {
    throw new Error('Trade alert watchdog reached an unexpected notification state.');
  }

  let result: WatchdogTelegramResult;
  try {
    const chatId = await getOwnerTelegramChatId();
    try {
      result = await sendTelegramMessage(
        chatId,
        buildNotificationMessage(claim.issueKey, claim.lastRunAt)
      );
    } catch {
      result = {
        status: 'UNKNOWN',
        retryable: false,
        error:
          'Telegram notification outcome is unknown; automatic retry was stopped.',
      };
    }
  } catch (error) {
    result = {
      status: 'FAILED',
      retryable: true,
      error:
        error instanceof Error
          ? error.message
          : 'Unable to resolve the owner Telegram account.',
    };
  }

  const finishedAt = Date.now();
  const notificationError = result.error?.slice(0, 500);
  const retryAt = getTradeTriggerWatchdogNotificationRetryAt(
    result,
    finishedAt
  );
  await firestore.runTransaction(async (transaction) => {
    const current = await transaction.get(watchdogRef);
    if (
      current.get('lastNotificationKey') !== claim.notificationKey ||
      current.get('notificationStatus') !== 'SENDING'
    ) {
      return;
    }
    transaction.set(
      watchdogRef,
      {
        notificationStatus: result.status,
        notificationAt: finishedAt,
        notificationLeaseUntil: FieldValue.delete(),
        notificationRetryAt: retryAt ?? FieldValue.delete(),
        notificationError: notificationError || FieldValue.delete(),
        ...(result.status === 'SENT'
          ? { lastNotifiedIssueKey: claim.issueKey }
          : {}),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  });

  return {
    ok: result.status === 'SENT',
    currentIssues: claim.observation.currentIssues,
    notificationStatus: result.status,
    ...(notificationError ? { notificationError } : {}),
    ...(retryAt !== undefined ? { notificationRetryAt: retryAt } : {}),
  };
}

export async function getTradeTriggerWatchdogStatus(): Promise<TradeTriggerWatchdogStatus> {
  const snapshot = await getFirebaseAdminFirestore()
    .collection(WATCHDOG_STATE)
    .doc(STATE_ID)
    .get();
  const state = snapshot.data() || {};
  return {
    ...(numberValue(state.lastCheckedAt) !== undefined
      ? { lastCheckedAt: numberValue(state.lastCheckedAt) }
      : {}),
    currentIssues: Array.isArray(state.currentIssues)
      ? state.currentIssues.filter(
          (issue): issue is string => typeof issue === 'string'
        )
      : [],
    consecutiveSchedulerFailures:
      numberValue(state.consecutiveSchedulerFailures) ?? 0,
    consecutiveQuoteFailures: numberValue(state.consecutiveQuoteFailures) ?? 0,
    recentDeliveryFailures: numberValue(state.recentDeliveryFailures) ?? 0,
    ...(numberValue(state.notificationAt) !== undefined
      ? { lastNotificationAt: numberValue(state.notificationAt) }
      : {}),
    ...(isNotificationStatus(state.notificationStatus)
      ? { notificationStatus: state.notificationStatus }
      : {}),
    ...(typeof state.notificationError === 'string'
      ? { notificationError: state.notificationError }
      : {}),
    ...(numberValue(state.notificationRetryAt) !== undefined
      ? { notificationRetryAt: numberValue(state.notificationRetryAt) }
      : {}),
  };
}
