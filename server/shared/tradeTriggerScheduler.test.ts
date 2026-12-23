import assert from 'node:assert/strict';
import test from 'node:test';
import type { Firestore } from 'firebase-admin/firestore';
import {
  buildTradeTriggerPlan,
  parseTrade,
  queueTrigger,
  resolveTradeTriggerDeliveryOutcome,
  sendPendingDeliveries,
  triggerEventId,
  type TriggerTrade,
} from './tradeTriggerScheduler.js';
import type { DispatchPayload } from './telegram.js';

const trade: TriggerTrade = {
  id: 'trade-1',
  authorId: 'owner-1',
  symbol: 'EUR/USD',
  side: 'BUY',
  orderType: 'MARKET',
  timeframe: '1H',
  status: 'ACTIVE',
  entryPrice: '1.10000',
  stopLoss: '1.09000',
  tp1: '1.11000',
  tp2: '1.12000',
  riskPct: '1%',
  notes: '',
  isVip: false,
  telegramTarget: 'AUTO',
  autoTriggerAlerts: true,
  autoProfitAlertEnabled: false,
  autoProfitMoveSlBe: false,
  autoTp1MoveSlBe: true,
  autoNearTp1Enabled: false,
  autoNearTp2Enabled: false,
  timelineCount: 0,
  autoTriggerCycle: 0,
  updatedAtMs: 1,
};

test('builds the same stop-loss, TP1, and TP2 outcomes as the live trade rules', () => {
  const stopped = buildTradeTriggerPlan(trade, 1.0899);
  assert.equal(stopped?.trigger, 'SL_HIT');
  assert.equal(stopped?.status, 'CLOSED_LOSS');
  assert.ok((stopped?.resultPips ?? 0) < 0);

  const tp1 = buildTradeTriggerPlan(trade, 1.1101);
  assert.equal(tp1?.status, 'TP1_HIT');
  assert.equal(tp1?.partialPips, 101);
  assert.equal(tp1?.stopLoss, trade.entryPrice);

  const tp2 = buildTradeTriggerPlan(
    { ...trade, status: 'TP1_HIT', partialPips: 100 },
    1.1201
  );
  assert.equal(tp2?.status, 'CLOSED_WIN');
  assert.equal(tp2?.outcomeHint, 'TP2_HIT');
  assert.equal(tp2?.partialPips, 100);
});

test('handles breakeven stop-outs, limit fills, and per-trigger alert settings', () => {
  const breakeven = buildTradeTriggerPlan(
    {
      ...trade,
      status: 'TP1_HIT',
      stopLoss: trade.entryPrice,
      partialPips: 80,
    },
    1.0999
  );
  assert.equal(breakeven?.status, 'CLOSED_WIN');
  assert.equal(breakeven?.outcomeHint, 'BREAKEVEN');
  assert.equal(breakeven?.resultPips, 0);
  assert.equal(breakeven?.partialPips, 80);

  const limitFill = buildTradeTriggerPlan(
    { ...trade, orderType: 'LIMIT' },
    1.0999
  );
  assert.equal(limitFill?.trigger, 'LIMIT_FILLED');
  assert.equal(limitFill?.orderType, 'MARKET');

  const nearTp1 = buildTradeTriggerPlan(
    {
      ...trade,
      autoTriggerAlerts: false,
      autoNearTp1Enabled: true,
      autoNearTpBufferPips: 10,
    },
    1.1095
  );
  assert.equal(nearTp1?.eventKind, 'NEAR_TP1');
  assert.equal(nearTp1?.status, 'IN_PROFIT');
  assert.equal(
    buildTradeTriggerPlan(
      { ...trade, autoTriggerAlerts: false },
      1.0899
    ),
    null
  );
});

test('evaluates VIP trades using their server-loaded private levels', () => {
  const vipTrade = { ...trade, isVip: true };
  const stopped = buildTradeTriggerPlan(vipTrade, 1.0899);
  assert.equal(stopped?.trigger, 'SL_HIT');
  assert.equal(stopped?.status, 'CLOSED_LOSS');
});

test('rejects trades with missing or malformed VIP classification', () => {
  for (const isVip of [undefined, null, 'true', 1]) {
    const raw = { ...trade, isVip };
    assert.equal(parseTrade('unclassified-trade', raw), null);
  }

  const publicTrade = parseTrade('public-trade', { ...trade, isVip: false });
  assert.equal(publicTrade?.isVip, false);
  assert.equal(publicTrade?.entryPrice, trade.entryPrice);
});

