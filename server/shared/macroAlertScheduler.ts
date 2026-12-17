import { createHash, timingSafeEqual } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import type { Firestore } from 'firebase-admin/firestore';
import type {
  EconomicEvent,
  MacroAlertAdminStatus,
  MacroAlertDelivery,
  MacroAlertDestination,
  MacroAlertDeliveryMode,
  MacroAlertSettings,
} from '../../src/types/trading.js';
import { authErrorStatus, verifyFirebaseToken } from './auth.js';
import { getEconomicCalendarPayload } from './calendar.js';
import { getFirebaseAdminFirestore } from './firebaseAdmin.js';
import {
  jsonResponse,
  methodNotAllowedResponse,
  parseJsonBody,
} from './http.js';
import { buildMacroEventAlertMessage } from './macroAlert.js';
import { runScheduledTradeTriggers } from './tradeTriggerScheduler.js';
import { runTradeTriggerWatchdog } from './tradeTriggerWatchdog.js';

const SETTINGS_COLLECTION = 'macroAlertSettings';
const SETTINGS_ID = 'global';
const DELIVERIES_COLLECTION = 'macroAlertDeliveries';
const INITIAL_DELIVERY_GRACE_MS = 5 * 60_000;
const MAX_RETRY_AGE_MS = 15 * 60_000;
const DELIVERY_LEASE_MS = 2 * 60_000;
const MAX_DELIVERY_ATTEMPTS = 5;
const RETRY_DELAYS_MS = [30_000, 90_000, 180_000, 300_000];
const DESTINATIONS: MacroAlertDestination[] = ['PUBLIC', 'VIP_1'];

export interface MacroEvent extends EconomicEvent {
  source: 'AUTO' | 'OWNER';
}

export interface MacroDestinationConfig {
  destination: MacroAlertDestination;
  chatId: string;
  configured: boolean;
}

export interface TelegramSendResult {
  status: 'SENT' | 'FAILED' | 'UNKNOWN';
  messageId?: number;
  error?: string;
  retryable: boolean;
  retryAfterMs?: number;
}

interface DeliverySnapshot {
  status: MacroAlertDelivery['status'];
  attempts: number;
  retryable: boolean;
  retryAt?: number;
  leaseUntil?: number;
}

export interface MacroDeliveryStore {
  get(deliveryId: string): Promise<DeliverySnapshot | null>;
  claim(input: {
    deliveryId: string;
    event: MacroEvent;
    destination: MacroAlertDestination;
    deliveryMode: MacroAlertDeliveryMode;
    now: number;
    manualRetry: boolean;
  }): Promise<{ claimed: boolean; attempts: number }>;
  block(input: {
    deliveryId: string;
    event: MacroEvent;
    destination: MacroAlertDestination;
    deliveryMode: MacroAlertDeliveryMode;
    now: number;
    error: string;
  }): Promise<void>;
  finish(input: {
    deliveryId: string;
    event: MacroEvent;
    destination: MacroAlertDestination;
    now: number;
    attempts: number;
    result: TelegramSendResult;
  }): Promise<void>;
}

