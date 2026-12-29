import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateLiveTradeMetrics } from './liveTradeMetrics';

const singleBuy = {
  symbol: 'EUR/USD',
  side: 'BUY' as const,
  orderType: 'MARKET' as const,
  status: 'ACTIVE' as const,
  entryPrice: '1.10000',
  stopLoss: '1.09000',
  tp1: '1.11000',
};

const singleSell = {
  symbol: 'EUR/USD',
  side: 'SELL' as const,
  orderType: 'MARKET' as const,
  status: 'ACTIVE' as const,
  entryPrice: '1.10000',
  stopLoss: '1.11000',
  tp1: '1.09000',
};

test('single-target BUY and SELL positive floating pips remain running in profit', () => {
  assert.equal(calculateLiveTradeMetrics(singleBuy, 1.105)?.trigger, null);
  assert.equal(calculateLiveTradeMetrics(singleSell, 1.095)?.trigger, null);
});

test('single-target BUY and SELL reach the only target as TP2_HIT internally', () => {
  assert.equal(calculateLiveTradeMetrics(singleBuy, 1.110)?.trigger, 'TP2_HIT');
  assert.equal(calculateLiveTradeMetrics(singleSell, 1.090)?.trigger, 'TP2_HIT');
  assert.equal(calculateLiveTradeMetrics(singleBuy, 1.1101)?.trigger, 'TP2_HIT');
  assert.equal(calculateLiveTradeMetrics(singleSell, 1.0899)?.trigger, 'TP2_HIT');
});

test('two-target BUY and SELL retain TP1 then TP2 workflow', () => {
  const buy = { ...singleBuy, tp2: '1.12000' };
  const sell = { ...singleSell, tp2: '1.08000' };
  assert.equal(calculateLiveTradeMetrics(buy, 1.1101)?.trigger, 'TP1_HIT');
  assert.equal(calculateLiveTradeMetrics(buy, 1.110)?.trigger, 'TP1_HIT');
  assert.equal(calculateLiveTradeMetrics(buy, 1.120)?.trigger, 'TP2_HIT');
  assert.equal(
    calculateLiveTradeMetrics({ ...buy, status: 'TP1_HIT' }, 1.1201)?.trigger,
    'TP2_HIT'
  );
  assert.equal(calculateLiveTradeMetrics(sell, 1.0899)?.trigger, 'TP1_HIT');
  assert.equal(calculateLiveTradeMetrics(sell, 1.090)?.trigger, 'TP1_HIT');
  assert.equal(calculateLiveTradeMetrics(sell, 1.080)?.trigger, 'TP2_HIT');
  assert.equal(
    calculateLiveTradeMetrics({ ...sell, status: 'TP1_HIT' }, 1.0799)?.trigger,
    'TP2_HIT'
  );
});

test('stop loss retains priority over a single-target final target', () => {
  assert.equal(calculateLiveTradeMetrics(singleBuy, 1.090)?.trigger, 'SL_HIT');
  assert.equal(calculateLiveTradeMetrics(singleSell, 1.110)?.trigger, 'SL_HIT');
  assert.equal(calculateLiveTradeMetrics(singleBuy, 1.0899)?.trigger, 'SL_HIT');
  assert.equal(calculateLiveTradeMetrics(singleSell, 1.1101)?.trigger, 'SL_HIT');
});

test('malformed or non-positive target values do not create a two-target mode', () => {
  assert.equal(
    calculateLiveTradeMetrics({ ...singleBuy, tp2: '0' }, 1.110)?.trigger,
    'TP2_HIT'
  );
  assert.equal(
    calculateLiveTradeMetrics({ ...singleBuy, tp2: '1.2abc' }, 1.110)?.trigger,
    'TP2_HIT'
  );
});

test('pending LIMIT orders remain pending until entry fill', () => {
  assert.equal(
    calculateLiveTradeMetrics(
      { ...singleBuy, orderType: 'LIMIT' },
      1.105
    )?.trigger,
    null
  );
  assert.equal(
    calculateLiveTradeMetrics(
      { ...singleBuy, orderType: 'LIMIT' },
      1.0999
    )?.trigger,
    'LIMIT_FILLED'
  );
  assert.equal(
    calculateLiveTradeMetrics(
      { ...singleSell, orderType: 'LIMIT' },
      1.095
    )?.trigger,
    null
  );
  assert.equal(
    calculateLiveTradeMetrics(
      { ...singleSell, orderType: 'LIMIT' },
      1.1001
    )?.trigger,
    'LIMIT_FILLED'
  );
});
