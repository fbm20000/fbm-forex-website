import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTradeTriggerPlan,
  resolveTradeTriggerDeliveryOutcome,
  triggerEventId,
  type TriggerTrade,
} from './tradeTriggerScheduler.js';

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
