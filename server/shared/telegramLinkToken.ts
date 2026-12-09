import crypto from 'node:crypto';

export const TELEGRAM_LINK_TOKEN_TTL_MS = 5 * 60 * 1000;

const TELEGRAM_LINK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface TelegramLinkChallengeState {
  uid?: unknown;
  expiresAtMs?: unknown;
  consumedAtMs?: unknown;
  consumedByTelegramUserId?: unknown;
}

export type TelegramLinkTokenState =
  | 'available'
  | 'replay'
  | 'expired'
  | 'used'
  | 'invalid';

export function createTelegramLinkToken(nowMs = Date.now()): {
  token: string;
  tokenHash: string;
  expiresAtMs: number;
} {
  const token = crypto.randomBytes(32).toString('base64url');
  return {
    token,
    tokenHash: hashTelegramLinkToken(token),
    expiresAtMs: nowMs + TELEGRAM_LINK_TOKEN_TTL_MS,
  };
}

export function hashTelegramLinkToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function getTelegramLinkTokenFromStart(
  text: string
): string | null | undefined {
  const match = text.match(/^\/start(?:@\w+)?(?:\s+(.*))?$/i);
  if (!match) return undefined;

  const payload = match[1]?.trim() ?? '';
  if (!payload.toLowerCase().startsWith('link_')) return undefined;

  const token = payload.slice('link_'.length);
  return TELEGRAM_LINK_TOKEN_PATTERN.test(token) ? token : null;
}

export function getTelegramLinkTokenState(
  challenge: TelegramLinkChallengeState,
  telegramUserId: string,
  nowMs = Date.now()
): TelegramLinkTokenState {
  if (
    typeof challenge.uid !== 'string' ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(challenge.uid)
  ) {
    return 'invalid';
  }

  if (typeof challenge.consumedAtMs === 'number') {
    return challenge.consumedByTelegramUserId === telegramUserId
      ? 'replay'
      : 'used';
  }

  if (
    typeof challenge.expiresAtMs !== 'number' ||
    !Number.isSafeInteger(challenge.expiresAtMs)
  ) {
    return 'invalid';
  }
  if (nowMs >= challenge.expiresAtMs) return 'expired';
  return 'available';
}
