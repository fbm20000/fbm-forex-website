import { createHash } from 'node:crypto';
import {
  FieldValue,
  type DocumentReference,
  type Firestore,
} from 'firebase-admin/firestore';
import type {
  OrderType,
  TelegramTargetChannel,
  TradeTriggerDeliveryStatus,
  TradeTriggerSchedulerStatus,
  TradeStatus,
  TradeTimelineEvent,
  TradeTimelineKind,
} from '../../src/types/trading.js';
import { calculateLiveTradeMetrics } from '../../src/utils/liveTradeMetrics.js';
import { isLiveQuoteFresh } from '../../src/utils/quoteFreshness.js';
import { canApplyOwnerCompletion } from '../../src/utils/tradeCompletionClaim.js';
import type { DispatchPayload } from './telegram.js';
import { dispatchOwnerAlerts } from './telegram.js';
import { OWNER_EMAIL } from './auth.js';
import { getFirebaseAdminFirestore } from './firebaseAdmin.js';
import { getLiveQuotesPayload } from './quotes.js';

const DELIVERIES = 'tradeAlertDeliveries';
const SCHEDULER_STATE = 'tradeTriggerScheduler';
const SCHEDULER_STATE_ID = 'global';
const ACTIVE_STATUSES: TradeStatus[] = ['ACTIVE', 'IN_PROFIT', 'TP1_HIT'];
const MAX_SYMBOLS_PER_QUOTE_REQUEST = 25;
const MAX_PENDING_DELIVERIES_PER_RUN = 50;
const MAX_DELIVERY_ATTEMPTS = 5;
const MAX_RETRY_AGE_MS = 20 * 60_000;
const DELIVERY_LEASE_MS = 2 * 60_000;
const RETRY_DELAYS_MS = [30_000, 90_000, 180_000, 300_000];
const DELIVERY_RETENTION_MS = 30 * 24 * 60 * 60_000;
const DELIVERY_FAILURE_WINDOW_MS = 10 * 60_000;
const DELIVERY_FAILURE_FUTURE_GRACE_MS = 60_000;
const DELIVERY_FAILURE_STATUSES = [
  'PENDING',
  'FAILED',
  'PARTIAL',
  'UNKNOWN',
  'BLOCKED',
] as const;

export interface RecentTradeTriggerDeliveryFailureQueryBounds {
  statuses: typeof DELIVERY_FAILURE_STATUSES;
  lastAttemptAtFrom: number;
  lastAttemptAtThrough: number;
}

export function getRecentTradeTriggerDeliveryFailureQueryBounds(
  now: number
): RecentTradeTriggerDeliveryFailureQueryBounds {
  return {
    statuses: DELIVERY_FAILURE_STATUSES,
    lastAttemptAtFrom: now - DELIVERY_FAILURE_WINDOW_MS,
    lastAttemptAtThrough: now + DELIVERY_FAILURE_FUTURE_GRACE_MS,
  };
}

export function countRecentTradeTriggerDeliveryFailures(
  deliveries: Pick<
    TradeTriggerDeliveryStatus,
    'eventId' | 'status' | 'lastAttemptAt'
  >[],
  now: number
): number {
  const bounds = getRecentTradeTriggerDeliveryFailureQueryBounds(now);
  const statuses = new Set<string>(bounds.statuses);
  return new Set(
    deliveries
      .filter(
        (delivery) =>
          statuses.has(delivery.status) &&
          typeof delivery.lastAttemptAt === 'number' &&
          delivery.lastAttemptAt >= bounds.lastAttemptAtFrom &&
          delivery.lastAttemptAt <= bounds.lastAttemptAtThrough
      )
      .map((delivery) => delivery.eventId)
  ).size;
}

export async function getRecentTradeTriggerDeliveryFailureCount(
  now = Date.now()
): Promise<number> {
  const bounds = getRecentTradeTriggerDeliveryFailureQueryBounds(now);
  const snapshot = await getFirebaseAdminFirestore()
    .collection(DELIVERIES)
    .where('status', 'in', [...bounds.statuses])
    .where('lastAttemptAt', '>=', bounds.lastAttemptAtFrom)
    .where('lastAttemptAt', '<=', bounds.lastAttemptAtThrough)
    .count()
    .get();
  return snapshot.data().count;
}

type TradeTrigger =
  | 'SL_HIT'
  | 'TP2_HIT'
  | 'TP1_HIT'
  | 'LIMIT_FILLED'
  | 'NEAR_TP1'
  | 'NEAR_TP2'
  | 'PROFIT_TARGET';

type TradeEventKind =
  | 'OUTCOME_UPDATE'
  | 'LIMIT_FILLED'
  | 'NEAR_TP1'
  | 'NEAR_TP2';

export interface TriggerTrade {
  id: string;
  authorId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  orderType: OrderType;
  timeframe: string;
  status: TradeStatus;
  entryPrice: string;
  stopLoss: string;
  tp1?: string;
  tp2?: string;
  riskPct: string;
  notes: string;
  snapshotUrl?: string;
  outcomeImageUrl?: string;
  isVip: boolean;
  telegramTarget: TelegramTargetChannel;
  autoTriggerAlerts: boolean;
  autoProfitAlertEnabled: boolean;
  autoProfitPips?: number;
  autoProfitMoveSlBe: boolean;
  autoTp1MoveSlBe: boolean;
  autoNearTp1Enabled: boolean;
  autoNearTp2Enabled: boolean;
  autoNearTpBufferPips?: number;
  resultPips?: number;
  partialPips?: number;
  timelineCount: number;
  autoTriggerCycle: number;
  updatedAtMs: number;
}

