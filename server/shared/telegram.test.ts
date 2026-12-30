import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFormattedTradeAlert,
  buildVipPublicTeaserAlert,
} from '../../src/utils/telegramPreview.js';
import {
  renderOutcomeCardPngBuffer,
  renderSignalCardPngBuffer,
} from './cards.js';
import { dispatchOwnerAlerts, type DispatchPayload } from './telegram.js';

interface CapturedTelegramCall {
  operation:
    | 'sendPhoto'
    | 'sendMessage'
    | 'editMessageMedia'
    | 'editMessageCaption'
    | 'editMessageText';
  chatId: string;
  photoUrl?: string;
  photoFileName?: string;
  photoBuffer?: Buffer;
  messageText?: string;
}

async function captureEditExistingDispatch(
  body: DispatchPayload,
  editResponse:
    | { status: number; ok: boolean; description?: string }
    | 'network-error'
): Promise<{
  calls: CapturedTelegramCall[];
  result: Record<string, unknown>;
}> {
  const calls: CapturedTelegramCall[] = [];
  const envValues = new Map<string, string | undefined>();
  const envOverrides: Record<string, string> = {
    TELEGRAM_BOT_TOKEN: 'local-test-token',
    TELEGRAM_CHAT_ID: 'public-test-chat',
    TELEGRAM_VIP_CHAT_ID: 'vip-test-chat',
    ENABLE_EMAIL_ALERTS: 'false',
  };
  for (const [key, value] of Object.entries(envOverrides)) {
    envValues.set(key, process.env[key]);
    process.env[key] = value;
  }

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const requestUrl = String(input);
    const operation = requestUrl.endsWith('/editMessageMedia')
      ? 'editMessageMedia'
      : requestUrl.endsWith('/editMessageCaption')
      ? 'editMessageCaption'
      : requestUrl.endsWith('/editMessageText')
      ? 'editMessageText'
      : requestUrl.endsWith('/sendPhoto')
      ? 'sendPhoto'
      : 'sendMessage';
    const requestBody = init?.body;
    let chatId = '';
    let messageText: string | undefined;
    let photoBuffer: Buffer | undefined;
    let photoFileName: string | undefined;
    if (requestBody instanceof FormData) {
      chatId = String(requestBody.get('chat_id') || '');
      const media = requestBody.get('media');
      if (typeof media === 'string') {
        const parsed = JSON.parse(media) as { caption?: unknown };
        if (typeof parsed.caption === 'string') messageText = parsed.caption;
      }
      const photo = requestBody.get('photo');
      if (photo instanceof Blob) {
        photoBuffer = Buffer.from(await photo.arrayBuffer());
        photoFileName =
          'name' in photo && typeof photo.name === 'string' ? photo.name : '';
      }
    } else if (typeof requestBody === 'string') {
      const parsed = JSON.parse(requestBody) as {
        chat_id?: unknown;
        media?: { caption?: unknown };
        caption?: unknown;
        text?: unknown;
      };
      chatId = String(parsed.chat_id || '');
      if (typeof parsed.media?.caption === 'string') {
        messageText = parsed.media.caption;
      } else if (typeof parsed.caption === 'string') {
        messageText = parsed.caption;
      } else if (typeof parsed.text === 'string') {
        messageText = parsed.text;
      }
    }
    calls.push({
      operation,
      chatId,
      messageText,
      photoBuffer,
      photoFileName,
    });
    if (editResponse === 'network-error') {
      throw new TypeError('fetch failed network timeout');
    }
    return new Response(
      JSON.stringify({
        ok: editResponse.ok,
        description: editResponse.description,
        result:
          editResponse.ok
            ? {
                message_id: 123,
                chat: { id: chatId },
              }
            : undefined,
      }),
      {
        status: editResponse.status,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  };

  let result: Record<string, unknown> = {};
  try {
    const dispatch = await dispatchOwnerAlerts({
      ownerUser: {
        uid: 'test-owner',
        email: 'owner@example.com',
        emailVerified: true,
      },
      body,
      requestOriginMeta: {},
    });
    result = dispatch.body;
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of envValues) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  return { calls, result };
}

async function captureTelegramDispatch(
  body: DispatchPayload,
  vipChatId = 'vip-test-chat'
): Promise<CapturedTelegramCall[]> {
  const calls: CapturedTelegramCall[] = [];
  const envValues = new Map<string, string | undefined>();
  const envOverrides: Record<string, string> = {
    TELEGRAM_BOT_TOKEN: 'local-test-token',
    TELEGRAM_CHAT_ID: 'public-test-chat',
    TELEGRAM_VIP_CHAT_ID: vipChatId,
    ENABLE_EMAIL_ALERTS: 'false',
  };
  for (const [key, value] of Object.entries(envOverrides)) {
    envValues.set(key, process.env[key]);
    process.env[key] = value;
  }

  const originalFetch = globalThis.fetch;
  const mockFetch: typeof fetch = async (input, init) => {
    const requestUrl = String(input);
    assert.match(requestUrl, /^https:\/\/api\.telegram\.org\//);
    const operation = requestUrl.endsWith('/sendPhoto')
      ? 'sendPhoto'
      : 'sendMessage';
    const requestBody = init?.body;
    let chatId = '';
    let photoUrl: string | undefined;
    let photoFileName: string | undefined;
    let photoBuffer: Buffer | undefined;
    let messageText: string | undefined;

    if (requestBody instanceof FormData) {
      chatId = String(requestBody.get('chat_id') || '');
      const caption = requestBody.get('caption') || requestBody.get('text');
      if (typeof caption === 'string') messageText = caption;
      const photo = requestBody.get('photo');
      if (photo instanceof Blob) {
        photoBuffer = Buffer.from(await photo.arrayBuffer());
        photoFileName =
          'name' in photo && typeof photo.name === 'string' ? photo.name : '';
      }
    } else if (typeof requestBody === 'string') {
      const parsed = JSON.parse(requestBody) as {
        chat_id?: unknown;
        photo?: unknown;
        text?: unknown;
        caption?: unknown;
      };
      chatId = String(parsed.chat_id || '');
      if (typeof parsed.photo === 'string') photoUrl = parsed.photo;
      if (typeof parsed.text === 'string') messageText = parsed.text;
      else if (typeof parsed.caption === 'string') messageText = parsed.caption;
    }

    calls.push({
      operation,
      chatId,
      photoUrl,
      photoFileName,
      photoBuffer,
      messageText,
    });
    return new Response(
      JSON.stringify({ ok: false, description: 'stubbed Telegram response' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  };

  globalThis.fetch = mockFetch;
  try {
    await dispatchOwnerAlerts({
      ownerUser: {
        uid: 'test-owner',
        email: 'owner@example.com',
        emailVerified: true,
      },
      body: {
        alertType: 'TRADE',
        eventKind: 'NEW_TRADE',
        symbol: 'XAU/USD',
        side: 'BUY',
        orderType: 'LIMIT',
        timeframe: '1H',
        status: 'ACTIVE',
        entryPrice: 'PRIVATE_ENTRY_123',
        stopLoss: 'PRIVATE_SL_456',
        tp1: 'PRIVATE_TP1_789',
        tp2: 'PRIVATE_TP2_012',
        targetChannel: 'BOTH',
        ...body,
      },
      requestOriginMeta: {},
    });
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of envValues) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  return calls;
}

function photoCallFor(
  calls: CapturedTelegramCall[],
  chatId: string
): CapturedTelegramCall {
  const photoCall = calls.find(
    (call) => call.operation === 'sendPhoto' && call.chatId === chatId
  );
  assert.ok(photoCall, `Expected sendPhoto to ${chatId}`);
  return photoCall;
}

function messageTextFor(
  calls: CapturedTelegramCall[],
  chatId: string
): string {
  return calls
    .filter((call) => call.chatId === chatId)
    .map((call) => call.messageText ?? '')
    .join('\n');
}

test('rejects direct macro alerts that bypass scheduler idempotency', async () => {
  const result = await dispatchOwnerAlerts({
    ownerUser: {
      uid: 'owner-uid',
      email: 'owner@example.com',
      emailVerified: true,
    },
    body: { alertType: 'mAcRo_eVeNt', title: 'US CPI' },
    requestOriginMeta: {},
  });

  assert.equal(result.status, 409);
  assert.equal(
    result.body.error,
    'Macro alerts must use the scheduled macro alert endpoint.'
  );
});

test('formats market and limit new trade signals cleanly in FBM Forex style', () => {
  const market = buildFormattedTradeAlert({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    status: 'ACTIVE',
    eventKind: 'NEW_TRADE',
    entryPrice: '2645.50',
    stopLoss: '2638.00',
    tp1: '2655.50',
    tp2: '2668.00',
    riskPct: '1.0%',
    notes: 'Clean support bounce',
  });

  assert.match(market.plainText, /FBM FOREX — BUY NOW/);
  assert.match(market.plainText, /BUY XAU\/USD Now \(1H\)/);
  assert.doesNotMatch(market.plainText, /Keep profits running/i);
  assert.doesNotMatch(market.htmlText, /Keep profits running/i);
  assert.match(market.plainText, /Entry Price: 2645\.50/);
  assert.match(market.plainText, /TP1: 2655\.50/);
  assert.match(market.plainText, /TP2: 2668\.00/);
  assert.doesNotMatch(market.htmlText, /🚀|📈/);

  const limit = buildFormattedTradeAlert({
    symbol: 'EUR/USD',
    side: 'SELL',
    orderType: 'LIMIT',
    timeframe: '4H',
    status: 'ACTIVE',
    eventKind: 'NEW_TRADE',
    entryPrice: '1.09200',
    stopLoss: '1.09500',
    tp1: '1.08700',
    tp2: '1.08200',
  });

  assert.match(limit.plainText, /FBM FOREX — SELL LIMIT/);
  assert.match(limit.plainText, /SELL Limit — EUR\/USD \(4H\)/);
  assert.match(limit.plainText, /Limit Entry: 1\.09200/);
  assert.doesNotMatch(limit.htmlText, /🎯/);

  const singleTarget = buildFormattedTradeAlert({
    symbol: 'EUR/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    status: 'ACTIVE',
    eventKind: 'NEW_TRADE',
    entryPrice: '1.09200',
    stopLoss: '1.08900',
    tp1: '1.09800',
  });
  assert.match(singleTarget.plainText, /TP: 1\.09800/);
  assert.doesNotMatch(singleTarget.plainText, /TP1:/);
  assert.match(singleTarget.htmlText, /<b>TP:<\/b>/);
});

test('formats running, approaching, TP1, TP2, SL, breakeven, manual close, limit fill, update, and reopen alerts clearly', () => {
  const running = buildFormattedTradeAlert({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    status: 'IN_PROFIT',
    eventKind: 'OUTCOME_UPDATE',
    entryPrice: '2645.50',
    stopLoss: '2645.50',
    resultPips: 25,
    movedToBreakeven: true,
  });
  assert.match(running.plainText, /FBM FOREX — RUNNING IN PROFIT/);
  assert.match(running.plainText, /XAU\/USD \(BUY, 1H\) is running \+25\.0 pips in profit\./);
  assert.match(running.plainText, /Stop Loss moved to breakeven\./);
  assert.doesNotMatch(running.plainText, /BUY Market/);

  const nearTp1 = buildFormattedTradeAlert({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    status: 'IN_PROFIT',
    eventKind: 'NEAR_TP1',
    entryPrice: '2645.50',
    stopLoss: '2645.50',
    tp1: '2655.50',
    isVip: true,
    revealVipLevels: false,
    floatingPips: 85,
    nearTpRemainingPips: 15,
    movedToBreakeven: true,
  });
  assert.match(nearTp1.plainText, /FBM FOREX — VIP APPROACHING TP1/);
  assert.match(nearTp1.plainText, /15\.0 pips away from TP1 \(\+85\.0 pips in profit\)\./);
  assert.match(nearTp1.plainText, /Stop Loss is at breakeven\./);

  const nearTp2 = buildFormattedTradeAlert({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    status: 'TP1_HIT',
    eventKind: 'NEAR_TP2',
    entryPrice: '2645.50',
    stopLoss: '2645.50',
    tp2: '2668.00',
    floatingPips: 200,
    nearTpRemainingPips: 25,
    movedToBreakeven: true,
  });
  assert.match(nearTp2.plainText, /FBM FOREX — APPROACHING TP2/);
  assert.match(nearTp2.plainText, /25\.0 pips away from TP2 \(2668\.00\)/);

  const tp1 = buildFormattedTradeAlert({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    status: 'TP1_HIT',
    eventKind: 'OUTCOME_UPDATE',
    entryPrice: '2645.50',
    stopLoss: '2645.50',
    partialPips: 100,
    movedToBreakeven: true,
  });
  assert.match(tp1.plainText, /FBM FOREX — TP1 HIT/);
  assert.match(tp1.plainText, /XAU\/USD \(BUY, 1H\) hit TP1\./);
  assert.match(tp1.plainText, /Profit Secured: \+100\.0 pips/);

  const tp2 = buildFormattedTradeAlert({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    status: 'CLOSED_WIN',
    eventKind: 'OUTCOME_UPDATE',
    entryPrice: '2645.50',
    stopLoss: '2645.50',
    partialPips: 100,
    resultPips: 125,
    outcomeHint: 'TP2_HIT',
  });
  assert.match(tp2.plainText, /FBM FOREX — TP2 HIT/);
  assert.match(tp2.plainText, /XAU\/USD \(BUY, 1H\) hit TP2\. Trade closed in profit\./);
  assert.match(tp2.plainText, /Result: \+225\.0 pips \(\+100\.0p TP1, \+125\.0p TP2\)/);

  const breakeven = buildFormattedTradeAlert({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    status: 'CLOSED_WIN',
    eventKind: 'OUTCOME_UPDATE',
    entryPrice: '2645.50',
    stopLoss: '2645.50',
    partialPips: 100,
    resultPips: 0,
    outcomeHint: 'BREAKEVEN',
  });
  assert.match(breakeven.plainText, /FBM FOREX — CLOSED AT BREAKEVEN/);
  assert.match(breakeven.plainText, /closed the remaining position at breakeven after TP1\./);
  assert.match(breakeven.plainText, /Result: \+100\.0 pips \(\+100\.0p TP1, 0\.0p remaining\)/);

  const manualClose = buildFormattedTradeAlert({
    symbol: 'GBP/USD',
    side: 'SELL',
    orderType: 'MARKET',
    timeframe: '1H',
    status: 'CLOSED_WIN',
    eventKind: 'OUTCOME_UPDATE',
    entryPrice: '1.27000',
    stopLoss: '1.27400',
    resultPips: 42,
    outcomeHint: 'MANUAL_CLOSE',
  });
  assert.match(manualClose.plainText, /FBM FOREX — TRADE CLOSED/);
  assert.match(manualClose.plainText, /GBP\/USD \(SELL, 1H\) closed manually in profit\./);
  assert.match(manualClose.plainText, /Result: \+42\.0 pips/);

  const slHit = buildFormattedTradeAlert({
    symbol: 'GBP/USD',
    side: 'SELL',
    orderType: 'MARKET',
    timeframe: '1H',
    status: 'CLOSED_LOSS',
    eventKind: 'OUTCOME_UPDATE',
    entryPrice: '1.27000',
    stopLoss: '1.27400',
    resultPips: -40,
  });
  assert.match(slHit.plainText, /FBM FOREX — STOP LOSS HIT/);
  assert.match(slHit.plainText, /GBP\/USD \(SELL, 1H\) hit Stop Loss\. Trade closed\./);
  assert.match(slHit.plainText, /Result: -40\.0 pips/);

  const limitFilled = buildFormattedTradeAlert({
    symbol: 'EUR/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '4H',
    status: 'ACTIVE',
    eventKind: 'LIMIT_FILLED',
    entryPrice: '1.08400',
    stopLoss: '1.08050',
    tp1: '1.09000',
  });
  assert.match(limitFilled.plainText, /FBM FOREX — LIMIT ORDER ACTIVATED/);
  assert.match(limitFilled.plainText, /BUY Limit on EUR\/USD \(4H\) is now active at 1\.08400\./);

  const updated = buildFormattedTradeAlert({
    symbol: 'EUR/USD',
    side: 'BUY',
    orderType: 'LIMIT',
    timeframe: '4H',
    status: 'ACTIVE',
    eventKind: 'TRADE_UPDATE',
    entryPrice: '1.08350',
    stopLoss: '1.08000',
    tp1: '1.09000',
    editedInPlace: true,
    notes: 'Entry <adjusted> & SL widened',
  });
  assert.match(updated.plainText, /FBM FOREX — TRADE UPDATED/);
  assert.match(updated.plainText, /Updated BUY Limit — EUR\/USD \(4H\)/);
  assert.match(updated.htmlText, /Entry &lt;adjusted&gt; &amp; SL widened/);

  const reopened = buildFormattedTradeAlert({
    symbol: 'EUR/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '4H',
    status: 'ACTIVE',
    eventKind: 'OUTCOME_UPDATE',
    entryPrice: '1.08400',
    stopLoss: '1.08050',
    tp1: '1.09000',
  });
  assert.match(reopened.plainText, /FBM FOREX — TRADE REOPENED/);
  assert.match(reopened.plainText, /EUR\/USD \(BUY, 4H\) is active again\./);
});

test('buildVipPublicTeaserAlert handles VIP updates without mislabeling limit fills or edits as new signals', () => {
  const newVip = buildVipPublicTeaserAlert({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'LIMIT',
    timeframe: '1H',
    status: 'ACTIVE',
    eventKind: 'NEW_TRADE',
    tradesUrl: 'https://fbmforex.app/#trades',
  });
  assert.equal(newVip.skip, false);
  assert.match(newVip.plainText, /NEW VIP SIGNAL — XAU\/USD/);
  assert.match(newVip.plainText, /Setup: BUY Limit \(1H\)/);

  const limitFilled = buildVipPublicTeaserAlert({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    status: 'ACTIVE',
    eventKind: 'LIMIT_FILLED',
  });
  assert.equal(limitFilled.skip, false);
  assert.match(limitFilled.plainText, /VIP LIMIT ACTIVATED/);
  assert.doesNotMatch(limitFilled.plainText, /NEW VIP SIGNAL/);

  const updated = buildVipPublicTeaserAlert({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    status: 'ACTIVE',
    eventKind: 'TRADE_UPDATE',
  });
  assert.equal(updated.skip, false);
  assert.match(updated.plainText, /VIP TRADE UPDATED/);

  const tp2Result = buildVipPublicTeaserAlert({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    status: 'CLOSED_WIN',
    eventKind: 'OUTCOME_UPDATE',
    partialPips: 100,
    resultPips: 120,
    outcomeHint: 'TP2_HIT',
  });
  assert.equal(tp2Result.skip, false);
  assert.match(tp2Result.plainText, /Status: TP2 HIT \(\+220 pips\)/);

  const loss = buildVipPublicTeaserAlert({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    status: 'CLOSED_LOSS',
    eventKind: 'OUTCOME_UPDATE',
  });
  assert.equal(loss.skip, true);

  const nearTp1 = buildVipPublicTeaserAlert({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    status: 'IN_PROFIT',
    eventKind: 'NEAR_TP1',
  });
  assert.equal(nearTp1.skip, true);
});

test('VIP custom signal image is retained for VIP but replaced by a safe public card', async () => {
  const vipImageUrl = 'https://images.example.invalid/vip-private-signal.png';
  const calls = await captureTelegramDispatch({
    isVip: true,
    targetChannel: 'AUTO',
    notes: 'PRIVATE_NOTE_SECRET',
    snapshotUrl: vipImageUrl,
  });

  const vipPhoto = photoCallFor(calls, 'vip-test-chat');
  const publicPhoto = photoCallFor(calls, 'public-test-chat');
  const expectedPublicCard = await renderSignalCardPngBuffer({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'LIMIT',
    status: 'ACTIVE',
    timeframe: '1H',
    isVip: true,
  });
  assert.equal(vipPhoto.photoUrl, vipImageUrl);
  assert.equal(publicPhoto.photoUrl, undefined);
  assert.equal(publicPhoto.photoFileName, 'xauusd-buy-limit.png');
  assert.deepEqual(publicPhoto.photoBuffer, expectedPublicCard.buffer);
  assert.equal(
    calls.some(
      (call) =>
        call.chatId === 'public-test-chat' && call.photoUrl === vipImageUrl
    ),
    false
  );
  const publicText = messageTextFor(calls, 'public-test-chat');
  assert.doesNotMatch(publicText, /PRIVATE_(?:ENTRY|SL|TP1|TP2)_\d+/);
  assert.doesNotMatch(publicText, /PRIVATE_NOTE_SECRET/);
  assert.match(messageTextFor(calls, 'vip-test-chat'), /PRIVATE_ENTRY_123/);
  assert.match(messageTextFor(calls, 'vip-test-chat'), /PRIVATE_NOTE_SECRET/);
});

test('VIP custom outcome image is retained for VIP but replaced by a safe public card', async () => {
  const vipImageUrl = 'https://images.example.invalid/vip-private-outcome.png';
  const calls = await captureTelegramDispatch({
    isVip: true,
    status: 'CLOSED_WIN',
    orderType: 'MARKET',
    outcomeImageUrl: vipImageUrl,
    resultPips: 84,
  });

  const vipPhoto = photoCallFor(calls, 'vip-test-chat');
  const publicPhoto = photoCallFor(calls, 'public-test-chat');
  const expectedPublicCard = await renderOutcomeCardPngBuffer({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'MARKET',
    status: 'CLOSED_WIN',
    resultPips: 84,
    timeframe: '1H',
    isVip: true,
  });
  assert.equal(vipPhoto.photoUrl, vipImageUrl);
  assert.equal(publicPhoto.photoUrl, undefined);
  assert.equal(publicPhoto.photoFileName, 'xauusd-closed_win.png');
  assert.deepEqual(publicPhoto.photoBuffer, expectedPublicCard.buffer);
  assert.equal(
    calls.some(
      (call) =>
        call.chatId === 'public-test-chat' && call.photoUrl === vipImageUrl
    ),
    false
  );
});

test('VIP-only trade routed to the public channel uses a safe generated card', async () => {
  const vipImageUrl = 'https://images.example.invalid/vip-private-signal.png';
  const calls = await captureTelegramDispatch({
    isVip: true,
    targetChannel: 'FREE_ONLY',
    snapshotUrl: vipImageUrl,
  });

  const publicPhoto = photoCallFor(calls, 'public-test-chat');
  assert.equal(publicPhoto.photoUrl, undefined);
  assert.equal(publicPhoto.photoFileName, 'xauusd-buy-limit.png');
  assert.equal(
    calls.some(
      (call) =>
        call.chatId === 'public-test-chat' && call.photoUrl === vipImageUrl
    ),
    false
  );
  assert.equal(
    calls.some(
      (call) => call.operation === 'sendPhoto' && call.chatId === 'vip-test-chat'
    ),
    false
  );
});

test('VIP teaser falls back to text-only when that update has no safe card image', async () => {
  const calls = await captureTelegramDispatch({
    isVip: true,
    status: 'IN_PROFIT',
    floatingPips: 38,
    notes: 'PRIVATE_NOTE_SECRET',
    snapshotUrl: 'https://images.example.invalid/vip-running-trade.png',
  });

  assert.equal(
    calls.some(
      (call) => call.operation === 'sendPhoto' && call.chatId === 'public-test-chat'
    ),
    false
  );
  assert.equal(
    calls.some(
      (call) =>
        call.operation === 'sendMessage' && call.chatId === 'public-test-chat'
    ),
    true
  );
  const publicText = messageTextFor(calls, 'public-test-chat');
  assert.doesNotMatch(publicText, /PRIVATE_(?:ENTRY|SL|TP1|TP2)_\d+/);
  assert.doesNotMatch(publicText, /PRIVATE_NOTE_SECRET/);
});

test('VIP updates without a public teaser never fall back to private alert text', async () => {
  const cases = [
    {
      eventKind: 'OUTCOME_UPDATE',
      status: 'CLOSED_LOSS',
      targetChannel: 'BOTH',
      vipChatId: 'vip-test-chat',
    },
    {
      eventKind: 'NEAR_TP1',
      status: 'IN_PROFIT',
      targetChannel: 'FREE_ONLY',
      vipChatId: 'vip-test-chat',
    },
    {
      eventKind: 'NEAR_TP2',
      status: 'IN_PROFIT',
      targetChannel: 'AUTO',
      vipChatId: 'public-test-chat',
    },
  ] as const;

  for (const { eventKind, status, targetChannel, vipChatId } of cases) {
    const calls = await captureTelegramDispatch(
      {
        isVip: true,
        eventKind,
        status,
        targetChannel,
        notes: 'PRIVATE_NOTE_SECRET',
        snapshotUrl: 'https://images.example.invalid/vip-private.png',
      },
      vipChatId
    );

    assert.equal(
      calls.some((call) => call.chatId === 'public-test-chat'),
      false,
      `${targetChannel} ${eventKind} must not dispatch a public fallback`
    );
    if (targetChannel === 'BOTH') {
      assert.match(messageTextFor(calls, 'vip-test-chat'), /VIP STOP LOSS HIT/);
      assert.match(messageTextFor(calls, 'vip-test-chat'), /PRIVATE_NOTE_SECRET/);
    }
  }
});

test('explicitly public custom images remain unchanged', async () => {
  const publicImageUrl = 'https://images.example.invalid/public-signal.png';
  const calls = await captureTelegramDispatch({
    isVip: false,
    targetChannel: 'FREE_ONLY',
    notes: 'PRIVATE_NOTE_SECRET',
    snapshotUrl: publicImageUrl,
  });

  assert.equal(
    photoCallFor(calls, 'public-test-chat').photoUrl,
    publicImageUrl
  );
  const publicText = messageTextFor(calls, 'public-test-chat');
  assert.match(publicText, /PRIVATE_ENTRY_123/);
  assert.match(publicText, /PRIVATE_NOTE_SECRET/);
});

test('editing an existing public signal post replaces media with latest levels', async () => {
  const { calls, result } = await captureEditExistingDispatch(
    {
      alertType: 'TRADE',
      eventKind: 'TRADE_UPDATE',
      symbol: 'XAU/USD',
      side: 'BUY',
      orderType: 'MARKET',
      timeframe: '1H',
      status: 'ACTIVE',
      entryPrice: '4360.00',
      stopLoss: '4310.00',
      tp1: '4390.00',
      tp2: '4410.00',
      isVip: false,
      targetChannel: 'FREE_ONLY',
      snapshotUrl: 'https://images.example.invalid/old-signal-card.png',
      editExistingMessage: true,
      existingMessageRefs: ['free:123'],
    },
    { status: 200, ok: true }
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].operation, 'editMessageMedia');
  assert.equal(calls[0].chatId, 'public-test-chat');
  assert.ok(calls[0].photoBuffer);
  assert.equal(calls[0].photoUrl, undefined);
  assert.match(calls[0].messageText ?? '', /4360\.00|XAU\/USD/);
  assert.equal(result.telegramEdited, true);
  assert.equal(
    calls.some(
      (call) =>
        call.operation === 'sendPhoto' || call.operation === 'sendMessage'
    ),
    false
  );
});

test('editing an existing VIP signal post replaces private media and public teaser safely', async () => {
  const { calls, result } = await captureEditExistingDispatch(
    {
      alertType: 'TRADE',
      eventKind: 'TRADE_UPDATE',
      symbol: 'XAU/USD',
      side: 'BUY',
      orderType: 'MARKET',
      timeframe: '1H',
      status: 'ACTIVE',
      entryPrice: '4360.00',
      stopLoss: '4310.00',
      tp1: '4390.00',
      tp2: '4410.00',
      isVip: true,
      targetChannel: 'AUTO',
      snapshotUrl: 'https://images.example.invalid/old-vip-signal-card.png',
      editExistingMessage: true,
      existingMessageRefs: ['vip:456', 'free:123'],
    },
    { status: 200, ok: true }
  );

  const mediaCalls = calls.filter(
    (call) => call.operation === 'editMessageMedia'
  );
  assert.equal(mediaCalls.length, 2);
  assert.ok(
    mediaCalls.some((call) => call.chatId === 'vip-test-chat')
  );
  assert.ok(
    mediaCalls.some((call) => call.chatId === 'public-test-chat')
  );
  assert.equal(
    calls.some(
      (call) =>
        call.operation === 'sendPhoto' || call.operation === 'sendMessage'
    ),
    false
  );
  assert.equal(result.telegramEdited, true);
});

test('missing edit refs do not fall back to duplicate sends', async () => {
  const { calls, result } = await captureEditExistingDispatch(
    {
      alertType: 'TRADE',
      eventKind: 'TRADE_UPDATE',
      symbol: 'XAU/USD',
      side: 'BUY',
      orderType: 'MARKET',
      timeframe: '1H',
      status: 'ACTIVE',
      entryPrice: '4360.00',
      stopLoss: '4310.00',
      tp1: '4390.00',
      isVip: false,
      targetChannel: 'FREE_ONLY',
      editExistingMessage: true,
      existingMessageRefs: [],
    },
    { status: 200, ok: true }
  );

  assert.equal(calls.length, 0);
  assert.equal(result.telegramEdited, false);
  assert.equal(result.telegramStatus, 'failed');
  assert.match(
    String(result.telegramError ?? ''),
    /missing or invalid|duplicate/i
  );
});

test('failed existing-media edits retry safely and never send duplicates', async () => {
  const retryable = await captureEditExistingDispatch(
    {
      alertType: 'TRADE',
      eventKind: 'TRADE_UPDATE',
      symbol: 'XAU/USD',
      side: 'BUY',
      orderType: 'MARKET',
      timeframe: '1H',
      status: 'ACTIVE',
      entryPrice: '4360.00',
      stopLoss: '4310.00',
      tp1: '4390.00',
      isVip: false,
      targetChannel: 'FREE_ONLY',
      snapshotUrl: 'https://images.example.invalid/old-signal-card.png',
      editExistingMessage: true,
      existingMessageRefs: ['free:123'],
    },
    { status: 429, ok: false, description: 'Too Many Requests' }
  );
  assert.equal(retryable.calls.length, 1);
  assert.equal(retryable.calls[0].operation, 'editMessageMedia');
  assert.equal(retryable.result.telegramRetryable, true);
  assert.equal(
    retryable.calls.some(
      (call) =>
        call.operation === 'sendPhoto' || call.operation === 'sendMessage'
    ),
    false
  );

  const ambiguous = await captureEditExistingDispatch(
    {
      alertType: 'TRADE',
      eventKind: 'TRADE_UPDATE',
      symbol: 'XAU/USD',
      side: 'BUY',
      orderType: 'MARKET',
      timeframe: '1H',
      status: 'ACTIVE',
      entryPrice: '4360.00',
      stopLoss: '4310.00',
      tp1: '4390.00',
      isVip: false,
      targetChannel: 'FREE_ONLY',
      snapshotUrl: 'https://images.example.invalid/old-signal-card.png',
      editExistingMessage: true,
      existingMessageRefs: ['free:123'],
    },
    'network-error'
  );
  assert.equal(ambiguous.calls.length, 1);
  assert.equal(ambiguous.calls[0].operation, 'editMessageMedia');
  assert.equal(ambiguous.result.telegramRetryable, false);
  assert.equal(
    ambiguous.calls.some(
      (call) =>
        call.operation === 'sendPhoto' || call.operation === 'sendMessage'
    ),
    false
  );
});

test('missing or ambiguous VIP classification is never dispatched publicly', async () => {
  for (const classification of [undefined, 'unknown', null, 1]) {
    const vipImageUrl = 'https://images.example.invalid/unclassified-private.png';
    const calls = await captureTelegramDispatch({
      ...(classification === undefined ? {} : { isVip: classification }),
      targetChannel: 'BOTH',
      notes: 'PRIVATE_NOTE_SECRET',
      snapshotUrl: vipImageUrl,
    });

    assert.equal(
      calls.some((call) => call.chatId === 'public-test-chat'),
      false,
      'unclassified trade must not dispatch any public message or image'
    );
    assert.equal(
      calls.some(
        (call) =>
          call.chatId === 'public-test-chat' && call.photoUrl === vipImageUrl
      ),
      false
    );
    const vipPhoto = photoCallFor(calls, 'vip-test-chat');
    assert.equal(vipPhoto.photoUrl, vipImageUrl);
    assert.match(messageTextFor(calls, 'vip-test-chat'), /PRIVATE_ENTRY_123/);
    assert.match(messageTextFor(calls, 'vip-test-chat'), /PRIVATE_NOTE_SECRET/);
  }
});

test('unclassified trade alerts never use AUTO or FREE_ONLY public delivery', async () => {
  for (const targetChannel of ['AUTO', 'FREE_ONLY'] as const) {
    const calls = await captureTelegramDispatch({
      targetChannel,
      snapshotUrl:
        'https://images.example.invalid/unclassified-private.png',
    });
    assert.equal(
      calls.some((call) => call.chatId === 'public-test-chat'),
      false,
      `${targetChannel} must not dispatch an unclassified trade publicly`
    );
  }
});
