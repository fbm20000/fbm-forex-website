import assert from 'node:assert/strict';
import test from 'node:test';
import {
  renderOutcomeCardPngBuffer,
  renderSignalCardPngBuffer,
} from './cards.js';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test('signal and outcome SVGs render to PNG buffers through the shared card pipeline', async () => {
  const signal = await renderSignalCardPngBuffer({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'LIMIT',
    status: 'ACTIVE',
    timeframe: '1H',
    entryPrice: '2650.00',
    stopLoss: '2640.00',
    tp1: '2660.00',
    distanceToEntry: '14.5 pips',
  });
  const outcome = await renderOutcomeCardPngBuffer({
    symbol: 'XAU/USD',
    side: 'BUY',
    status: 'TP1_HIT',
    partialPips: 42.5,
    floatingPips: 13.5,
  });
  const updatedSignal = await renderSignalCardPngBuffer({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'LIMIT',
    status: 'ACTIVE',
    timeframe: '1H',
    entryPrice: '2651.00',
    stopLoss: '2640.00',
    tp1: '2660.00',
  });
  const legacySignal = await renderSignalCardPngBuffer({
    symbol: 'EUR/USD',
    side: 'SELL',
    orderType: 'MARKET',
  });
  const legacyOutcome = await renderOutcomeCardPngBuffer({
    symbol: 'EUR/USD',
    side: 'SELL',
    status: 'CLOSED_LOSS',
    resultPips: -20,
  });

  assert.deepEqual(signal.buffer.subarray(0, 8), PNG_SIGNATURE);
  assert.deepEqual(outcome.buffer.subarray(0, 8), PNG_SIGNATURE);
  assert.deepEqual(legacySignal.buffer.subarray(0, 8), PNG_SIGNATURE);
  assert.deepEqual(legacyOutcome.buffer.subarray(0, 8), PNG_SIGNATURE);
  assert.notDeepEqual(updatedSignal.buffer, signal.buffer);
  assert.equal(signal.fileName, 'xauusd-buy-limit.png');
  assert.equal(outcome.fileName, 'xauusd-tp1_hit.png');
});