export interface TradeTriggerPlan {
  trigger: TradeTrigger;
  eventKind: TradeEventKind;
  timelineKind: TradeTimelineKind;
  status: TradeStatus;
  orderType: OrderType;
  stopLoss: string;
  notes: string;
  resultPips?: number;
  partialPips?: number;
  movedToBreakeven: boolean;
  outcomeHint?: 'FULL_TP_HIT' | 'TP2_HIT' | 'BREAKEVEN';
  floatingPips: number;
  formattedPrice: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

function toMillis(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof value.toMillis === 'function'
  ) {
    const millis = (value.toMillis as () => number)();
    return Number.isFinite(millis) ? millis : undefined;
  }
  return undefined;
}

function validStatus(value: unknown): value is TradeStatus {
  return ACTIVE_STATUSES.includes(value as TradeStatus);
}

function validOrderType(value: unknown): value is OrderType {
  return value === 'OFF' || value === 'MARKET' || value === 'LIMIT';
}

function targetChannel(value: unknown): TelegramTargetChannel {
  return value === 'VIP_ONLY' ||
    value === 'FREE_ONLY' ||
    value === 'BOTH' ||
    value === 'AUTO'
    ? value
    : 'AUTO';
}

export function parseTrade(
  id: string,
  raw: Record<string, unknown>,
  vipRaw?: Record<string, unknown>
): TriggerTrade | null {
  if (typeof raw.isVip !== 'boolean') return null;
  const status = raw.status;
  const side = raw.side;
  const orderType = validOrderType(raw.orderType) ? raw.orderType : 'OFF';
  const isVip = raw.isVip;
  const entryPrice = isVip ? text(vipRaw?.entryPrice) : text(raw.entryPrice);
  const stopLoss = isVip ? text(vipRaw?.stopLoss) : text(raw.stopLoss);
  const tp1 = isVip ? text(vipRaw?.tp1) : text(raw.tp1);
  const tp2 = isVip ? text(vipRaw?.tp2) : text(raw.tp2);
  const updatedAtMs = toMillis(raw.updatedAt) ?? toMillis(raw.createdAt) ?? 0;
  if (
    !/^[A-Za-z0-9_-]{1,128}$/.test(id) ||
    !validStatus(status) ||
    (side !== 'BUY' && side !== 'SELL') ||
    !text(raw.symbol) ||
    !text(raw.timeframe) ||
    !entryPrice ||
    !stopLoss ||
    !Number.isFinite(Number(entryPrice.replace(/,/g, ''))) ||
    !Number.isFinite(Number(stopLoss.replace(/,/g, '')))
  ) {
    return null;
  }
  return {
    id,
    authorId: text(raw.authorId, 'system'),
    symbol: text(raw.symbol),
    side,
    orderType,
    timeframe: text(raw.timeframe),
    status,
    entryPrice,
    stopLoss,
    ...(tp1 ? { tp1 } : {}),
    ...(tp2 ? { tp2 } : {}),
    riskPct: text(raw.riskPct, 'Off'),
    notes: isVip ? text(vipRaw?.notes) : text(raw.notes),
    ...(text(isVip ? vipRaw?.snapshotUrl : raw.snapshotUrl)
      ? { snapshotUrl: text(isVip ? vipRaw?.snapshotUrl : raw.snapshotUrl) }
      : {}),
    ...(text(isVip ? vipRaw?.outcomeImageUrl : raw.outcomeImageUrl)
      ? {
          outcomeImageUrl: text(
            isVip ? vipRaw?.outcomeImageUrl : raw.outcomeImageUrl
          ),
        }
      : {}),
    isVip,
    telegramTarget: targetChannel(raw.telegramTarget),
    autoTriggerAlerts: raw.autoTriggerAlerts === true,
    autoProfitAlertEnabled: raw.autoProfitAlertEnabled === true,
    ...(typeof raw.autoProfitPips === 'number' &&
    Number.isFinite(raw.autoProfitPips)
      ? { autoProfitPips: raw.autoProfitPips }
      : {}),
    autoProfitMoveSlBe: raw.autoProfitMoveSlBe === true,
    autoTp1MoveSlBe: raw.autoTp1MoveSlBe !== false,
    autoNearTp1Enabled: raw.autoNearTp1Enabled === true,
    autoNearTp2Enabled: raw.autoNearTp2Enabled === true,
    ...(typeof raw.autoNearTpBufferPips === 'number' &&
    Number.isFinite(raw.autoNearTpBufferPips)
      ? { autoNearTpBufferPips: raw.autoNearTpBufferPips }
      : {}),
    ...(typeof raw.resultPips === 'number' && Number.isFinite(raw.resultPips)
      ? { resultPips: raw.resultPips }
      : {}),
    ...(typeof raw.partialPips === 'number' && Number.isFinite(raw.partialPips)
      ? { partialPips: raw.partialPips }
      : {}),
    timelineCount:
      typeof raw.timelineCount === 'number' && Number.isFinite(raw.timelineCount)
        ? Math.max(0, Math.min(500, Math.trunc(raw.timelineCount)))
        : 0,
    autoTriggerCycle:
      typeof raw.autoTriggerCycle === 'number' &&
      Number.isFinite(raw.autoTriggerCycle)
        ? Math.max(0, Math.trunc(raw.autoTriggerCycle))
        : 0,
    updatedAtMs,
  };
}

