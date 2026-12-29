import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getClosedOutcomeLabel,
  getDisplayTradeStatus,
  isTradeRunningInProfit,
} from './tradeStatus.js';

test('closed outcome labels distinguish full target from TP2 timeline notes', () => {
  assert.equal(
    getClosedOutcomeLabel([
      {
        id: 'full',
        tradeId: 'trade-1',
        authorId: 'owner',
        kind: 'CLOSED_WIN',
        status: 'CLOSED_WIN',
        note: 'Full target hit near 1.11000.',
        createdAt: 1,
      },
    ]),
    'FULL_TP_HIT'
  );
  assert.equal(
    getClosedOutcomeLabel([
      {
        id: 'tp2',
        tradeId: 'trade-1',
        authorId: 'owner',
        kind: 'CLOSED_WIN',
        status: 'CLOSED_WIN',
        note: 'TP2 hit near 1.12000.',
        createdAt: 1,
      },
    ]),
    'TP2_HIT'
  );
  assert.equal(
    getClosedOutcomeLabel([
      {
        id: 'manual',
        tradeId: 'trade-1',
        authorId: 'owner',
        kind: 'CLOSED_WIN',
        status: 'CLOSED_WIN',
        note: 'Trade closed manually.',
        createdAt: 1,
      },
    ]),
    null
  );
});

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