export const DEFAULT_MACRO_ALERT_SETTINGS: MacroAlertSettings = {
  enabled: false,
  destinations: {
    PUBLIC: true,
    VIP_1: true,
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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

function validSchedule(value: unknown): value is string {
  if (typeof value !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    return false;
  }
  return Number.isFinite(Date.parse(value));
}

function validDestination(value: unknown): value is MacroAlertDestination {
  return DESTINATIONS.includes(value as MacroAlertDestination);
}

function parseSettings(value: unknown): MacroAlertSettings {
  const data = isRecord(value) ? value : {};
  const destinations = isRecord(data.destinations) ? data.destinations : {};
  return {
    enabled: data.enabled === true,
    destinations: {
      PUBLIC: destinations.PUBLIC !== false,
      VIP_1: destinations.VIP_1 !== false,
    },
  };
}

function getDestinationConfigs(): MacroDestinationConfig[] {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  const candidates: Array<[MacroAlertDestination, string]> = [
    ['PUBLIC', process.env.TELEGRAM_CHAT_ID?.trim() || ''],
    ['VIP_1', process.env.TELEGRAM_VIP_CHAT_ID?.trim() || ''],
  ];
  return candidates.map(([destination, chatId]) => ({
    destination,
    chatId,
    configured: Boolean(token && /^-?\d{1,20}$/.test(chatId)),
  }));
}

function parseOwnerEvent(
  id: string,
  data: Record<string, unknown>
): MacroEvent | null {
  const currency = String(data.currency || '').toUpperCase();
  const impact = String(data.impact || '').toUpperCase();
  const title = typeof data.title === 'string' ? data.title.trim() : '';
  if (
    !/^[a-zA-Z0-9_-]{1,128}$/.test(id) ||
    !['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF', 'ALL'].includes(currency) ||
    !['HIGH', 'MEDIUM'].includes(impact) ||
    title.length < 3 ||
    !validSchedule(data.scheduledAt)
  ) {
    return null;
  }
  const actual = typeof data.actual === 'string' ? data.actual : undefined;
  const actualTone =
    data.actualTone === 'BEAT' ||
    data.actualTone === 'MISS' ||
    data.actualTone === 'INLINE'
      ? data.actualTone
      : undefined;
  return {
    id,
    currency: currency as EconomicEvent['currency'],
    impact: impact as EconomicEvent['impact'],
    title: title.slice(0, 120),
    scheduledAt: data.scheduledAt,
    ...(typeof data.forecast === 'string' ? { forecast: data.forecast } : {}),
    ...(typeof data.previous === 'string' ? { previous: data.previous } : {}),
    ...(actual ? { actual } : {}),
    ...(actualTone ? { actualTone } : {}),
    pauseTrading: data.pauseTrading === true,
    notifyTelegram: data.notifyTelegram !== false,
    includeWebsiteLink: data.includeWebsiteLink === true,
    updatedAt: toMillis(data.updatedAt) || 0,
    source: 'OWNER',
  };
}

function normalizeTitle(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function mergeScheduledMacroEvents(
  automaticEvents: EconomicEvent[],
  ownerEvents: MacroEvent[],
  includeDisabled = false
): MacroEvent[] {
  const automatic: MacroEvent[] = automaticEvents
    .filter((event) => event.currency === 'USD' && event.impact === 'HIGH')
    .filter((event) => validSchedule(event.scheduledAt))
    .map((event) => ({
      ...event,
      notifyTelegram: true,
      includeWebsiteLink: false,
      source: 'AUTO' as const,
    }));
  const matchedIds = new Set<string>();

  for (const ownerEvent of ownerEvents) {
    const exact = automatic.find(
      (event) => event.id === ownerEvent.id && !matchedIds.has(event.id)
    );
    const match =
      exact ||
      automatic.find((event) => {
        if (matchedIds.has(event.id) || event.currency !== ownerEvent.currency) {
          return false;
        }
        const timeDiff = Math.abs(
          Date.parse(event.scheduledAt) - Date.parse(ownerEvent.scheduledAt)
        );
        return (
          timeDiff <= 35 * 60_000 &&
          normalizeTitle(event.title) === normalizeTitle(ownerEvent.title)
        );
      });

    if (match) {
      matchedIds.add(match.id);
      Object.assign(match, ownerEvent, { source: 'AUTO' as const });
    } else if (!ownerEvent.id.startsWith('auto_')) {
      automatic.push({
        ...ownerEvent,
        notifyTelegram: ownerEvent.notifyTelegram !== false,
        includeWebsiteLink: ownerEvent.includeWebsiteLink === true,
      });
    }
  }

  return includeDisabled
    ? automatic
    : automatic.filter((event) => event.notifyTelegram !== false);
}

export function macroDeliveryDocumentId(
  eventId: string,
  destination: MacroAlertDestination
): string {
  return createHash('sha256')
    .update(`${eventId}:${destination}`)
    .digest('hex');
}

function eventDocumentFields(
  event: MacroEvent,
  destination: MacroAlertDestination
) {
  return {
    eventId: event.id,
    eventTitle: event.title,
    currency: event.currency,
    impact: event.impact,
    scheduledAt: event.scheduledAt,
    destination,
  };
}

class FirestoreMacroDeliveryStore implements MacroDeliveryStore {
  private readonly firestore: Firestore;

  constructor(firestore: Firestore) {
    this.firestore = firestore;
  }

  private ref(deliveryId: string) {
    return this.firestore.collection(DELIVERIES_COLLECTION).doc(deliveryId);
  }

  async get(deliveryId: string): Promise<DeliverySnapshot | null> {
    const snapshot = await this.ref(deliveryId).get();
    if (!snapshot.exists) return null;
    const data = snapshot.data() || {};
    return {
      status: String(data.status) as MacroAlertDelivery['status'],
      attempts: Number(data.attempts || 0),
      retryable: data.retryable === true,
      ...(typeof data.retryAt === 'number' ? { retryAt: data.retryAt } : {}),
      ...(typeof data.leaseUntil === 'number'
        ? { leaseUntil: data.leaseUntil }
        : {}),
    };
  }

  async claim(input: {
    deliveryId: string;
    event: MacroEvent;
    destination: MacroAlertDestination;
    deliveryMode: MacroAlertDeliveryMode;
    now: number;
    manualRetry: boolean;
  }): Promise<{ claimed: boolean; attempts: number }> {
    const ref = this.ref(input.deliveryId);
    return this.firestore.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const previous = snapshot.data() || {};
      const status = String(previous.status || '');
      const attempts = Number(previous.attempts || 0);

      if (status === 'SENT' || status === 'UNKNOWN' || status === 'SKIPPED') {
        return { claimed: false, attempts };
      }
      if (status === 'SENDING') {
        if (Number(previous.leaseUntil || 0) > input.now) {
          return { claimed: false, attempts };
        }
        transaction.set(
          ref,
          {
            status: 'UNKNOWN',
            retryable: false,
            error:
              'The previous send ended without a confirmed Telegram response; automatic retry was stopped to avoid duplicates.',
            leaseUntil: null,
            updatedAt: input.now,
          },
          { merge: true }
        );
        return { claimed: false, attempts };
      }
      if (status === 'FAILED' || status === 'BLOCKED') {
        if (previous.retryable !== true || attempts >= MAX_DELIVERY_ATTEMPTS) {
          return { claimed: false, attempts };
        }
        if (
          !input.manualRetry &&
          typeof previous.retryAt === 'number' &&
          previous.retryAt > input.now
        ) {
          return { claimed: false, attempts };
        }
      } else if (status && status !== 'PENDING') {
        return { claimed: false, attempts };
      }

      const nextAttempts = attempts + 1;
      transaction.set(
        ref,
        {
          ...eventDocumentFields(input.event, input.destination),
          status: 'SENDING',
          deliveryMode: input.deliveryMode,
          attempts: nextAttempts,
          retryable: false,
          lastAttemptAt: input.now,
          leaseUntil: input.now + DELIVERY_LEASE_MS,
          error: FieldValue.delete(),
          retryAt: FieldValue.delete(),
          updatedAt: input.now,
        },
        { merge: true }
      );
      return { claimed: true, attempts: nextAttempts };
    });
  }

  async block(input: {
    deliveryId: string;
    event: MacroEvent;
    destination: MacroAlertDestination;
    deliveryMode: MacroAlertDeliveryMode;
    now: number;
    error: string;
  }): Promise<void> {
    const ref = this.ref(input.deliveryId);
    await this.firestore.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const previous = snapshot.data() || {};
      if (
        ['SENT', 'UNKNOWN', 'SKIPPED', 'SENDING'].includes(
          String(previous.status || '')
        )
      ) {
        return;
      }
      transaction.set(
        ref,
        {
          ...eventDocumentFields(input.event, input.destination),
          status: 'BLOCKED',
          deliveryMode: input.deliveryMode,
          attempts: Number(previous.attempts || 0),
          retryable: true,
          lastAttemptAt: input.now,
          error: input.error.slice(0, 500),
          leaseUntil: FieldValue.delete(),
          retryAt: FieldValue.delete(),
          updatedAt: input.now,
        },
        { merge: true }
      );
    });
  }

  async finish(input: {
    deliveryId: string;
    event: MacroEvent;
    destination: MacroAlertDestination;
    now: number;
    attempts: number;
    result: TelegramSendResult;
  }): Promise<void> {
    const retryable =
      input.result.status === 'FAILED' &&
      input.result.retryable &&
      input.attempts < MAX_DELIVERY_ATTEMPTS;
    const retryDelay =
      RETRY_DELAYS_MS[Math.min(input.attempts - 1, RETRY_DELAYS_MS.length - 1)];
    await this.ref(input.deliveryId).set(
      {
        ...eventDocumentFields(input.event, input.destination),
        status: input.result.status,
        attempts: input.attempts,
        retryable,
        lastAttemptAt: input.now,
        ...(input.result.status === 'SENT' ? { sentAt: input.now } : {}),
        ...(retryable
          ? {
              retryAt: input.now + (input.result.retryAfterMs || retryDelay),
            }
          : { retryAt: FieldValue.delete() }),
        ...(input.result.messageId ? { telegramMessageId: input.result.messageId } : {}),
        error: input.result.error
          ? input.result.error.slice(0, 500)
          : FieldValue.delete(),
        leaseUntil: FieldValue.delete(),
        updatedAt: input.now,
      },
      { merge: true }
    );
  }
}