export function buildTradeTriggerPlan(
  trade: TriggerTrade,
  livePrice: number
): TradeTriggerPlan | null {
  const metrics = calculateLiveTradeMetrics(
    trade.isVip ? { ...trade, isUnlocked: true } : trade,
    livePrice
  );
  if (!metrics?.trigger) return null;
  const trigger = metrics.trigger as TradeTrigger;
  const isEnabled =
    trigger === 'PROFIT_TARGET'
      ? trade.autoProfitAlertEnabled
      : trigger === 'NEAR_TP1'
      ? trade.autoNearTp1Enabled
      : trigger === 'NEAR_TP2'
      ? trade.autoNearTp2Enabled
      : trade.autoTriggerAlerts;
  if (!isEnabled) return null;

  const cleanPips = (value: number) =>
    Math.max(-100_000, Math.min(100_000, Number(value.toFixed(1))));
  const floatingPips = cleanPips(metrics.floatingPips);
  const entry = Number(trade.entryPrice.replace(/,/g, ''));
  const stop = Number(trade.stopLoss.replace(/,/g, ''));
  const isAtBreakeven =
    Number.isFinite(entry) &&
    Number.isFinite(stop) &&
    Math.abs(entry - stop) <= Math.max(1e-6, Math.abs(entry) * 1e-5);
  const plan: TradeTriggerPlan = {
    trigger,
    eventKind: 'OUTCOME_UPDATE',
    timelineKind: 'RUNNING',
    status: trade.status,
    orderType: trade.orderType,
    stopLoss: trade.stopLoss,
    notes: '',
    movedToBreakeven: false,
    floatingPips,
    formattedPrice: metrics.formattedPrice,
  };

  if (trigger === 'SL_HIT') {
    if (trade.status === 'TP1_HIT' && isAtBreakeven) {
      plan.status = 'CLOSED_WIN';
      plan.timelineKind = 'CLOSED_WIN';
      plan.resultPips = 0;
      plan.partialPips = trade.partialPips;
      plan.outcomeHint = 'BREAKEVEN';
      plan.notes = `Remaining position closed at breakeven near ${metrics.formattedPrice} after TP1.`;
    } else {
      plan.status = 'CLOSED_LOSS';
      plan.timelineKind = 'CLOSED_LOSS';
      plan.resultPips = -Math.abs(floatingPips);
      plan.notes = `Stop Loss hit near ${metrics.formattedPrice}.`;
    }
  } else if (trigger === 'TP2_HIT') {
    const tp2 = typeof trade.tp2 === 'string' && trade.tp2.trim()
      ? Number(trade.tp2.replace(/,/g, ''))
      : NaN;
    const hasValidTp2 = Number.isFinite(tp2) && tp2 > 0;
    const banked = hasValidTp2 && typeof trade.partialPips === 'number'
      ? Math.abs(trade.partialPips)
      : undefined;
    plan.status = 'CLOSED_WIN';
    plan.timelineKind = 'CLOSED_WIN';
    plan.resultPips =
      banked !== undefined
        ? Math.max(0, cleanPips(Math.max(0, floatingPips) - banked))
        : Math.max(0, floatingPips);
    if (banked !== undefined) plan.partialPips = banked;
    if (hasValidTp2) {
      plan.outcomeHint = 'TP2_HIT';
      plan.notes = `TP2 hit near ${metrics.formattedPrice}.`;
    } else {
      plan.outcomeHint = 'FULL_TP_HIT';
      plan.notes = `Full target hit near ${metrics.formattedPrice}.`;
    }
  } else if (trigger === 'TP1_HIT') {
    plan.status = 'TP1_HIT';
    plan.timelineKind = 'TP1_HIT';
    plan.partialPips = Math.max(0, floatingPips);
    plan.movedToBreakeven = trade.autoTp1MoveSlBe;
    if (plan.movedToBreakeven) plan.stopLoss = trade.entryPrice;
    plan.notes = `TP1 hit near ${metrics.formattedPrice} (+${plan.partialPips.toFixed(1)} ${metrics.unitSuffix}).`;
  } else if (trigger === 'LIMIT_FILLED') {
    plan.eventKind = 'LIMIT_FILLED';
    plan.status = 'ACTIVE';
    plan.orderType = 'MARKET';
    plan.notes = `Limit entry filled near ${metrics.formattedPrice}.`;
  } else if (trigger === 'PROFIT_TARGET') {
    plan.status = 'IN_PROFIT';
    plan.resultPips = Math.max(0, floatingPips);
    plan.movedToBreakeven = trade.autoProfitMoveSlBe;
    if (plan.movedToBreakeven) plan.stopLoss = trade.entryPrice;
    plan.notes = `Price reached ${metrics.formattedPrice} (+${Math.max(0, floatingPips)} ${metrics.unitSuffix}).`;
  } else {
    const isTp1 = trigger === 'NEAR_TP1';
    plan.eventKind = isTp1 ? 'NEAR_TP1' : 'NEAR_TP2';
    plan.status = trade.status === 'ACTIVE' ? 'IN_PROFIT' : trade.status;
    plan.resultPips = Math.max(0, floatingPips);
    plan.movedToBreakeven = isAtBreakeven;
    plan.notes = `Price is near ${metrics.formattedPrice}.`;
  }

  return plan;
}

