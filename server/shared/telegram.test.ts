import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFormattedTradeAlert,
  buildVipPublicTeaserAlert,
} from '../../src/utils/telegramPreview.js';
import { dispatchOwnerAlerts } from './telegram.js';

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