export async function processMacroEventDeliveries(options: {
  event: MacroEvent;
  settings: MacroAlertSettings;
  deliveryMode?: MacroAlertDeliveryMode;
  destinations: MacroDestinationConfig[];
  store: MacroDeliveryStore;
  now: number;
  sender: (chatId: string, message: string) => Promise<TelegramSendResult>;
  onlyDestination?: MacroAlertDestination;
  manualRetry?: boolean;
}): Promise<{ attempted: number; sent: number }> {
  const deliveryMode = options.deliveryMode ?? 'AUTOMATIC';
  if (deliveryMode === 'AUTOMATIC' && !options.settings.enabled) {
    return { attempted: 0, sent: 0 };
  }
  const scheduledAt = Date.parse(options.event.scheduledAt);
  const age = options.now - scheduledAt;
  if (
    !Number.isFinite(scheduledAt) ||
    age > MAX_RETRY_AGE_MS ||
    (deliveryMode === 'AUTOMATIC' && age < 0) ||
    options.event.actual
  ) {
    return { attempted: 0, sent: 0 };
  }

  const message = buildMacroEventAlertMessage({
    currency: options.event.currency,
    impact: options.event.impact,
    title: options.event.title,
    scheduledAt: options.event.scheduledAt,
    forecast: options.event.forecast || '',
    previous: options.event.previous || '',
    pauseTrading: options.event.pauseTrading,
    includeWebsiteLink: options.event.includeWebsiteLink === true,
    websiteUrl: process.env.APP_URL || '',
  }).htmlText;

  const selectedDestinations = options.destinations.filter(
    ({ destination }) =>
      options.settings.destinations[destination] &&
      (!options.onlyDestination || destination === options.onlyDestination)
  );
  const configuredIds = new Map<string, MacroAlertDestination>();
  const duplicateDestinations = new Map<MacroAlertDestination, MacroAlertDestination>();
  for (const config of selectedDestinations) {
    if (!config.configured) continue;
    const firstDestination = configuredIds.get(config.chatId);
    if (firstDestination) {
      duplicateDestinations.set(config.destination, firstDestination);
    } else {
      configuredIds.set(config.chatId, config.destination);
    }
  }

  let attempted = 0;
  let sent = 0;
  await Promise.all(
    selectedDestinations.map(async (config) => {
      const deliveryId = macroDeliveryDocumentId(
        options.event.id,
        config.destination
      );
      const previous = await options.store.get(deliveryId);
      const isRetry = previous?.status === 'FAILED' || previous?.status === 'BLOCKED';
      const expiredLease =
        previous?.status === 'SENDING' &&
        typeof previous.leaseUntil === 'number' &&
        previous.leaseUntil <= options.now;
      if (
        deliveryMode === 'AUTOMATIC' &&
        age > INITIAL_DELIVERY_GRACE_MS &&
        !(isRetry && previous?.retryable) &&
        !expiredLease
      ) {
        return;
      }

      if (!config.configured) {
        await options.store.block({
          deliveryId,
          event: options.event,
          destination: config.destination,
          deliveryMode,
          now: options.now,
          error: 'Telegram bot token or destination chat ID is not configured.',
        });
        return;
      }

      const earlierDestination = duplicateDestinations.get(config.destination);
      if (earlierDestination) {
        await options.store.block({
          deliveryId,
          event: options.event,
          destination: config.destination,
          deliveryMode,
          now: options.now,
          error: `This chat ID duplicates the configured ${earlierDestination} destination; duplicate sends were prevented.`,
        });
        return;
      }
      const claim = await options.store.claim({
        deliveryId,
        event: options.event,
        destination: config.destination,
        deliveryMode,
        now: options.now,
        manualRetry: options.manualRetry === true,
      });
      if (!claim.claimed) return;

      attempted += 1;
      let result: TelegramSendResult;
      try {
        result = await options.sender(config.chatId, message);
      } catch {
        result = {
          status: 'UNKNOWN',
          retryable: false,
          error:
            'Telegram send outcome is unknown; automatic retry was stopped to avoid a duplicate.',
        };
      }
      await options.store.finish({
        deliveryId,
        event: options.event,
        destination: config.destination,
        now: options.now,
        attempts: claim.attempts,
        result,
      });
      if (result.status === 'SENT') sent += 1;
    })
  );
  return { attempted, sent };
}