function isAutoTriggerConfigured(trade: TriggerTrade): boolean {
  return (
    trade.autoTriggerAlerts ||
    trade.autoProfitAlertEnabled ||
    trade.autoNearTp1Enabled ||
    trade.autoNearTp2Enabled
  );
}

export function triggerEventId(
  trade: TriggerTrade,
  plan: TradeTriggerPlan
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        id: trade.id,
        cycle: trade.autoTriggerCycle,
        trigger: plan.trigger,
        symbol: trade.symbol,
        side: trade.side,
        orderType: trade.orderType,
        entryPrice: trade.entryPrice,
        stopLoss: trade.stopLoss,
        tp1: trade.tp1,
        tp2: trade.tp2,
      })
    )
    .digest('hex')
    .slice(0, 40);
}

function createDispatchPayload(
  trade: TriggerTrade,
  plan: TradeTriggerPlan,
  eventId: string
): DispatchPayload {
  return {
    alertType: 'TRADE',
    tradeId: trade.id,
    eventKind: plan.eventKind,
    symbol: trade.symbol,
    side: trade.side,
    orderType: plan.orderType,
    timeframe: trade.timeframe,
    status: plan.status,
    entryPrice: trade.entryPrice,
    stopLoss: plan.stopLoss,
    riskPct: trade.riskPct,
    notes: plan.notes,
    movedToBreakeven: plan.movedToBreakeven,
    isVip: trade.isVip,
    targetChannel: trade.telegramTarget,
    floatingPips: plan.floatingPips,
    schedulerEventId: eventId,
    siteUrl: process.env.APP_URL?.trim() || '',
    ...(trade.tp1 ? { tp1: trade.tp1 } : {}),
    ...(trade.tp2 ? { tp2: trade.tp2 } : {}),
    ...(trade.snapshotUrl ? { snapshotUrl: trade.snapshotUrl } : {}),
    ...(trade.outcomeImageUrl
      ? { outcomeImageUrl: trade.outcomeImageUrl }
      : {}),
    ...(plan.resultPips !== undefined ? { resultPips: plan.resultPips } : {}),
    ...(plan.partialPips !== undefined
      ? { partialPips: plan.partialPips }
      : {}),
    ...(plan.outcomeHint ? { outcomeHint: plan.outcomeHint } : {}),
  };
}

function timelineNote(plan: TradeTriggerPlan): string {
  if (plan.trigger === 'SL_HIT' && plan.outcomeHint === 'BREAKEVEN') {
    return plan.notes;
  }
  return plan.notes.slice(0, 1000);
}

