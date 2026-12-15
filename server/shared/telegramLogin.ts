import crypto from 'node:crypto';
import type { TelegramLinkedAccount } from '../../src/types/trading.js';

const TELEGRAM_LOGIN_MAX_AGE_SECONDS = 10 * 60;

export class TelegramLoginVerificationError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
    this.name = 'TelegramLoginVerificationError';
  }
}

export function verifyTelegramLoginPayload(
  payload: unknown,
  botToken: string,
  nowMs = Date.now()
): TelegramLinkedAccount {
  if (!botToken) {
    throw new TelegramLoginVerificationError(
      'SERVER_MISCONFIGURED: Telegram bot token is not configured.',
      503
    );
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TelegramLoginVerificationError(
      'Telegram returned invalid login data.',
      400
    );
  }

  const data = payload as Record<string, unknown>;
  const hash = data.hash;
  const telegramId = data.id;
  const authDate = Number(data.auth_date);
  const nowSeconds = Math.floor(nowMs / 1000);

  if (
    typeof hash !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(hash) ||
    !(typeof telegramId === 'number' && Number.isSafeInteger(telegramId)) ||
    telegramId <= 0 ||
    !Number.isSafeInteger(authDate) ||
    authDate <= 0 ||
    nowSeconds - authDate > TELEGRAM_LOGIN_MAX_AGE_SECONDS ||
    authDate > nowSeconds + 30
  ) {
    throw new TelegramLoginVerificationError(
      'Telegram login data is incomplete or expired. Please connect again.',
      400
    );
  }

  const dataCheckString = Object.keys(data)
    .filter((key) => key !== 'hash')
    .sort()
    .map((key) => {
      const value = data[key];
      if (
        typeof value !== 'string' &&
        typeof value !== 'number' &&
        typeof value !== 'boolean'
      ) {
        throw new TelegramLoginVerificationError(
          'Telegram login data contains an invalid field.',
          400
        );
      }
      return `${key}=${String(value)}`;
    })
    .join('\n');

  const secretKey = crypto.createHash('sha256').update(botToken).digest();
  const expectedHash = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest();
  const suppliedHash = Buffer.from(hash, 'hex');
  if (
    suppliedHash.length !== expectedHash.length ||
    !crypto.timingSafeEqual(suppliedHash, expectedHash)
  ) {
    throw new TelegramLoginVerificationError(
      'Telegram login verification failed. Please try again.',
      401
    );
  }

  const firstName =
    typeof data.first_name === 'string' ? data.first_name.trim() : '';
  if (!firstName || firstName.length > 64) {
    throw new TelegramLoginVerificationError(
      'Telegram did not provide a valid first name.',
      400
    );
  }

  const username =
    typeof data.username === 'string'
      ? data.username.trim().replace(/^@+/, '').toLowerCase()
      : undefined;
  if (username && !/^[a-z0-9_]{5,32}$/.test(username)) {
    throw new TelegramLoginVerificationError(
      'Telegram returned an invalid username.',
      400
    );
  }

  const lastName =
    typeof data.last_name === 'string' && data.last_name.trim()
      ? data.last_name.trim()
      : undefined;
  if (lastName && lastName.length > 64) {
    throw new TelegramLoginVerificationError(
      'Telegram returned an invalid last name.',
      400
    );
  }

  return {
    telegramUserId: String(telegramId),
    username,
    firstName,
    lastName,
    allowsWriteToPm: data.allows_write_to_pm === true,
    linkedAtMs: nowMs,
  };
}