export async function sendMacroTelegramMessage(
  chatId: string,
  message: string
): Promise<TelegramSendResult> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  if (!token || !/^-?\d{1,20}$/.test(chatId)) {
    return {
      status: 'FAILED',
      retryable: false,
      error: 'Telegram bot token or destination chat ID is not configured.',
    };
  }

  try {
    const response = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: message,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(7000),
      }
    );
    const data = (await response.json()) as {
      ok?: boolean;
      description?: string;
      error_code?: number;
      result?: { message_id?: number };
      parameters?: { retry_after?: number };
    };
    if (response.ok && data.ok === true && Number.isSafeInteger(data.result?.message_id)) {
      return {
        status: 'SENT',
        retryable: false,
        messageId: data.result?.message_id,
      };
    }
    const retryable =
      response.status === 429 ||
      response.status >= 500 ||
      (typeof data.error_code === 'number' && data.error_code >= 500);
    return {
      status: 'FAILED',
      retryable,
      error:
        typeof data.description === 'string'
          ? data.description
          : `Telegram returned HTTP ${response.status}.`,
      ...(typeof data.parameters?.retry_after === 'number'
        ? { retryAfterMs: data.parameters.retry_after * 1000 }
        : {}),
    };
  } catch {
    return {
      status: 'UNKNOWN',
      retryable: false,
      error:
        'Telegram request timed out or failed before its outcome was known; automatic retry was stopped to avoid a duplicate.',
    };
  }
}