export async function queueTrigger(
  firestore: Firestore,
  trade: TriggerTrade,
  plan: TradeTriggerPlan,
  quotePrice: number,
  quoteUpdatedAt: number,
  now: number
): Promise<boolean> {
  const eventId = triggerEventId(trade, plan);
  const tradeRef = firestore.collection('sharedTrades').doc(trade.id);
  const vipRef = firestore.collection('vipPayloads').doc(trade.id);
  const tombstoneRef = firestore.collection('deletedTradeIds').doc(trade.id);
  const deliveryRef = firestore.collection(DELIVERIES).doc(eventId);
  const timelineEventId = `auto_${eventId.slice(0, 24)}`;
  const timelineRef = tradeRef.collection('timeline').doc(timelineEventId);
  const nextTimelineCount = Math.min(500, trade.timelineCount + 1);
  const createdAt = now;
  const dispatchPayload = createDispatchPayload(trade, plan, eventId);

  return firestore.runTransaction(async (transaction) => {
    const tombstone = await transaction.get(tombstoneRef);
    if (tombstone.exists) return false;

    const currentTrade = await transaction.get(tradeRef);
    const existingDelivery = await transaction.get(deliveryRef);
    const currentVip = trade.isVip ? await transaction.get(vipRef) : null;
    if (
      !currentTrade.exists ||
      existingDelivery.exists ||
      !canApplyOwnerCompletion(
        currentTrade.get('status'),
        trade.status,
        toMillis(currentTrade.get('updatedAt')) ??
          toMillis(currentTrade.get('createdAt')) ??
          0,
        trade.updatedAtMs
      )
    ) {
      return false;
    }
    if (trade.isVip && !currentVip?.exists) return false;

    const tradeUpdate: Record<string, unknown> = {
      status: plan.status,
      orderType: plan.orderType,
      resultPips:
        plan.resultPips !== undefined ? plan.resultPips : FieldValue.delete(),
      partialPips:
        plan.partialPips !== undefined ? plan.partialPips : FieldValue.delete(),
      timelineCount: nextTimelineCount,
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (plan.movedToBreakeven) tradeUpdate.stopLoss = plan.stopLoss;
    if (!trade.isVip) tradeUpdate.notes = plan.notes.slice(0, 1000);

    const timelineEvent: TradeTimelineEvent = {
      id: timelineEventId,
      tradeId: trade.id,
      authorId: trade.authorId,
      kind: plan.timelineKind,
      status: plan.status,
      note: timelineNote(plan),
      ...(plan.resultPips !== undefined ? { pips: plan.resultPips } : {}),
      ...(plan.partialPips !== undefined
        ? { partialPips: plan.partialPips }
        : {}),
      ...(plan.movedToBreakeven ? { movedToBreakeven: true } : {}),
      ...(trade.outcomeImageUrl ? { imageUrl: trade.outcomeImageUrl } : {}),
      createdAt,
    };

    transaction.update(tradeRef, tradeUpdate);
    if (trade.isVip && currentVip) {
      const currentTimeline = currentVip.get('timeline');
      const vipTimeline = Array.isArray(currentTimeline)
        ? currentTimeline.filter(isRecord)
        : [];
      transaction.update(vipRef, {
        ...(plan.movedToBreakeven ? { stopLoss: plan.stopLoss } : {}),
        ...(plan.notes ? { notes: plan.notes.slice(0, 1000) } : {}),
        timeline: [...vipTimeline, timelineEvent].slice(-30),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      transaction.set(timelineRef, timelineEvent);
    }
    transaction.create(deliveryRef, {
      eventId,
      tradeId: trade.id,
      symbol: trade.symbol,
      trigger: plan.trigger,
      eventKind: plan.eventKind,
      status: 'PENDING',
      attempts: 0,
      retryable: false,
      payload: dispatchPayload,
      quotePrice,
      quoteUpdatedAt,
      createdAt,
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt: new Date(now + DELIVERY_RETENTION_MS),
    });
    return true;
  });
}

function parseDispatchPayload(
  value: unknown
): (DispatchPayload & { tradeId: string }) | null {
  if (
    !isRecord(value) ||
    value.alertType !== 'TRADE' ||
    typeof value.tradeId !== 'string' ||
    typeof value.symbol !== 'string' ||
    (value.side !== 'BUY' && value.side !== 'SELL')
  ) {
    return null;
  }
  return { ...value, tradeId: value.tradeId };
}

function deletedTradeDeliveryUpdate(): Record<string, unknown> {
  return {
    status: 'BLOCKED',
    retryable: false,
    error: 'Trade was deleted before Telegram delivery.',
    leaseUntil: FieldValue.delete(),
    updatedAt: FieldValue.serverTimestamp(),
  };
}

export function resolveTradeTriggerDeliveryOutcome(
  body: Record<string, unknown>,
  attempts: number,
  createdAt: number,
  now: number
): Record<string, unknown> {
  const telegramStatus = text(body.telegramStatus, 'not_configured');
  const vipTelegramStatus = text(body.vipTelegramStatus, 'not_configured');
  const telegramError = text(body.telegramError);
  const vipTelegramError = text(body.vipTelegramError);
  const anySent =
    telegramStatus === 'sent' || vipTelegramStatus === 'sent';
  const anyFailed =
    telegramStatus === 'failed' || vipTelegramStatus === 'failed';
  const allUnconfigured =
    ['not_configured', 'skipped'].includes(telegramStatus) &&
    ['not_configured', 'skipped'].includes(vipTelegramStatus);
  const retryable =
    body.telegramRetryable === true &&
    attempts < MAX_DELIVERY_ATTEMPTS &&
    now - createdAt <= MAX_RETRY_AGE_MS;
  const error = [telegramError, vipTelegramError].filter(Boolean).join(' | ');

  let status: string;
  let retryAt: number | undefined;
  let shouldRetry = false;
  if (anySent && anyFailed) {
    status = 'PARTIAL';
  } else if (anySent) {
    status = 'SENT';
  } else if (allUnconfigured) {
    status = 'BLOCKED';
  } else if (error.toLowerCase().includes('outcome is unknown')) {
    status = 'UNKNOWN';
  } else if (retryable) {
    status = 'PENDING';
    shouldRetry = true;
    retryAt = now + RETRY_DELAYS_MS[Math.min(attempts - 1, RETRY_DELAYS_MS.length - 1)];
  } else {
    status = 'FAILED';
  }

  return {
    status,
    retryable: shouldRetry,
    ...(retryAt !== undefined ? { retryAt } : {}),
    telegramStatus,
    vipTelegramStatus,
    ...(telegramError ? { telegramError } : {}),
    ...(vipTelegramError ? { vipTelegramError } : {}),
    ...(error ? { error: error.slice(0, 500) } : {}),
    ...(anySent && anyFailed ? { retrySuppressedReason: 'partial delivery; retry would duplicate successful channels' } : {}),
    updatedAt: FieldValue.serverTimestamp(),
  };
}

export async function claimPendingDelivery(
  firestore: Firestore,
  deliveryRef: DocumentReference,
  now: number
): Promise<{
  payload: DispatchPayload & { tradeId: string };
  attempts: number;
  createdAt: number;
} | null> {
  return firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(deliveryRef);
    if (!snapshot.exists) return null;
    const data = snapshot.data() || {};
    const status = text(data.status);
    if (status === 'SENDING') {
      const leaseUntil = typeof data.leaseUntil === 'number' ? data.leaseUntil : 0;
      if (leaseUntil > now) return null;
      transaction.update(deliveryRef, {
        status: 'UNKNOWN',
        retryable: false,
        error: 'Delivery lease expired while sending; outcome is unknown, so it was not retried.',
        updatedAt: FieldValue.serverTimestamp(),
      });
      return null;
    }
    const retryAt = typeof data.retryAt === 'number' ? data.retryAt : 0;
    const createdAt = typeof data.createdAt === 'number' ? data.createdAt : now;
    const attempts = typeof data.attempts === 'number' ? data.attempts : 0;
    if (
      status !== 'PENDING' ||
      retryAt > now
    ) {
      return null;
    }
    if (
      attempts >= MAX_DELIVERY_ATTEMPTS ||
      now - createdAt > MAX_RETRY_AGE_MS
    ) {
      transaction.update(deliveryRef, {
        status: 'FAILED',
        retryable: false,
        error: 'Automatic retry limit reached.',
        updatedAt: FieldValue.serverTimestamp(),
      });
      return null;
    }
    const payload = parseDispatchPayload(data.payload);
    if (!payload) {
      transaction.update(deliveryRef, {
        status: 'FAILED',
        retryable: false,
        error: 'Stored automatic trade alert payload is invalid.',
        updatedAt: FieldValue.serverTimestamp(),
      });
      return null;
    }
    const tombstone = await transaction.get(
      firestore.collection('deletedTradeIds').doc(payload.tradeId)
    );
    if (tombstone.exists) {
      transaction.update(deliveryRef, deletedTradeDeliveryUpdate());
      return null;
    }
    const nextAttempt = attempts + 1;
    transaction.update(deliveryRef, {
      status: 'SENDING',
      attempts: nextAttempt,
      retryable: false,
      lastAttemptAt: now,
      leaseUntil: now + DELIVERY_LEASE_MS,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { payload, attempts: nextAttempt, createdAt };
  });
}

async function authorizeDeliveryDispatch(
  firestore: Firestore,
  deliveryRef: DocumentReference,
  tradeId: string
): Promise<boolean> {
  return firestore.runTransaction(async (transaction) => {
    const delivery = await transaction.get(deliveryRef);
    const tombstone = await transaction.get(
      firestore.collection('deletedTradeIds').doc(tradeId)
    );
    if (!delivery.exists || delivery.get('status') !== 'SENDING') return false;
    if (!tombstone.exists) return true;
    transaction.update(deliveryRef, deletedTradeDeliveryUpdate());
    return false;
  });
}

async function settleDelivery(
  firestore: Firestore,
  deliveryRef: DocumentReference,
  attempts: number,
  createdAt: number,
  now: number,
  outcome: Record<string, unknown>
): Promise<void> {
  await firestore.runTransaction(async (transaction) => {
    const delivery = await transaction.get(deliveryRef);
    if (!delivery.exists || delivery.get('status') !== 'SENDING') return;
    transaction.update(deliveryRef, {
      ...resolveTradeTriggerDeliveryOutcome(outcome, attempts, createdAt, now),
      lastAttemptAt: now,
      leaseUntil: FieldValue.delete(),
    });
  });
}

export async function sendPendingDeliveries(
  firestore: Firestore,
  now: number,
  dispatchAlerts: typeof dispatchOwnerAlerts = dispatchOwnerAlerts
): Promise<number> {
  const snapshot = await firestore
    .collection(DELIVERIES)
    .where('status', '==', 'PENDING')
    .limit(MAX_PENDING_DELIVERIES_PER_RUN)
    .get();
  let sentCount = 0;
  const ownerUser = {
    uid: 'trade-trigger-scheduler',
    email: OWNER_EMAIL,
    emailVerified: true,
  };

  for (const document of snapshot.docs) {
    const deliveryRef = document.ref;
    const claimed = await claimPendingDelivery(firestore, deliveryRef, now);
    if (!claimed) continue;
    const payload =
      claimed.attempts > 1
        ? { ...claimed.payload, suppressWebPush: true }
        : claimed.payload;
    const canDispatch = await authorizeDeliveryDispatch(
      firestore,
      deliveryRef,
      payload.tradeId
    );
    if (!canDispatch) continue;
    let response: Record<string, unknown>;
    try {
      const dispatch = await dispatchAlerts({
        ownerUser,
        body: payload,
        requestOriginMeta: {
          host: process.env.APP_URL
            ? new URL(process.env.APP_URL).host
            : undefined,
          protocol: 'https',
        },
      });
      response = dispatch.body;
      if (dispatch.status >= 400) {
        response = {
          ...dispatch.body,
          telegramError:
            typeof dispatch.body.error === 'string'
              ? dispatch.body.error
              : `Telegram dispatcher returned HTTP ${dispatch.status}.`,
        };
      }

    } catch (error) {
      response = {
        telegramStatus: 'failed',
        vipTelegramStatus: 'failed',
        telegramError:
          error instanceof Error ? error.message : 'Telegram dispatch failed.',
      };
    }
    const outcome = resolveTradeTriggerDeliveryOutcome(
      response,
      claimed.attempts,
      claimed.createdAt,
      now
    );
    if (outcome.status === 'SENT' || outcome.status === 'PARTIAL') sentCount += 1;
    await settleDelivery(
      firestore,
      deliveryRef,
      claimed.attempts,
      claimed.createdAt,
      now,
      response
    );
  }
  return sentCount;
}

export async function settleOwnerDelivery(
  firestore: Firestore,
  eventId: string,
  attempts: number,
  createdAt: number,
  now: number,
  outcome: Record<string, unknown>
): Promise<void> {
  const deliveryRef = firestore.collection(DELIVERIES).doc(eventId);
  const telegramStatus = text(outcome.telegramStatus, 'not_configured');
  const vipTelegramStatus = text(outcome.vipTelegramStatus, 'not_configured');
  const telegramError = text(outcome.telegramError);
  const vipTelegramError = text(outcome.vipTelegramError);
  const error = [telegramError, vipTelegramError].filter(Boolean).join(' | ');
  const anySent =
    telegramStatus === 'sent' || vipTelegramStatus === 'sent';
  const anyFailed =
    telegramStatus === 'failed' || vipTelegramStatus === 'failed';
  const allUnconfigured =
    ['not_configured', 'skipped'].includes(telegramStatus) &&
    ['not_configured', 'skipped'].includes(vipTelegramStatus);
  const ambiguous =
    /fetch|network|timeout|abort|ECONN|ENOTFOUND|socket/i.test(error);
  const retryableHttp =
    /HTTP (408|429|5\d\d)/i.test(error);
  const baseOutcome =
    anySent || anyFailed || allUnconfigured
      ? resolveTradeTriggerDeliveryOutcome(
          outcome,
          attempts,
          createdAt,
          now
        )
      : {};
  const update =
    anySent || allUnconfigured
      ? baseOutcome
      : ambiguous
        ? {
            status: 'UNKNOWN',
            retryable: false,
            error:
              'Telegram response was ambiguous after a network/timeout failure; it was not retried.',
          }
        : retryableHttp
          ? {
              status: 'PENDING',
              retryable: true,
              retryAt: now + RETRY_DELAYS_MS[0],
              error,
            }
          : {
              status: 'FAILED',
              retryable: false,
              error,
            };
  await firestore.runTransaction(async (transaction) => {
    const delivery = await transaction.get(deliveryRef);
    if (!delivery.exists || delivery.get('status') !== 'SENDING') return;
    transaction.update(deliveryRef, {
      ...update,
      attempts,
      lastAttemptAt: now,
      leaseUntil: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
}

async function markExpiredDeliveryLeases(
  firestore: Firestore,
  now: number
): Promise<void> {
  const snapshot = await firestore
    .collection(DELIVERIES)
    .where('status', '==', 'SENDING')
    .limit(MAX_PENDING_DELIVERIES_PER_RUN)
    .get();
  const batch = firestore.batch();
  let writes = 0;
  for (const document of snapshot.docs) {
    const leaseUntil = document.get('leaseUntil');
    if (typeof leaseUntil === 'number' && leaseUntil < now) {
      batch.update(document.ref, {
        status: 'UNKNOWN',
        retryable: false,
        error: 'Delivery lease expired while sending; outcome is unknown, so it was not retried.',
        updatedAt: FieldValue.serverTimestamp(),
      });
      writes += 1;
    }
  }
  if (writes > 0) await batch.commit();
}

async function cleanOldDeliveries(
  firestore: Firestore,
  now: number
): Promise<void> {
  const snapshot = await firestore
    .collection(DELIVERIES)
    .where('expiresAt', '<=', new Date(now))
    .limit(100)
    .get();
  if (snapshot.empty) return;
  const batch = firestore.batch();
  snapshot.docs.forEach((document) => batch.delete(document.ref));
  await batch.commit();
}

async function writeSchedulerHeartbeat(
  firestore: Firestore,
  now: number,
  metrics: {
    scannedTrades: number;
    freshQuotes: number;
    staleQuotes: number;
    queuedTriggers: number;
  },
  error?: string
): Promise<void> {
  await firestore
    .collection(SCHEDULER_STATE)
    .doc(SCHEDULER_STATE_ID)
    .set(
      {
        lastRunAt: now,
        ...metrics,
        ...(error ? { lastError: error.slice(0, 500) } : { lastError: FieldValue.delete() }),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
}

export async function runScheduledTradeTriggers(
  now = Date.now()
): Promise<{
  ok: boolean;
  scannedTrades: number;
  freshQuotes: number;
  staleQuotes: number;
  queuedTriggers: number;
  sent: number;
  error?: string;
}> {
  const firestore = getFirebaseAdminFirestore();
  const metrics = {
    scannedTrades: 0,
    freshQuotes: 0,
    staleQuotes: 0,
    queuedTriggers: 0,
  };
  try {
    await markExpiredDeliveryLeases(firestore, now);
    await cleanOldDeliveries(firestore, now);
    const activeSnapshot = await firestore
      .collection('sharedTrades')
      .where('status', 'in', ACTIVE_STATUSES)
      .get();
    const candidateDocs = activeSnapshot.docs.filter((document) => {
      const raw = document.data();
      return (
        raw.autoTriggerAlerts === true ||
        raw.autoProfitAlertEnabled === true ||
        raw.autoNearTp1Enabled === true ||
        raw.autoNearTp2Enabled === true
      );
    });
    const vipDocuments = candidateDocs.filter(
      (document) => document.get('isVip') === true
    );
    const vipPayloads = vipDocuments.length
      ? await firestore.getAll(
          ...vipDocuments.map((document) =>
            firestore.collection('vipPayloads').doc(document.id)
          )
        )
      : [];
    const vipPayloadById = new Map(
      vipDocuments.map((document, index) => [
        document.id,
        vipPayloads[index]?.exists ? vipPayloads[index].data() : undefined,
      ])
    );
    const trades = candidateDocs
      .map((document) =>
        parseTrade(
          document.id,
          document.data(),
          vipPayloadById.get(document.id)
        )
      )
      .filter(
        (trade): trade is TriggerTrade =>
          trade !== null && isAutoTriggerConfigured(trade)
      );
    metrics.scannedTrades = trades.length;
    const symbols = Array.from(
      new Set(trades.map((trade) => trade.symbol.trim().toUpperCase()))
    );
    const quotes: Record<
      string,
      Awaited<ReturnType<typeof getLiveQuotesPayload>>['quotes'][string]
    > = {};
    for (let i = 0; i < symbols.length; i += MAX_SYMBOLS_PER_QUOTE_REQUEST) {
      const chunk = symbols.slice(i, i + MAX_SYMBOLS_PER_QUOTE_REQUEST);
      const quotePayload = await getLiveQuotesPayload(chunk.join(','));
      Object.assign(quotes, quotePayload.quotes);
    }

    for (const trade of trades) {
      const quote = quotes[trade.symbol.trim().toUpperCase()];
      if (!quote || !isLiveQuoteFresh(quote, now)) {
        metrics.staleQuotes += 1;
        continue;
      }
      metrics.freshQuotes += 1;
      const plan = buildTradeTriggerPlan(trade, quote.price);
      if (!plan) continue;
      const queued = await queueTrigger(
        firestore,
        trade,
        plan,
        quote.price,
        quote.updatedAt,
        now
      );
      if (queued) metrics.queuedTriggers += 1;
    }

    const sent = await sendPendingDeliveries(firestore, now);
    await writeSchedulerHeartbeat(firestore, now, metrics);
    return { ok: true, ...metrics, sent };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Trade trigger scheduler failed.';
    await writeSchedulerHeartbeat(firestore, now, metrics, message);
    return { ok: false, ...metrics, sent: 0, error: message };
  }
}

function serializeDelivery(
  id: string,
  raw: Record<string, unknown>
): TradeTriggerDeliveryStatus | null {
  const tradeId = text(raw.tradeId);
  const createdAt = toMillis(raw.createdAt);
  if (!tradeId || createdAt === undefined) return null;
  return {
    eventId: id,
    tradeId,
    symbol: text(raw.symbol, '—'),
    trigger: text(raw.trigger, '—'),
    status: text(raw.status, 'UNKNOWN'),
    attempts:
      typeof raw.attempts === 'number' && Number.isFinite(raw.attempts)
        ? raw.attempts
        : 0,
    retryable: raw.retryable === true,
    createdAt,
    ...(typeof raw.lastAttemptAt === 'number'
      ? { lastAttemptAt: raw.lastAttemptAt }
      : {}),
    ...(typeof raw.retryAt === 'number' ? { retryAt: raw.retryAt } : {}),
    ...(typeof raw.telegramStatus === 'string'
      ? { telegramStatus: raw.telegramStatus }
      : {}),
    ...(typeof raw.vipTelegramStatus === 'string'
      ? { vipTelegramStatus: raw.vipTelegramStatus }
      : {}),
    ...(typeof raw.telegramError === 'string'
      ? { telegramError: raw.telegramError }
      : {}),
    ...(typeof raw.vipTelegramError === 'string'
      ? { vipTelegramError: raw.vipTelegramError }
      : {}),
    ...(typeof raw.quoteUpdatedAt === 'number'
      ? { quoteUpdatedAt: raw.quoteUpdatedAt }
      : {}),
  };
}

export async function getTradeTriggerSchedulerStatus(): Promise<TradeTriggerSchedulerStatus> {
  const firestore = getFirebaseAdminFirestore();
  const [schedulerSnapshot, deliverySnapshot] = await Promise.all([
    firestore.collection(SCHEDULER_STATE).doc(SCHEDULER_STATE_ID).get(),
    firestore
      .collection(DELIVERIES)
      .orderBy('createdAt', 'desc')
      .limit(20)
      .get(),
  ]);
  const scheduler = schedulerSnapshot.data() || {};
  return {
    ...(typeof scheduler.lastRunAt === 'number'
      ? { lastRunAt: scheduler.lastRunAt }
      : {}),
    ...(typeof scheduler.lastError === 'string'
      ? { lastError: scheduler.lastError }
      : {}),
    scannedTrades:
      typeof scheduler.scannedTrades === 'number' ? scheduler.scannedTrades : 0,
    freshQuotes:
      typeof scheduler.freshQuotes === 'number' ? scheduler.freshQuotes : 0,
    staleQuotes:
      typeof scheduler.staleQuotes === 'number' ? scheduler.staleQuotes : 0,
    queuedTriggers:
      typeof scheduler.queuedTriggers === 'number' ? scheduler.queuedTriggers : 0,
    deliveries: deliverySnapshot.docs
      .map((document) =>
        serializeDelivery(document.id, document.data() as Record<string, unknown>)
      )
      .filter(
        (delivery): delivery is TradeTriggerDeliveryStatus => delivery !== null
      ),
  };
}
