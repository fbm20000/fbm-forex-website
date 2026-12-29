import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFormattedTradeAlert } from './telegramPreview';

test('single-target full target outcome formats as FULL TP HIT', () => {
  const alert = buildFormattedTradeAlert({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    status: 'CLOSED_WIN',
    eventKind: 'OUTCOME_UPDATE',
    entryPrice: '2350.00',
    stopLoss: '2340.00',
    tp1: '2360.00',
    tp2: '',
    riskPct: '1%',
    notes: '',
    isVip: false,
    revealVipLevels: true,
    resultPips: 100,
    outcomeHint: 'FULL_TP_HIT',
    includeLinks: false,
  });
  assert.match(alert.headline, /FULL TP HIT/);
  assert.match(alert.plainText, /hit the full target/);
  assert.doesNotMatch(alert.plainText, /TP1 HIT|TP1/);
});