test('skips all scheduler writes for tombstoned public and VIP trades', async () => {
  interface TestReference {
    path: string;
    collection(name: string): {
      doc(id: string): TestReference;
    };
  }

  interface TestTransaction {
    get(reference: TestReference): Promise<{ exists: boolean }>;
    update(reference: TestReference, data: unknown): void;
    set(reference: TestReference, data: unknown): void;
    create(reference: TestReference, data: unknown): void;
  }

  for (const isVip of [false, true]) {
    const tombstonedTrade = {
      ...trade,
      id: isVip ? 'deleted-vip-trade' : 'deleted-public-trade',
      isVip,
    };
    const plan = buildTradeTriggerPlan(tombstonedTrade, 1.0899);
    assert.ok(plan);

    const reads: string[] = [];
    const writes: string[] = [];
    const createReference = (path: string): TestReference => ({
      path,
      collection: (name) => ({
        doc: (id) => createReference(`${path}/${name}/${id}`),
      }),
    });
    const transaction: TestTransaction = {
      get: async (reference) => {
        reads.push(reference.path);
        return {
          exists: reference.path === `deletedTradeIds/${tombstonedTrade.id}`,
        };
      },
      update: (reference) => writes.push(`update:${reference.path}`),
      set: (reference) => writes.push(`set:${reference.path}`),
      create: (reference) => writes.push(`create:${reference.path}`),
    };
    const fakeFirestore = {
      collection: (name: string) => ({
        doc: (id: string) => createReference(`${name}/${id}`),
      }),
      runTransaction: <T>(
        callback: (transaction: TestTransaction) => Promise<T>
      ) => callback(transaction),
    } as unknown as Firestore;

    const queued = await queueTrigger(
      fakeFirestore,
      tombstonedTrade,
      plan,
      1.0899,
      1_700_000_000_000,
      1_700_000_000_000
    );

    assert.equal(queued, false);
    assert.deepEqual(reads, [`deletedTradeIds/${tombstonedTrade.id}`]);
    assert.deepEqual(writes, []);
  }
});

function createPendingDeliveryHarness({
  isVip,
  tombstoned = false,
  tombstoneAfterClaim = false,
}: {
  isVip: boolean;
  tombstoned?: boolean;
  tombstoneAfterClaim?: boolean;
}) {
  const deliveryPath = 'tradeAlertDeliveries/event-1';
  const deliveryRef = { path: deliveryPath };
  const deliveryData: Record<string, unknown> = {
    eventId: 'event-1',
    tradeId: trade.id,
    status: 'PENDING',
    attempts: 0,
    createdAt: 1_000,
    retryAt: 0,
    payload: {
      alertType: 'TRADE',
      tradeId: trade.id,
      symbol: trade.symbol,
      side: trade.side,
      isVip,
      targetChannel: isVip ? 'VIP_ONLY' : 'FREE_ONLY',
    },
  };
  const state = { tombstoned };
  interface HarnessReference {
    path: string;
  }
  interface HarnessSnapshot {
    exists: boolean;
    data?: () => Record<string, unknown>;
    get?: (field: string) => unknown;
  }
  interface HarnessTransaction {
    get(reference: HarnessReference): Promise<HarnessSnapshot>;
    update(reference: HarnessReference, update: Record<string, unknown>): void;
  }
  const transaction = {
    get: async (reference: HarnessReference): Promise<HarnessSnapshot> => {
      if (reference.path.startsWith('deletedTradeIds/')) {
        return { exists: state.tombstoned };
      }
      if (reference.path === deliveryPath) {
        const snapshotData = { ...deliveryData };
        return {
          exists: true,
          data: () => snapshotData,
          get: (field: string) => snapshotData[field],
        };
      }
      throw new Error(`Unexpected test reference: ${reference.path}`);
    },
    update: (reference: HarnessReference, update: Record<string, unknown>) => {
      if (reference.path !== deliveryPath) {
        throw new Error(`Unexpected test update: ${reference.path}`);
      }
      Object.assign(deliveryData, update);
      if (update.status === 'SENDING' && tombstoneAfterClaim) {
        state.tombstoned = true;
      }
    },
  };
  const fakeFirestore = {
    collection: (name: string) => {
      if (name === 'tradeAlertDeliveries') {
        const query: {
          where: () => typeof query;
          limit: () => typeof query;
          get: () => Promise<{ docs: Array<{ ref: typeof deliveryRef }> }>;
        } = {
          where: () => query,
          limit: () => query,
          get: async () => ({ docs: [{ ref: deliveryRef }] }),
        };
        return query;
      }
      if (name === 'deletedTradeIds') {
        return { doc: (id: string) => ({ path: `${name}/${id}` }) };
      }
      throw new Error(`Unexpected test collection: ${name}`);
    },
    runTransaction: <T>(
      callback: (transaction: HarnessTransaction) => Promise<T>
    ) => callback(transaction),
  } as unknown as Firestore;

  return { firestore: fakeFirestore, deliveryData };
}

