import { randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import type { UserRecord } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';

export const WELCOME_OUTBOX_COLLECTION = 'welcomeEmailOutbox';
export const RESEND_IDEMPOTENCY_WINDOW_MS = 24 * 60 * 60 * 1000;

const LEASE_DURATION_MS = 2 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const SAFE_IDEMPOTENCY_AGE_MS = RESEND_IDEMPOTENCY_WINDOW_MS - 60 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface WelcomeEmailMessage {
  from: string;
  to: string[];
  subject: string;
  html: string;
  text: string;
}

export type WelcomeEmailResult =
  | 'sent'
  | 'skipped'
  | 'already_processed'
  | 'busy'
  | 'failed'
  | 'ambiguous';

export interface WelcomeEmailDependencies {
  firestore: Firestore;
  enabled: boolean;
  apiKey: string;
  fromEmail: string;
  appUrl: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  deleteField?: () => unknown;
}

interface OutboxRecord {
  status?: string;
  attemptCount?: number;
  leaseUntilMs?: number;
  leaseToken?: string;
  firstAttemptAtMs?: number;
  message?: WelcomeEmailMessage;
}

interface Claim {
  token: string;
  attemptCount: number;
  message: WelcomeEmailMessage;
}

class RetryableDeliveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RetryableDeliveryError';
  }
}

export function isEligibleGoogleAccount(user: UserRecord): boolean {
  return (
    typeof user.uid === 'string' &&
    /^[A-Za-z0-9_-]{1,128}$/.test(user.uid) &&
    user.providerData.some((provider) => provider.providerId === 'google.com') &&
    user.emailVerified === true &&
    typeof user.email === 'string' &&
    EMAIL_PATTERN.test(user.email.trim())
  );
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const replacements: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return replacements[character];
  });
}

function normalizeDisplayName(value: string | undefined): string {
  const normalized = value?.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  return normalized ? normalized.slice(0, 100) : 'there';
}

function normalizeAppUrl(value: string): string {
  const parsed = new URL(value);
  if (
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    !parsed.hostname
  ) {
    throw new Error('APP_URL must be a public HTTPS URL.');
  }
  return parsed.origin;
}