async function loadCurrentMacroEvents(
  firestore: Firestore,
  includeDisabled = false
): Promise<{
  events: MacroEvent[];
  warning?: string;
}> {
  let automaticEvents: EconomicEvent[] = [];
  let warning: string | undefined;
  try {
    const feed = await getEconomicCalendarPayload(true);
    if (feed.ok && feed.body.provider !== 'Unavailable') {
      automaticEvents = feed.body.events;
    } else {
      warning = feed.body.error || 'Automatic calendar provider is unavailable.';
    }
  } catch (error) {
    warning =
      error instanceof Error ? error.message : 'Automatic calendar sync failed.';
  }

  const snapshot = await firestore.collection('economicEvents').get();
  const ownerEvents = snapshot.docs
    .map((document) => parseOwnerEvent(document.id, document.data()))
    .filter((event): event is MacroEvent => event !== null);
  return {
    events: mergeScheduledMacroEvents(
      automaticEvents,
      ownerEvents,
      includeDisabled
    ),
    ...(warning ? { warning } : {}),
  };
}

function getSettingsRef(firestore: Firestore) {
  return firestore.collection(SETTINGS_COLLECTION).doc(SETTINGS_ID);
}

async function readMacroAlertSettings(
  firestore: Firestore
): Promise<MacroAlertSettings> {
  const snapshot = await getSettingsRef(firestore).get();
  return parseSettings(snapshot.data());
}

async function writeSchedulerHeartbeat(
  firestore: Firestore,
  now: number,
  error?: string
): Promise<void> {
  await getSettingsRef(firestore).set(
    {
      lastSchedulerRunAt: now,
      lastSchedulerError: error || FieldValue.delete(),
      ...(error ? { updatedAt: now } : {}),
    },
    { merge: true }
  );
}

