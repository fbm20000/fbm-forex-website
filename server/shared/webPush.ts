import { createHash } from 'node:crypto';
import {
  sendNotification,
  setVapidDetails,
  type PushSubscription,
} from 'web-push';
import { FieldValue } from 'firebase-admin/firestore';
import type { AlertPreferences, DeskAlertFeedItem } from '../../src/types/trading.js';
import { parseAlertPreferences } from '../../src/utils/alertPreferences.js';
import { authErrorStatus, verifyFirebaseToken } from './auth.js';
import { getFirebaseAdminFirestore } from './firebaseAdmin.js';
import {
  jsonResponse,
  methodNotAllowedResponse,
  parseJsonBody,
} from './http.js';

const MAX_PUSH_RECIPIENTS = 200;

export type WebPushStatus =
  | 'sent'
  | 'partial'
  | 'not_configured'
  | 'failed'
  | 'skipped';

function isValidVapidSubject(subject: string): boolean {
  try {
    const url = new URL(subject);
    return (
      url.protocol === 'https:' ||
      (url.protocol === 'mailto:' && url.pathname.includes('@'))
    );
  } catch {
    return false;
  }
}

export interface PublicWebPushEvent {
  kind: DeskAlertFeedItem['kind'];
  title: string;
  detail: string;
  href: string;
  symbol?: string;
}

interface StoredPushSubscription {
  uid: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  timezone: string;
}

function cleanText(value: unknown, maxLength: number): string {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength)
    : '';
}

export function getWebPushPublicConfig(): {
  configured: boolean;
  publicKey?: string;
} {
  const publicKey = process.env.WEB_PUSH_PUBLIC_KEY?.trim() || '';
  const privateKey = process.env.WEB_PUSH_PRIVATE_KEY?.trim() || '';
  const subject = process.env.WEB_PUSH_SUBJECT?.trim() || '';
  const configured = Boolean(
    publicKey && privateKey && subject && isValidVapidSubject(subject)
  );
  return configured ? { configured, publicKey } : { configured: false };
}

function getVapidConfig():
  | { publicKey: string; privateKey: string; subject: string }
  | null {
  const publicKey = process.env.WEB_PUSH_PUBLIC_KEY?.trim() || '';
  const privateKey = process.env.WEB_PUSH_PRIVATE_KEY?.trim() || '';
  const subject = process.env.WEB_PUSH_SUBJECT?.trim() || '';
  return publicKey &&
    privateKey &&
    subject &&
    isValidVapidSubject(subject)
    ? { publicKey, privateKey, subject }
    : null;
}

interface DispatchEventInput {
  alertType?: unknown;
  targetChannel?: unknown;
  isVip?: unknown;
  symbol?: unknown;
  eventKind?: unknown;
  chatEvent?: unknown;
  title?: unknown;
  sessionId?: unknown;
  currency?: unknown;
}

export function buildPublicWebPushEvent(
  body: DispatchEventInput,
  siteUrl: string
): PublicWebPushEvent | null {
  const alertType = cleanText(body.alertType, 24).toUpperCase();
  const targetChannel = cleanText(body.targetChannel, 24).toUpperCase();
  if (
    body.isVip === true ||
    targetChannel === 'VIP_ONLY' ||
    ['VIP_APPROVED', 'VIP_REVOKE', 'VIP_EXPIRED', 'TEST'].includes(alertType)
  ) {
    return null;
  }

  let baseUrl: URL;
  try {
    baseUrl = new URL(siteUrl);
  } catch {
    return null;
  }
  if (baseUrl.protocol !== 'https:' && baseUrl.hostname !== 'localhost') {
    return null;
  }

  if (alertType === 'TRADE') {
    const symbol = cleanText(body.symbol, 20).toUpperCase();
    if (!symbol || body.isVip === true) return null;
    const isNewTrade = cleanText(body.eventKind, 32).toUpperCase() === 'NEW_TRADE';
    return {
      kind: isNewTrade ? 'TRADE' : 'UPDATE',
      title: `${isNewTrade ? 'New setup' : 'Trade update'}: ${symbol}`,
      detail: isNewTrade
        ? 'A new public trade setup is available.'
        : 'A public trade setup has been updated.',
      href: `${baseUrl.origin}/#trades`,
      symbol,
    };
  }

  if (alertType === 'DESK_POST') {
    const symbol = cleanText(body.symbol, 20).toUpperCase();
    return {
      kind: 'UPDATE',
      title: symbol ? `Market outlook: ${symbol}` : 'New market outlook',
      detail: 'A new market outlook has been published.',
      href: `${baseUrl.origin}/#socials`,
      ...(symbol ? { symbol } : {}),
    };
  }

  if (alertType === 'LIVE_CHAT') {
    if (cleanText(body.chatEvent, 24).toUpperCase() !== 'STARTED') return null;
    const sessionId = cleanText(body.sessionId, 128);
    const sessionQuery = /^[a-zA-Z0-9_-]+$/.test(sessionId)
      ? `?session=${encodeURIComponent(sessionId)}`
      : '';
    return {
      kind: 'LIVE_QA',
      title: 'Live Q&A is open',
      detail: 'The owner has opened a live Q&A session.',
      href: `${baseUrl.origin}/${sessionQuery}#live-chat`,
    };
  }

  if (alertType === 'MACRO_EVENT') {
    const currency = cleanText(body.currency, 8).toUpperCase();
    const title = cleanText(body.title, 80);
    if (!title) return null;
    return {
      kind: 'ECONOMIC',
      title: currency ? `Calendar update: ${currency}` : 'Calendar update',
      detail: 'A high-impact calendar event has been scheduled.',
      href: `${baseUrl.origin}/#top`,
      ...(currency ? { symbol: currency } : {}),
    };
  }

  return null;
}

