import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hasExplicitTradeClassification,
  isSafePublicSharedTradeProjection,
  maskVipTradeFieldsForPublic,
  VIP_LOCKED_TRADE_VALUE,
  VIP_MASKED_TRADE_NOTES,
} from './sharedTradeVisibility.js';

test('only explicit boolean trade classifications are recognized', () => {
  assert.equal(hasExplicitTradeClassification(false), true);
  assert.equal(hasExplicitTradeClassification(true), true);
  assert.equal(hasExplicitTradeClassification(undefined), false);
  assert.equal(hasExplicitTradeClassification('false'), false);
  assert.equal(hasExplicitTradeClassification(null), false);
});

test('VIP fields remain masked while access is unavailable or stale', () => {
  assert.deepEqual(
    maskVipTradeFieldsForPublic({
      tp1: 'PRIVATE_TP1',
      tp2: 'PRIVATE_TP2',
    }),
    {
      entryPrice: VIP_LOCKED_TRADE_VALUE,
      stopLoss: VIP_LOCKED_TRADE_VALUE,
      tp1: VIP_LOCKED_TRADE_VALUE,
      tp2: VIP_LOCKED_TRADE_VALUE,
      notes: VIP_MASKED_TRADE_NOTES,
      snapshotUrl: undefined,
      outcomeImageUrl: undefined,
    }
  );
});

test('public shared-trade projections admit public trades and fully masked VIP teasers only', () => {
  assert.equal(isSafePublicSharedTradeProjection({ isVip: false }), true);
  assert.equal(
    isSafePublicSharedTradeProjection({
      isVip: true,
      entryPrice: VIP_LOCKED_TRADE_VALUE,
      stopLoss: VIP_LOCKED_TRADE_VALUE,
      tp1: VIP_LOCKED_TRADE_VALUE,
      tp2: VIP_LOCKED_TRADE_VALUE,
      notes: VIP_MASKED_TRADE_NOTES,
      snapshotUrl: null,
      outcomeImageUrl: null,
    }),
    true
  );
  assert.equal(isSafePublicSharedTradeProjection({ isVip: undefined }), false);
  assert.equal(isSafePublicSharedTradeProjection({ isVip: 'false' }), false);
  assert.equal(
    isSafePublicSharedTradeProjection({
      isVip: true,
      entryPrice: '1.1000',
      stopLoss: VIP_LOCKED_TRADE_VALUE,
      tp1: VIP_LOCKED_TRADE_VALUE,
      tp2: VIP_LOCKED_TRADE_VALUE,
      notes: VIP_MASKED_TRADE_NOTES,
      snapshotUrl: null,
      outcomeImageUrl: null,
    }),
    false
  );
  assert.equal(
    isSafePublicSharedTradeProjection({
      isVip: true,
      entryPrice: VIP_LOCKED_TRADE_VALUE,
      stopLoss: VIP_LOCKED_TRADE_VALUE,
      tp1: VIP_LOCKED_TRADE_VALUE,
      tp2: VIP_LOCKED_TRADE_VALUE,
      notes: VIP_MASKED_TRADE_NOTES,
      snapshotUrl: 'https://example.invalid/private-chart.png',
      outcomeImageUrl: null,
    }),
    false
  );
});
