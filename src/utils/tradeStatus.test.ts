import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getDisplayTradeStatus,
  isTradeRunningInProfit,
} from './tradeStatus.js';

test('isTradeRunningInProfit returns false when live floating pips are zero or negative', () => {
  assert.equal(
    isTradeRunningInProfit(
      { status: 'IN_PROFIT', resultPips: 30 },
      { floatingPips: -12.5, isLimitPending: false }
    ),
    false
  );
  assert.equal(
    getDisplayTradeStatus(
      { status: 'IN_PROFIT', resultPips: 30 },
      { floatingPips: -12.5, isLimitPending: false }
    ),
    'ACTIVE'
  );

  assert.equal(
    isTradeRunningInProfit(
      { status: 'IN_PROFIT', resultPips: 15 },
      { floatingPips: 0, isLimitPending: false }
    ),
    false
  );
});

test('isTradeRunningInProfit returns false when limit order is still pending', () => {
  assert.equal(
    isTradeRunningInProfit(
      { status: 'IN_PROFIT', orderType: 'LIMIT', resultPips: 25 },
      { floatingPips: 10, isLimitPending: true }
    ),
    false
  );
});

test('isTradeRunningInProfit returns true when live floating pips are positive', () => {
  assert.equal(
    isTradeRunningInProfit(
      { status: 'IN_PROFIT', resultPips: 30 },
      { floatingPips: 24.2, isLimitPending: false }
    ),
    true
  );
  assert.equal(
    getDisplayTradeStatus(
      { status: 'IN_PROFIT', resultPips: 30 },
      { floatingPips: 24.2, isLimitPending: false }
    ),
    'IN_PROFIT'
  );
});

test('isTradeRunningInProfit falls back safely when live metrics are unavailable', () => {
  assert.equal(
    isTradeRunningInProfit({ status: 'IN_PROFIT', resultPips: 0 }, null),
    false
  );
  assert.equal(
    isTradeRunningInProfit({ status: 'IN_PROFIT' }, null),
    false
  );
  assert.equal(
    isTradeRunningInProfit({ status: 'IN_PROFIT', resultPips: 22 }, null),
    true
  );
  assert.equal(
    isTradeRunningInProfit(
      { status: 'IN_PROFIT', isVip: true, isUnlocked: false },
      null
    ),
    true
  );
});