function serializeDelivery(
  id: string,
  data: Record<string, unknown>
): MacroAlertDelivery | null {
  if (!validDestination(data.destination)) return null;
  const status = String(data.status) as MacroAlertDelivery['status'];
  if (
    !['SENDING', 'SENT', 'FAILED', 'UNKNOWN', 'BLOCKED', 'SKIPPED'].includes(
      status
    )
  ) {
    return null;
  }
  const currency = String(data.currency || '').toUpperCase();
  if (!['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF', 'ALL'].includes(currency)) {
    return null;
  }
  const impact = String(data.impact || '').toUpperCase();
  if (impact !== 'HIGH' && impact !== 'MEDIUM') return null;
  const deliveryMode: MacroAlertDeliveryMode =
    data.deliveryMode === 'MANUAL' ? 'MANUAL' : 'AUTOMATIC';
  const eventId = typeof data.eventId === 'string' ? data.eventId : '';
  const eventTitle = typeof data.eventTitle === 'string' ? data.eventTitle : '';
  const scheduledAt = typeof data.scheduledAt === 'string' ? data.scheduledAt : '';
  if (!eventId || !eventTitle || !validSchedule(scheduledAt)) return null;
  return {
    eventId,
    eventTitle,
    currency: currency as EconomicEvent['currency'],
    impact,
    scheduledAt,
    destination: data.destination,
    deliveryMode,
    status,
    attempts: Number(data.attempts || 0),
    ...(typeof data.lastAttemptAt === 'number'
      ? { lastAttemptAt: data.lastAttemptAt }
      : {}),
    ...(typeof data.sentAt === 'number' ? { sentAt: data.sentAt } : {}),
    ...(typeof data.retryAt === 'number' ? { retryAt: data.retryAt } : {}),
    retryable: data.retryable === true,
    ...(typeof data.error === 'string' ? { error: data.error } : {}),
  };
}

export async function getMacroAlertAdminStatus(): Promise<MacroAlertAdminStatus> {
  const firestore = getFirebaseAdminFirestore();
  const [settingsSnapshot, deliveriesSnapshot] = await Promise.all([
    getSettingsRef(firestore).get(),
    firestore
      .collection(DELIVERIES_COLLECTION)
      .orderBy('lastAttemptAt', 'desc')
      .limit(50)
      .get(),
  ]);
  const rawSettings = settingsSnapshot.data() || {};
  return {
    settings: parseSettings(rawSettings),
    destinationsConfigured: Object.fromEntries(
      getDestinationConfigs().map(({ destination, configured }) => [
        destination,
        configured,
      ])
    ) as Record<MacroAlertDestination, boolean>,
    deliveries: deliveriesSnapshot.docs
      .map((document) => serializeDelivery(document.id, document.data()))
      .filter((delivery): delivery is MacroAlertDelivery => delivery !== null),
    ...(typeof rawSettings.lastSchedulerRunAt === 'number'
      ? { lastSchedulerRunAt: rawSettings.lastSchedulerRunAt }
      : {}),
    ...(typeof rawSettings.lastSchedulerError === 'string'
      ? { lastSchedulerError: rawSettings.lastSchedulerError }
      : {}),
  };
}

export async function saveMacroAlertSettings(
  input: unknown,
  ownerUid: string
): Promise<void> {
  if (!isRecord(input) || !isRecord(input.destinations)) {
    throw new Error('Invalid macro alert settings.');
  }
  if (
    typeof input.enabled !== 'boolean' ||
    DESTINATIONS.some(
      (destination) => typeof input.destinations?.[destination] !== 'boolean'
    )
  ) {
    throw new Error('Macro alert settings must include all destination toggles.');
  }
  const firestore = getFirebaseAdminFirestore();
  await getSettingsRef(firestore).set(
    {
      enabled: input.enabled,
      destinations: {
        PUBLIC: input.destinations.PUBLIC,
        VIP_1: input.destinations.VIP_1,
      },
      updatedBy: ownerUid,
      updatedAt: Date.now(),
    },
    { merge: true }
  );
}