function currentMinuteInTimeZone(now: Date, timezone: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const hour = Number(parts.find((part) => part.type === 'hour')?.value);
    const minute = Number(parts.find((part) => part.type === 'minute')?.value);
    return Number.isInteger(hour) && Number.isInteger(minute)
      ? hour * 60 + minute
      : null;
  } catch {
    return null;
  }
}

function parseClock(value: string): number {
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
}

export function shouldSendWebPush(
  event: PublicWebPushEvent,
  preferences: AlertPreferences,
  timezone: string,
  now = new Date()
): boolean {
  if (event.kind === 'TRADE' && !preferences.tradeAlerts) return false;
  if (event.kind === 'UPDATE' && !preferences.updateAlerts) return false;
  if (event.kind === 'LIVE_QA' && !preferences.liveQaAlerts) return false;
  if (event.kind === 'ECONOMIC' && !preferences.economicAlerts) return false;

  if (preferences.symbols.length > 0 && event.symbol) {
    const normalizedEventSymbol = event.symbol
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    const matchesSymbol = preferences.symbols.some((symbol) => {
      const normalizedPreference = symbol
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');
      return event.kind === 'ECONOMIC'
        ? normalizedEventSymbol === 'ALL' ||
            normalizedPreference === 'ALL' ||
            normalizedPreference.includes(normalizedEventSymbol)
        : normalizedPreference === normalizedEventSymbol;
    });
    if (!matchesSymbol) return false;
  }

  if (preferences.quietHoursEnabled) {
    const currentMinute = currentMinuteInTimeZone(now, timezone);
    if (currentMinute === null) return false;
    const start = parseClock(preferences.quietHoursStart);
    const end = parseClock(preferences.quietHoursEnd);
    const quiet =
      start === end
        ? false
        : start < end
          ? currentMinute >= start && currentMinute < end
          : currentMinute >= start || currentMinute < end;
    if (quiet) return false;
  }
  return true;
}

export async function sendPublicWebPush(
  event: PublicWebPushEvent | null
): Promise<{ status: WebPushStatus; sentCount: number; failedCount: number }> {
  if (!event) return { status: 'skipped', sentCount: 0, failedCount: 0 };
  const vapid = getVapidConfig();
  if (!vapid) {
    return { status: 'not_configured', sentCount: 0, failedCount: 0 };
  }

  try {
    setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    const db = getFirebaseAdminFirestore();
    const subscriptionsSnapshot = await db
      .collection('webPushSubscriptions')
      .limit(MAX_PUSH_RECIPIENTS + 1)
      .get();
    const capped = subscriptionsSnapshot.size > MAX_PUSH_RECIPIENTS;
    const subscriptions = subscriptionsSnapshot.docs.slice(0, MAX_PUSH_RECIPIENTS);
    if (subscriptions.length === 0) {
      return { status: 'skipped', sentCount: 0, failedCount: 0 };
    }

    const preferenceCache = new Map<
      string,
      Promise<Record<string, unknown> | undefined>
    >();
    const results = await Promise.all(
      subscriptions.map(async (snapshot) => {
        const record = snapshot.data() as StoredPushSubscription;
        if (
          !record.uid ||
          !record.endpoint ||
          !record.keys?.p256dh ||
          !record.keys?.auth
        ) {
          return { ok: false, expired: false };
        }

        try {
          let preferencePromise = preferenceCache.get(record.uid);
          if (!preferencePromise) {
            preferencePromise = db
              .doc(`userProfiles/${record.uid}/alertPreferences/settings`)
              .get()
              .then((preferencesSnapshot) => preferencesSnapshot.data());
            preferenceCache.set(record.uid, preferencePromise);
          }
          const preferencesSnapshot = await preferencePromise;
          const preferences = parseAlertPreferences(preferencesSnapshot);
          if (!shouldSendWebPush(event, preferences, record.timezone || 'UTC')) {
            return { ok: true, expired: false, delivered: false };
          }

          await sendNotification(
            {
              endpoint: record.endpoint,
              keys: record.keys,
            } as PushSubscription,
            JSON.stringify(event),
            { TTL: 3600, urgency: 'normal' }
          );
          return { ok: true, expired: false, delivered: true };
        } catch (error) {
          const statusCode =
            error && typeof error === 'object' && 'statusCode' in error
              ? Number((error as { statusCode?: unknown }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            try {
              await snapshot.ref.delete();
              return { ok: false, expired: true };
            } catch {
              return { ok: false, expired: false };
            }
          }
          return { ok: false, expired: false };
        }
      })
    );

    const sentCount = results.filter((result) => result.delivered).length;
    const failedCount =
      results.filter((result) => !result.ok && !result.expired).length +
      (capped ? 1 : 0);
    const status: WebPushStatus =
      failedCount > 0 && sentCount > 0
        ? 'partial'
        : failedCount > 0
          ? 'failed'
          : sentCount > 0
            ? 'sent'
            : 'skipped';
    return { status, sentCount, failedCount };
  } catch (error) {
    console.error('Public web push dispatch failed.');
    return { status: 'failed', sentCount: 0, failedCount: 1 };
  }
}

export function webPushSubscriptionId(endpoint: string): string {
  return createHash('sha256').update(endpoint).digest('hex');
}

export function isAllowedWebPushEndpoint(endpoint: string): boolean {
  if (endpoint.length > 2000) return false;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.port || url.username || url.password) {
      return false;
    }
    const hostname = url.hostname.toLowerCase();
    return (
      hostname === 'fcm.googleapis.com' ||
      hostname === 'web.push.apple.com' ||
      hostname.endsWith('.push.services.mozilla.com') ||
      hostname.endsWith('.notify.windows.com')
    );
  } catch {
    return false;
  }
}

