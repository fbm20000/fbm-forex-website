import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  TelegramLoginVerificationError,
  verifyTelegramLoginPayload,
} from './telegramLogin.js';

const botToken = 'test-bot-token';
const nowMs = 1_800_000_000_000;

function signedPayload(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  const data: Record<string, unknown> = {
    id: 123456789,
    first_name: 'Trader',
    username: 'trader_one',
    auth_date: Math.floor(nowMs / 1000),
    allows_write_to_pm: true,
    ...overrides,
  };
  const checkString = Object.keys(data)
    .sort()
    .map((key) => `${key}=${String(data[key])}`)
    .join('\n');
  const secretKey = crypto.createHash('sha256').update(botToken).digest();
  const hash = crypto
    .createHmac('sha256', secretKey)
    .update(checkString)
    .digest('hex');
  return { ...data, hash };
}

test('accepts a valid fresh Telegram login signature', () => {
  const account = verifyTelegramLoginPayload(
    signedPayload(),
    botToken,
    nowMs
  );
  assert.equal(account.telegramUserId, '123456789');
  assert.equal(account.username, 'trader_one');
  assert.equal(account.allowsWriteToPm, true);
});

test('rejects tampered Telegram login fields', () => {
  const payload = signedPayload();
  payload.first_name = 'Changed';
  assert.throws(
    () => verifyTelegramLoginPayload(payload, botToken, nowMs),
    TelegramLoginVerificationError
  );
});

test('rejects stale Telegram login payloads', () => {
  const payload = signedPayload({
    auth_date: Math.floor(nowMs / 1000) - 601,
  });
  assert.throws(
    () => verifyTelegramLoginPayload(payload, botToken, nowMs),
    TelegramLoginVerificationError
  );
});