export async function runScheduledMacroAlerts(
  now = Date.now()
): Promise<{ ok: boolean; sent: number; warning?: string }> {
  const firestore = getFirebaseAdminFirestore();
  try {
    const settings = await readMacroAlertSettings(firestore);
    if (!settings.enabled) {
      await writeSchedulerHeartbeat(firestore, now);
      return { ok: true, sent: 0 };
    }

    const loaded = await loadCurrentMacroEvents(firestore);
    const store = new FirestoreMacroDeliveryStore(firestore);
    const destinations = getDestinationConfigs();
    let sent = 0;
    const dueEvents = loaded.events.filter((event) => {
      const scheduledAt = Date.parse(event.scheduledAt);
      return (
        Number.isFinite(scheduledAt) &&
        scheduledAt <= now &&
        now - scheduledAt <= MAX_RETRY_AGE_MS
      );
    });

    for (const event of dueEvents) {
      const before = await Promise.all(
        destinations.map((config) =>
          store.get(macroDeliveryDocumentId(event.id, config.destination))
        )
      );
      await processMacroEventDeliveries({
        event,
        settings,
        deliveryMode: 'AUTOMATIC',
        destinations,
        store,
        now,
        sender: sendMacroTelegramMessage,
      });
      const after = await Promise.all(
        destinations.map((config) =>
          store.get(macroDeliveryDocumentId(event.id, config.destination))
        )
      );
      sent += after.reduce(
        (count, delivery, index) =>
          count +
          (delivery?.status === 'SENT' && before[index]?.status !== 'SENT'
            ? 1
            : 0),
        0
      );
    }

    await writeSchedulerHeartbeat(firestore, now, loaded.warning);
    return {
      ok: !loaded.warning,
      sent,
      ...(loaded.warning ? { warning: loaded.warning } : {}),
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Macro scheduler failed.';
    await writeSchedulerHeartbeat(firestore, now, message);
    throw error;
  }
}

async function retryMacroDelivery(input: {
  eventId: string;
  destination: MacroAlertDestination;
}): Promise<void> {
  const firestore = getFirebaseAdminFirestore();
  const settings = await readMacroAlertSettings(firestore);
  if (!settings.destinations[input.destination]) {
    throw new Error('This Telegram destination is disabled.');
  }
  const loaded = await loadCurrentMacroEvents(firestore);
  const event = loaded.events.find((candidate) => candidate.id === input.eventId);
  if (!event) throw new Error('The event is no longer scheduled.');
  const now = Date.now();
  const scheduledAt = Date.parse(event.scheduledAt);
  if (
    !Number.isFinite(scheduledAt) ||
    scheduledAt > now ||
    now - scheduledAt > MAX_RETRY_AGE_MS ||
    event.actual
  ) {
    throw new Error('This event is no longer eligible for retry.');
  }
  const destinations = getDestinationConfigs();
  const targetConfig = destinations.find(
    (candidate) => candidate.destination === input.destination
  );
  if (!targetConfig?.configured) {
    throw new Error('This Telegram destination is not configured.');
  }
  const duplicateEnabledDestination = destinations.find(
    (candidate) =>
      candidate.destination !== input.destination &&
      settings.destinations[candidate.destination] &&
      candidate.configured &&
      candidate.chatId === targetConfig.chatId
  );
  if (duplicateEnabledDestination) {
    throw new Error(
      `This Telegram chat ID duplicates the enabled ${duplicateEnabledDestination.destination} destination.`
    );
  }
  const store = new FirestoreMacroDeliveryStore(firestore);
  const deliveryId = macroDeliveryDocumentId(event.id, input.destination);
  const previous = await store.get(deliveryId);
  if (
    !previous ||
    (previous.status !== 'FAILED' && previous.status !== 'BLOCKED') ||
    !previous.retryable
  ) {
    throw new Error('This delivery is not in a safely retryable state.');
  }
  await processMacroEventDeliveries({
    event,
    settings,
    deliveryMode: 'MANUAL',
    destinations,
    store,
    now,
    sender: sendMacroTelegramMessage,
    onlyDestination: input.destination,
    manualRetry: true,
  });
}

async function sendManualMacroEventNow(
  eventId: string
): Promise<{ attempted: number; sent: number }> {
  const firestore = getFirebaseAdminFirestore();
  const [settings, loaded] = await Promise.all([
    readMacroAlertSettings(firestore),
    loadCurrentMacroEvents(firestore, true),
  ]);
  const event = loaded.events.find((candidate) => candidate.id === eventId);
  if (!event) throw new Error('The event is no longer available to send.');
  const scheduledAt = Date.parse(event.scheduledAt);
  const now = Date.now();
  if (
    !Number.isFinite(scheduledAt) ||
    now - scheduledAt > MAX_RETRY_AGE_MS ||
    event.actual
  ) {
    throw new Error('This event is no longer eligible for manual delivery.');
  }
  if (!Object.values(settings.destinations).some(Boolean)) {
    throw new Error('Select at least one Telegram destination first.');
  }

  const store = new FirestoreMacroDeliveryStore(firestore);
  return processMacroEventDeliveries({
    event,
    settings,
    deliveryMode: 'MANUAL',
    destinations: getDestinationConfigs(),
    store,
    now,
    sender: sendMacroTelegramMessage,
    manualRetry: true,
  });
}

function safeSecretMatches(received: string, expected: string): boolean {
  const receivedBytes = Buffer.from(received);
  const expectedBytes = Buffer.from(expected);
  return (
    receivedBytes.length === expectedBytes.length &&
    receivedBytes.length > 0 &&
    timingSafeEqual(receivedBytes, expectedBytes)
  );
}

export async function handleMacroAlertRequest(req: Request): Promise<Response> {
  const handler = new URL(req.url).searchParams.get('macro');
  if (handler === 'run' || handler === 'watchdog') {
    if (req.method !== 'POST') return methodNotAllowedResponse(['POST']);
    const expected = process.env.MACRO_SCHEDULER_SECRET?.trim() || '';
    const received = req.headers.get('x-macro-scheduler-secret') || '';
    if (!expected || !safeSecretMatches(received, expected)) {
      return jsonResponse(401, { error: 'UNAUTHORIZED_SCHEDULER' });
    }
    if (handler === 'watchdog') {
      try {
        const result = await runTradeTriggerWatchdog(sendMacroTelegramMessage);
        return jsonResponse(result.ok ? 200 : 502, result);
      } catch (error) {
        return jsonResponse(500, {
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : 'Trade alert watchdog failed.',
        });
      }
    }

    const [macroResult, tradeResult] = await Promise.allSettled([
      runScheduledMacroAlerts(),
      runScheduledTradeTriggers(),
    ]);
    const macroAlerts =
      macroResult.status === 'fulfilled'
        ? macroResult.value
        : {
            ok: false,
            sent: 0,
            error:
              macroResult.reason instanceof Error
                ? macroResult.reason.message
                : 'Macro scheduler failed.',
          };
    const tradeAlerts =
      tradeResult.status === 'fulfilled'
        ? tradeResult.value
        : {
            ok: false,
            sent: 0,
            error:
              tradeResult.reason instanceof Error
                ? tradeResult.reason.message
                : 'Trade trigger scheduler failed.',
          };
    const failed =
      macroResult.status === 'rejected' ||
      tradeResult.status === 'rejected' ||
      !tradeAlerts.ok;
    return jsonResponse(failed ? 500 : 200, {
      ok: !failed,
      macroAlerts,
      tradeAlerts,
    });
  }

  if (handler !== 'admin') {
    return jsonResponse(404, { error: 'NOT_FOUND' });
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return methodNotAllowedResponse(['GET', 'POST']);
  }
  let owner;
  try {
    owner = await verifyFirebaseToken(req.headers.get('authorization'), true);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unauthorized';
    return jsonResponse(authErrorStatus(error), { error: message });
  }

  if (req.method === 'GET') {
    try {
      return jsonResponse(200, await getMacroAlertAdminStatus());
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to load macro alert status.';
      return jsonResponse(500, { error: message });
    }
  }

  const parsed = await parseJsonBody<{
    action?: unknown;
    settings?: unknown;
    eventId?: unknown;
    destination?: unknown;
  }>(req);
  if (parsed.ok === false) return parsed.response;

  if (parsed.data.action === 'save_settings') {
    try {
      await saveMacroAlertSettings(parsed.data.settings, owner.uid);
      return jsonResponse(200, await getMacroAlertAdminStatus());
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to save macro alert settings.';
      return jsonResponse(400, { error: message });
    }
  }

  if (
    parsed.data.action === 'manual_send' &&
    typeof parsed.data.eventId === 'string' &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(parsed.data.eventId)
  ) {
    try {
      const manualSend = await sendManualMacroEventNow(parsed.data.eventId);
      return jsonResponse(200, {
        ...(await getMacroAlertAdminStatus()),
        manualSend,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to send macro alert.';
      return jsonResponse(409, { error: message });
    }
  }

  if (
    parsed.data.action === 'retry_delivery' &&
    typeof parsed.data.eventId === 'string' &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(parsed.data.eventId) &&
    validDestination(parsed.data.destination)
  ) {
    try {
      await retryMacroDelivery({
        eventId: parsed.data.eventId,
        destination: parsed.data.destination,
      });
      return jsonResponse(200, await getMacroAlertAdminStatus());
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to retry macro delivery.';
      return jsonResponse(409, { error: message });
    }
  }

  return jsonResponse(400, { error: 'Invalid macro alert action.' });
}
