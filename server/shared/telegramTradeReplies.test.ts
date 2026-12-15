import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canSafelyRetryTelegramTradeUpdate,
  encodeTelegramTradeOriginalMessageRef,
  parseTelegramTradeOriginalMessageRef,
  sendTelegramTradeUpdateReply,
  telegramReplyFields,
} from './telegramTradeReplies.js';

test('encodes and parses an original setup reference with its exact chat', () => {
  const ref = encodeTelegramTradeOriginalMessageRef('free', '-100123456789', 731);
  assert.equal(ref, 'free:-100123456789:731');
  assert.deepEqual(parseTelegramTradeOriginalMessageRef(ref), {
    channel: 'free',
    chatId: '-100123456789',
    messageId: 731,
  });
  assert.deepEqual(telegramReplyFields(731), { reply_to_message_id: 731 });
  assert.deepEqual(telegramReplyFields(null), {});
  assert.deepEqual(telegramReplyFields(0), {});
  assert.deepEqual(telegramReplyFields(Number.NaN), {});
});

test('keeps reply references isolated by trade and channel', async () => {
  const tradeARefs = ['free:-100111:21', 'vip:-100112:22'];
  const tradeBRefs = ['free:-100211:31', 'vip:-100212:32'];
  const sent: Array<{ trade: string; chatId: string; messageId: number }> = [];

  await sendTelegramTradeUpdateReply(
    tradeARefs,
    'vip',
    async (original) => {
      sent.push({ trade: 'A', ...original });
      return { ok: true };
    },
    () => {}
  );
  await sendTelegramTradeUpdateReply(
    tradeBRefs,
    'free',
    async (original) => {
      sent.push({ trade: 'B', ...original });
      return { ok: true };
    },
    () => {}
  );

  assert.deepEqual(sent, [
    { trade: 'A', channel: 'vip', chatId: '-100112', messageId: 22 },
    { trade: 'B', channel: 'free', chatId: '-100211', messageId: 31 },
  ]);
});

test('does not send when the original reference is missing or malformed', async () => {
  let sendCount = 0;
  const logs: string[] = [];
  const result = await sendTelegramTradeUpdateReply(
    ['free:not-a-chat:0'],
    'free',
    async () => {
      sendCount += 1;
      return { ok: true };
    },
    (message) => logs.push(message)
  );

  assert.equal(sendCount, 0);
  assert.equal(result.ok, false);
  assert.equal(result.missingOriginal, true);
  assert.equal(result.retryable, false);
  assert.equal(logs.length, 1);
});

test('sends a standalone trade update when its original setup reference is missing', async () => {
  let replyCount = 0;
  let standaloneCount = 0;
  const result = await sendTelegramTradeUpdateReply(
    ['free:not-a-chat:0'],
    'vip',
    async () => {
      replyCount += 1;
      return { ok: true };
    },
    () => {},
    async () => {
      standaloneCount += 1;
      return { ok: true, messageIds: [45], chatId: '-100555' };
    }
  );

  assert.equal(replyCount, 0);
  assert.equal(standaloneCount, 1);
  assert.deepEqual(result, {
    ok: true,
    messageIds: [45],
    chatId: '-100555',
  });
});

test('does not retry unknown send outcomes, but permits explicit safe failures', async () => {
  const unknownOutcome = await sendTelegramTradeUpdateReply(
    ['vip:-100555:44'],
    'vip',
    async () => {
      throw new Error('request timed out');
    },
    () => {}
  );
  assert.equal(unknownOutcome.ok, false);
  assert.equal(unknownOutcome.retryable, false);
  const rateLimited = await sendTelegramTradeUpdateReply(
    ['vip:-100555:44'],
    'vip',
    async () => ({
      ok: false,
      error: 'Telegram rate limited',
      retryable: true,
    }),
    () => {}
  );
  assert.equal(rateLimited.retryable, true);
  assert.equal(
    canSafelyRetryTelegramTradeUpdate([rateLimited]),
    true
  );
  assert.equal(
    canSafelyRetryTelegramTradeUpdate([
      { ok: true },
      { ok: false, retryable: true },
    ]),
    false
  );
  assert.equal(
    canSafelyRetryTelegramTradeUpdate([unknownOutcome]),
    false
  );
});
