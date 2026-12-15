import assert from 'node:assert/strict';
import test from 'node:test';
import type { LiveTradeMetrics } from './forexMath.js';
import { resolveShareCardTradeMetrics } from './shareCardCanvas.js';

function makeLiveMetrics(
  overrides: Partial<LiveTradeMetrics> = {}
): LiveTradeMetrics {
  return {
    livePrice: 1.095,
    formattedPrice: '1.09500',
    floatingPips: 25.4,
    unitSuffix: 'pips',
    isLimitPending: false,
    distanceToEntryPips: 25.4,
    distanceToTp1Pips: 14.6,
    distanceToTp2Pips: 54.6,
    trigger: null,
    progressPct: 60,
    entryMarkerPct: 30,
    ...overrides,
  };
}

test('ACTIVE trade with live floating pips displays live pips, IN PROFIT status, and live market price', () => {
  const res = resolveShareCardTradeMetrics(
    {
      symbol: 'EUR/USD',
      status: 'ACTIVE',
      orderType: 'MARKET',
      isVip: false,
      isUnlocked: true,
    },
    makeLiveMetrics({ floatingPips: 18.6, formattedPrice: '1.09486' })
  );

  assert.equal(res.headlineText, '+18.6 pips');
  assert.equal(res.headlineColor, '#34D399');
  assert.equal(res.statusLabel, 'IN PROFIT');
  assert.equal(res.footerRightText, 'Live 1.09486 · Live Activity');
  assert.equal(res.isLiveQuoteActive, true);
});

test('IN_PROFIT trade with stale resultPips renders actual negative live floating pips instead of stale snapshot', () => {
  const res = resolveShareCardTradeMetrics(
    {
      symbol: 'GBP/USD',
      status: 'IN_PROFIT',
      orderType: 'MARKET',
      isVip: false,
      isUnlocked: true,
      resultPips: 35,
    },
    makeLiveMetrics({ floatingPips: -8.4, formattedPrice: '1.27120' })
  );

  assert.equal(res.headlineText, '-8.4 pips');
  assert.equal(res.headlineColor, '#F87171');
  assert.equal(res.statusLabel, 'ACTIVE · DRAWDOWN');
  assert.equal(res.footerRightText, 'Live 1.27120 · Live Activity');
  assert.equal(res.isLiveQuoteActive, true);
});

test('pending LIMIT order shows live distance to limit entry and live market price', () => {
  const res = resolveShareCardTradeMetrics(
    {
      symbol: 'XAU/USD',
      status: 'ACTIVE',
      orderType: 'LIMIT',
      isVip: false,
      isUnlocked: true,
    },
    makeLiveMetrics({
      isLimitPending: true,
      distanceToEntryPips: 14.5,
      floatingPips: -14.5,
      formattedPrice: '2641.45',
    })
  );

  assert.equal(res.headlineText, '14.5 pips');
  assert.equal(res.headlineColor, '#F59E0B');
  assert.equal(res.statusLabel, 'PENDING LIMIT');
  assert.equal(res.footerRightText, 'Live 2641.45 · Pending Limit');
  assert.equal(res.isLiveQuoteActive, true);
});

test('TP1_HIT trade displays live floating pips on runner plus banked partial pips', () => {
  const res = resolveShareCardTradeMetrics(
    {
      symbol: 'NAS100',
      status: 'TP1_HIT',
      orderType: 'MARKET',
      isVip: false,
      isUnlocked: true,
      partialPips: 40,
    },
    makeLiveMetrics({
      floatingPips: 82.3,
      unitSuffix: 'pts',
      formattedPrice: '21450.5',
    })
  );

  assert.equal(res.headlineText, '+82.3 pts');
  assert.equal(res.headlineColor, '#34D399');
  assert.equal(res.statusLabel, 'TP1 +40.0 · RUNNING');
  assert.equal(res.footerRightText, 'Live 21450.5 · TP1 Hit');
  assert.equal(res.isLiveQuoteActive, true);
});

test('locked VIP trade never exposes live price or live floating pips on the generated card', () => {
  const res = resolveShareCardTradeMetrics(
    {
      symbol: 'XAU/USD',
      status: 'ACTIVE',
      orderType: 'MARKET',
      isVip: true,
      isUnlocked: false,
    },
    makeLiveMetrics({ floatingPips: 50, formattedPrice: '2650.00' })
  );

  assert.equal(res.headlineText, null);
  assert.equal(res.statusLabel, 'VIP SIGNAL');
  assert.equal(res.footerRightText, 'VIP Exclusive Setup');
  assert.equal(res.isLiveQuoteActive, false);
});

test('open IN_PROFIT trade without live quotes or positive recorded pips falls back to ACTIVE SIGNAL', () => {
  const res = resolveShareCardTradeMetrics(
    {
      symbol: 'EUR/USD',
      status: 'IN_PROFIT',
      orderType: 'MARKET',
      isVip: false,
      isUnlocked: true,
      resultPips: 0,
    },
    null
  );

  assert.equal(res.headlineText, null);
  assert.equal(res.statusLabel, 'ACTIVE SIGNAL');
  assert.equal(res.footerRightText, 'Live Execution Setup');
  assert.equal(res.isLiveQuoteActive, false);
});

test('closed trade displays total settled pips with symbol unit', () => {
  const res = resolveShareCardTradeMetrics(
    {
      symbol: 'BTC/USD',
      status: 'CLOSED_WIN',
      orderType: 'MARKET',
      isVip: false,
      isUnlocked: true,
      partialPips: 120,
      resultPips: 230,
    },
    null
  );

  assert.equal(res.headlineText, '+350 pts');
  assert.equal(res.statusLabel, 'CLOSED WIN');
  assert.equal(res.footerRightText, 'Status: CLOSED WIN');
  assert.equal(res.isLiveQuoteActive, false);
});