export function isValidPushTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export async function saveWebPushSubscription(
  uid: string,
  endpoint: string,
  p256dh: string,
  auth: string,
  timezone: string
): Promise<void> {
  const id = webPushSubscriptionId(endpoint);
  await getFirebaseAdminFirestore()
    .collection('webPushSubscriptions')
    .doc(id)
    .set(
      {
        uid,
        endpoint,
        keys: { p256dh, auth },
        timezone: timezone.slice(0, 80),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
}

export async function deleteWebPushSubscription(
  uid: string,
  endpoint: string
): Promise<void> {
  const ref = getFirebaseAdminFirestore()
    .collection('webPushSubscriptions')
    .doc(webPushSubscriptionId(endpoint));
  await getFirebaseAdminFirestore().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.exists && snapshot.data()?.uid === uid) {
      transaction.delete(ref);
    }
  });
}

interface SubscriptionPayload {
  endpoint?: unknown;
  keys?: {
    p256dh?: unknown;
    auth?: unknown;
  };
}

export async function handleWebPushSubscription(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return methodNotAllowedResponse(['POST']);
  }

  let user;
  try {
    user = await verifyFirebaseToken(req.headers.get('authorization'));
  } catch (error) {
    return jsonResponse(authErrorStatus(error), {
      error: error instanceof Error ? error.message : 'Unauthorized',
    });
  }

  const parsed = await parseJsonBody<{
    action?: unknown;
    subscription?: SubscriptionPayload;
    timezone?: unknown;
  }>(req);
  if (parsed.ok === false) return parsed.response;

  const action = parsed.data.action;
  const subscription = parsed.data.subscription;
  const endpoint =
    typeof subscription?.endpoint === 'string'
      ? subscription.endpoint.trim()
      : '';
  if (!isAllowedWebPushEndpoint(endpoint)) {
    return jsonResponse(400, { error: 'Invalid push service endpoint.' });
  }

  try {
    if (action === 'unsubscribe') {
      await deleteWebPushSubscription(user.uid, endpoint);
      return jsonResponse(200, { ok: true });
    }

    if (action !== 'subscribe') {
      return jsonResponse(400, { error: 'Invalid push subscription action.' });
    }
    const p256dh =
      typeof subscription?.keys?.p256dh === 'string'
        ? subscription.keys.p256dh.trim()
        : '';
    const auth =
      typeof subscription?.keys?.auth === 'string'
        ? subscription.keys.auth.trim()
        : '';
    if (
      !/^[A-Za-z0-9_-]{80,120}$/.test(p256dh) ||
      !/^[A-Za-z0-9_-]{16,64}$/.test(auth)
    ) {
      return jsonResponse(400, { error: 'Invalid push subscription keys.' });
    }

    const candidateTimezone =
      typeof parsed.data.timezone === 'string' &&
      parsed.data.timezone.length <= 80
        ? parsed.data.timezone
        : '';
    const timezone = isValidPushTimezone(candidateTimezone)
      ? candidateTimezone
      : 'UTC';
    await saveWebPushSubscription(
      user.uid,
      endpoint,
      p256dh,
      auth,
      timezone
    );
    return jsonResponse(200, { ok: true });
  } catch {
    console.error('Unable to update push subscription.');
    return jsonResponse(503, {
      error: 'Push subscription could not be saved. Please try again.',
    });
  }
}
