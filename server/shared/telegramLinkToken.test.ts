import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createTelegramLinkToken,
  getTelegramLinkTokenFromStart,
  getTelegramLinkTokenState,
  hashTelegramLinkToken,
  TELEGRAM_LINK_TOKEN_TTL_MS,
} from './telegramLinkToken.js';

const nowMs = 1_800_000_000_000;

test('creates a short-lived URL-safe token and its separate hash', () => {
  const first = createTelegramLinkToken(nowMs);
  const second = createTelegramLinkToken(nowMs);

  assert.match(first.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(first.tokenHash, hashTelegramLinkToken(first.token));
  assert.notEqual(first.tokenHash, first.token);
  assert.equal(first.expiresAtMs, nowMs + TELEGRAM_LINK_TOKEN_TTL_MS);
  assert.notEqual(first.token, second.token);
});

test('recognizes only the distinct Telegram link start payload', () => {
  const token = createTelegramLinkToken(nowMs).token;

  assert.equal(
    getTelegramLinkTokenFromStart(`/start link_${token}`),
    token
  );
  assert.equal(
    getTelegramLinkTokenFromStart(`/start@F1bmBot link_${token}`),
    token
  );
  assert.equal(getTelegramLinkTokenFromStart('/start vip_existing'), undefined);
  assert.equal(getTelegramLinkTokenFromStart('/start link_invalid'), null);
});

test('classifies expired, consumed and replayed tokens safely', () => {
  const challenge = {
    uid: 'website-user',
    expiresAtMs: nowMs + 1,
  };

  assert.equal(
    getTelegramLinkTokenState(challenge, '123456789', nowMs),
    'available'
  );
  assert.equal(
    getTelegramLinkTokenState(challenge, '123456789', nowMs + 1),
    'expired'
  );
  assert.equal(
    getTelegramLinkTokenState(
      {
        ...challenge,
        consumedAtMs: nowMs,
        consumedByTelegramUserId: '123456789',
      },
      '123456789',
      nowMs
    ),
    'replay'
  );
  assert.equal(
    getTelegramLinkTokenState(
      {
        ...challenge,
        consumedAtMs: nowMs,
        consumedByTelegramUserId: '123456789',
      },
      '987654321',
      nowMs
    ),
    'used'
  );
});