export function buildWelcomeEmailMessage(
  user: Pick<UserRecord, 'email' | 'displayName'>,
  fromEmail: string,
  appUrl: string
): WelcomeEmailMessage {
  const email = user.email?.trim();
  if (!email || !EMAIL_PATTERN.test(email)) {
    throw new Error('A valid verified recipient email is required.');
  }
  if (!fromEmail.trim() || /[\r\n]/.test(fromEmail)) {
    throw new Error('ALERT_FROM_EMAIL must be configured.');
  }

  const greetingName = normalizeDisplayName(user.displayName);
  const safeName = escapeHtml(greetingName);
  const safeUrl = escapeHtml(normalizeAppUrl(appUrl));
  const text = [
    `Hi ${greetingName},`,
    '',
    'Welcome to FBM Forex. We are glad you are here.',
    '',
    'Explore XAUUSD trade setups, market outlooks, transparent trade results, VIP access, and educational resources to support your market learning.',
    '',
    `Visit FBM Forex: ${normalizeAppUrl(appUrl)}`,
    '',
    'Trading involves risk, especially when using leverage. Our content is for educational and informational purposes only, is not financial advice, and does not guarantee profits. Consider your circumstances and only risk money you can afford to lose.',
    '',
    'Welcome aboard,',
    'The FBM Forex Team',
  ].join('\n');
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f4f7fb;font-family:Arial,sans-serif;color:#172033;">
    <div style="max-width:600px;margin:32px auto;padding:32px;background:#ffffff;border-radius:12px;">
      <p style="color:#b7791f;font-weight:700;letter-spacing:1px;">FBM FOREX</p>
      <h1 style="font-size:26px;margin-bottom:12px;">Welcome, ${safeName}!</h1>
      <p>We are glad you are here. FBM Forex brings together practical market information and resources to support your learning.</p>
      <ul>
        <li>XAUUSD trade setups</li>
        <li>Market outlooks and trade results</li>
        <li>Information about VIP access</li>
        <li>Educational resources</li>
      </ul>
      <p><a href="${safeUrl}" style="display:inline-block;padding:12px 20px;background:#b7791f;color:#ffffff;text-decoration:none;border-radius:6px;">Explore FBM Forex</a></p>
      <p style="font-size:13px;color:#526078;">Trading involves risk, especially when using leverage. Our content is for educational and informational purposes only, is not financial advice, and does not guarantee profits. Consider your circumstances and only risk money you can afford to lose.</p>
      <p>Welcome aboard,<br />The FBM Forex Team</p>
    </div>
  </body>
</html>`;

  return {
    from: fromEmail.trim(),
    to: [email],
    subject: 'Welcome to FBM Forex',
    html,
    text,
  };
}

function isTerminalStatus(status: string | undefined): boolean {
  return ['SENT', 'SKIPPED', 'FAILED', 'AMBIGUOUS'].includes(status ?? '');
}

function fieldDelete(dependencies: WelcomeEmailDependencies): unknown {
  return dependencies.deleteField?.() ?? FieldValue.delete();
}

async function saveTerminalWithoutSending(
  dependencies: WelcomeEmailDependencies,
  uid: string,
  status: 'SKIPPED' | 'FAILED',
  reason: string,
  now: number
): Promise<void> {
  const reference = dependencies.firestore
    .collection(WELCOME_OUTBOX_COLLECTION)
    .doc(uid);
  const deleteValue = fieldDelete(dependencies);
  await dependencies.firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists) {
      transaction.create(reference, {
        status,
        reason,
        attemptCount: 0,
        createdAtMs: now,
        updatedAtMs: now,
      });
    } else if (snapshot.get('status') === 'PENDING') {
      transaction.update(reference, {
        status,
        reason,
        message: deleteValue,
        updatedAtMs: now,
      });
    }
  });
}

async function claimDelivery(
  dependencies: WelcomeEmailDependencies,
  user: UserRecord,
  message: WelcomeEmailMessage
): Promise<Claim | WelcomeEmailResult> {
  const reference = dependencies.firestore
    .collection(WELCOME_OUTBOX_COLLECTION)
    .doc(user.uid);
  const now = dependencies.now ?? Date.now;
  const deleteValue = fieldDelete(dependencies);

  return dependencies.firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    const existing = snapshot.exists
      ? (snapshot.data() as OutboxRecord)
      : undefined;
    if (existing && isTerminalStatus(existing.status)) {
      // Keep ambiguous UID tombstones for deduplication, but redact the email payload.
      if (existing.status === 'AMBIGUOUS' && existing.message) {
        transaction.update(reference, {
          message: deleteValue,
          updatedAtMs: now(),
        });
      }
      return existing.status === 'AMBIGUOUS'
        ? 'ambiguous'
        : existing.status === 'FAILED'
          ? 'failed'
          : 'already_processed';
    }

    const currentTime = now();
    const record = existing ?? {
      status: 'PENDING',
      attemptCount: 0,
      firstAttemptAtMs: undefined,
      message,
    };

    if (
      record.status === 'SENDING' &&
      typeof record.leaseUntilMs === 'number' &&
      record.leaseUntilMs > currentTime
    ) {
      return 'busy';
    }

    if (
      typeof record.firstAttemptAtMs === 'number' &&
      currentTime - record.firstAttemptAtMs >= SAFE_IDEMPOTENCY_AGE_MS
    ) {
      transaction.set(
        reference,
        {
          status: 'AMBIGUOUS',
          reason: 'idempotency_window_expired',
          updatedAtMs: currentTime,
          message: deleteValue,
          leaseToken: deleteValue,
          leaseUntilMs: deleteValue,
        },
        { merge: true }
      );
      return 'ambiguous';
    }

    if ((record.attemptCount ?? 0) >= MAX_ATTEMPTS) {
      const ambiguous = record.status === 'SENDING';
      transaction.set(
        reference,
        {
          status: ambiguous ? 'AMBIGUOUS' : 'FAILED',
          reason: ambiguous
            ? 'maximum_attempts_with_unknown_send'
            : 'maximum_attempts_reached',
          updatedAtMs: currentTime,
          message: deleteValue,
          leaseToken: deleteValue,
          leaseUntilMs: deleteValue,
        },
        { merge: true }
      );
      return ambiguous ? 'ambiguous' : 'failed';
    }

    const token = randomUUID();
    const attemptCount = (record.attemptCount ?? 0) + 1;
    const nextRecord = {
      ...(existing ?? {}),
      status: 'SENDING',
      attemptCount,
      firstAttemptAtMs: record.firstAttemptAtMs ?? currentTime,
      leaseToken: token,
      leaseUntilMs: currentTime + LEASE_DURATION_MS,
      updatedAtMs: currentTime,
      ...(existing ? {} : { message }),
    };
    if (snapshot.exists) {
      transaction.set(reference, nextRecord, { merge: true });
    } else {
      transaction.create(reference, {
        ...nextRecord,
        createdAtMs: currentTime,
      });
    }
    return { token, attemptCount, message: record.message ?? message };
  });
}

async function updateClaimedRecord(
  dependencies: WelcomeEmailDependencies,
  uid: string,
  token: string,
  values: Record<string, unknown>
): Promise<boolean> {
  const reference = dependencies.firestore
    .collection(WELCOME_OUTBOX_COLLECTION)
    .doc(uid);
  const now = dependencies.now ?? Date.now;
  const deleteValue = fieldDelete(dependencies);

  return dependencies.firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    const record = snapshot.data() as OutboxRecord | undefined;
    if (!snapshot.exists || record?.leaseToken !== token) {
      return false;
    }
    transaction.update(reference, {
      ...values,
      leaseToken: deleteValue,
      leaseUntilMs: deleteValue,
      updatedAtMs: now(),
    });
    return true;
  });
}

function retryableHttpStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 429 || status >= 500;
}

export async function processGoogleUserCreated(
  user: UserRecord,
  dependencies: WelcomeEmailDependencies
): Promise<WelcomeEmailResult> {
  if (!isEligibleGoogleAccount(user)) {
    return 'skipped';
  }

  const now = (dependencies.now ?? Date.now)();
  if (!dependencies.enabled) {
    await saveTerminalWithoutSending(
      dependencies,
      user.uid,
      'SKIPPED',
      'welcome_email_disabled',
      now
    );
    return 'skipped';
  }

  if (!dependencies.apiKey.trim()) {
    await saveTerminalWithoutSending(
      dependencies,
      user.uid,
      'FAILED',
      'resend_secret_missing',
      now
    );
    return 'failed';
  }

  let message: WelcomeEmailMessage;
  try {
    message = buildWelcomeEmailMessage(
      user,
      dependencies.fromEmail,
      dependencies.appUrl
    );
  } catch {
    await saveTerminalWithoutSending(
      dependencies,
      user.uid,
      'FAILED',
      'welcome_email_configuration_invalid',
      now
    );
    return 'failed';
  }

  const claim = await claimDelivery(dependencies, user, message);
  if (typeof claim === 'string') {
    if (claim === 'busy') {
      throw new RetryableDeliveryError(
        'Welcome email delivery is still held by an active lease.'
      );
    }
    return claim;
  }

  const fetchImpl = dependencies.fetchImpl ?? fetch;
  const idempotencyKey = `welcome-${user.uid}`;
  let response: Response;
  try {
    response = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${dependencies.apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(claim.message),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    const terminal = claim.attemptCount >= MAX_ATTEMPTS;
    await updateClaimedRecord(dependencies, user.uid, claim.token, {
      status: terminal ? 'AMBIGUOUS' : 'PENDING',
      reason: terminal ? 'maximum_attempts_with_unknown_send' : 'network_error',
      ...(terminal ? { message: fieldDelete(dependencies) } : {}),
    });
    if (terminal) {
      return 'ambiguous';
    }
    throw new RetryableDeliveryError('Resend request failed before a response.');
  }

  if (response.ok) {
    let resendEmailId: string | undefined;
    try {
      const body = (await response.json()) as { id?: unknown };
      if (typeof body.id === 'string') {
        resendEmailId = body.id;
      }
    } catch {
      resendEmailId = undefined;
    }
    await updateClaimedRecord(dependencies, user.uid, claim.token, {
      status: 'SENT',
      sentAtMs: (dependencies.now ?? Date.now)(),
      resendEmailId: resendEmailId ?? null,
      message: fieldDelete(dependencies),
      reason: fieldDelete(dependencies),
    });
    return 'sent';
  }

  const isRetryable = retryableHttpStatus(response.status);
  const uncertain = response.status === 408 || response.status === 409 || response.status >= 500;
  if (!isRetryable) {
    await updateClaimedRecord(dependencies, user.uid, claim.token, {
      status: 'FAILED',
      reason: `resend_http_${response.status}`,
      message: fieldDelete(dependencies),
    });
    return 'failed';
  }

  if (claim.attemptCount >= MAX_ATTEMPTS) {
    const status = uncertain ? 'AMBIGUOUS' : 'FAILED';
    await updateClaimedRecord(dependencies, user.uid, claim.token, {
      status,
      reason: `maximum_attempts_http_${response.status}`,
      ...(status === 'FAILED' || status === 'AMBIGUOUS'
        ? { message: fieldDelete(dependencies) }
        : {}),
    });
    return status === 'AMBIGUOUS' ? 'ambiguous' : 'failed';
  }

  await updateClaimedRecord(dependencies, user.uid, claim.token, {
    status: 'PENDING',
    reason: `resend_http_${response.status}`,
  });
  throw new RetryableDeliveryError(`Resend returned HTTP ${response.status}.`);
}

export function isRetryableWelcomeError(error: unknown): boolean {
  return error instanceof RetryableDeliveryError;
}