test('blocks queued public and VIP deliveries tombstoned before claiming', async () => {
  for (const isVip of [false, true]) {
    const { firestore, deliveryData } = createPendingDeliveryHarness({
      isVip,
      tombstoned: true,
    });
    let dispatchCount = 0;

    await sendPendingDeliveries(firestore, 2_000, async () => {
      dispatchCount += 1;
      return { ok: true, status: 200, body: {} };
    });

    assert.equal(dispatchCount, 0);
    assert.equal(deliveryData.status, 'BLOCKED');
    assert.equal(deliveryData.attempts, 0);
    assert.equal(deliveryData.retryable, false);
  }
});

test('blocks public and VIP deliveries tombstoned after claiming but before dispatch', async () => {
  for (const isVip of [false, true]) {
    const { firestore, deliveryData } = createPendingDeliveryHarness({
      isVip,
      tombstoneAfterClaim: true,
    });
    let dispatchCount = 0;

    await sendPendingDeliveries(firestore, 2_000, async () => {
      dispatchCount += 1;
      return { ok: true, status: 200, body: {} };
    });

    assert.equal(dispatchCount, 0);
    assert.equal(deliveryData.status, 'BLOCKED');
    assert.equal(deliveryData.attempts, 1);
    assert.equal(deliveryData.retryable, false);
  }
});

test('dispatches non-deleted public and VIP deliveries normally', async () => {
  for (const isVip of [false, true]) {
    const { firestore, deliveryData } = createPendingDeliveryHarness({ isVip });
    const dispatchedBodies: DispatchPayload[] = [];

    const sent = await sendPendingDeliveries(firestore, 2_000, async (request) => {
      dispatchedBodies.push(request.body);
      return {
        ok: true,
        status: 200,
        body: {
          telegramStatus: isVip ? 'skipped' : 'sent',
          vipTelegramStatus: isVip ? 'sent' : 'skipped',
        },
      };
    });

    assert.equal(sent, 1);
    assert.equal(dispatchedBodies.length, 1);
    assert.equal(dispatchedBodies[0].isVip, isVip);
    assert.equal(
      dispatchedBodies[0].targetChannel,
      isVip ? 'VIP_ONLY' : 'FREE_ONLY'
    );
    assert.equal(deliveryData.status, 'SENT');
  }
});

test('changed trade levels create a new idempotent trigger event without requiring edit counters', () => {
  const plan = buildTradeTriggerPlan(trade, 1.0899);
  assert.ok(plan);
  const editedTrade = { ...trade, stopLoss: '1.09500', autoTriggerCycle: 0 };
  assert.notEqual(
    triggerEventId(trade, plan),
    triggerEventId(editedTrade, plan)
  );
  assert.equal(
    triggerEventId(trade, plan),
    triggerEventId({ ...trade }, plan)
  );
});

test('retries only explicit safe failures and records partial and uncertain delivery', () => {
  const retry = resolveTradeTriggerDeliveryOutcome(
    {
      telegramStatus: 'failed',
      vipTelegramStatus: 'failed',
      telegramError: 'Telegram rate limited',
      telegramRetryable: true,
    },
    1,
    10_000,
    10_001
  );
  assert.equal(retry.status, 'PENDING');
  assert.equal(retry.retryable, true);
  assert.equal(retry.retryAt, 40_001);

  const partial = resolveTradeTriggerDeliveryOutcome(
    {
      telegramStatus: 'sent',
      vipTelegramStatus: 'failed',
      vipTelegramError: 'Telegram rate limited',
      telegramRetryable: true,
    },
    1,
    10_000,
    10_001
  );
  assert.equal(partial.status, 'PARTIAL');
  assert.equal(partial.retryable, false);

  const unknown = resolveTradeTriggerDeliveryOutcome(
    {
      telegramStatus: 'failed',
      vipTelegramStatus: 'not_configured',
      telegramError: 'Telegram reply delivery outcome is unknown.',
      telegramRetryable: false,
    },
    1,
    10_000,
    10_001
  );
  assert.equal(unknown.status, 'UNKNOWN');
  assert.equal(unknown.retryable, false);
});
