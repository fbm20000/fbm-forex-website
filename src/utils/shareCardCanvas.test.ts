import assert from 'node:assert/strict';
import test from 'node:test';
import type { SharedTrade } from '../types/trading.js';
import type { LiveTradeMetrics } from './forexMath.js';
import {
  renderShareCardPng,
  resolveShareCardTradeMetrics,
  type ShareRecapCardData,
} from './shareCardCanvas.js';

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

function makeTrade(overrides: Partial<SharedTrade> = {}): SharedTrade {
  return {
    id: 'trade-1',
    authorId: 'owner-1',
    authorName: 'Owner',
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    entryPrice: '2650.00',
    stopLoss: '2640.00',
    tp1: '2660.00',
    tp2: '2670.00',
    riskPct: '1.0%',
    status: 'ACTIVE',
    setupType: 'Swing Setup',
    notes: '',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    copiedCount: 0,
    likes: 0,
    ...overrides,
  };
}

async function renderWithMockCanvas(input: {
  trade?: SharedTrade | null;
  liveMetrics?: LiveTradeMetrics | null;
  recapData?: ShareRecapCardData | null;
}): Promise<{ drawnText: string[]; blob: Blob; dataUrl: string }> {
  const drawnText: string[] = [];
  const context = {
    beginPath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    quadraticCurveTo: () => undefined,
    closePath: () => undefined,
    fill: () => undefined,
    stroke: () => undefined,
    scale: () => undefined,
    fillRect: () => undefined,
    arc: () => undefined,
    fillText: (text: string) => {
      drawnText.push(text);
    },
    measureText: (text: string) => ({ width: text.length * 7 }),
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => context,
    toDataURL: () => 'data:image/png;base64,test',
    toBlob: (callback: (blob: Blob | null) => void) =>
      callback(new Blob(['test'], { type: 'image/png' })),
  };
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => canvas },
  });

  try {
    const asset = await renderShareCardPng(input);
    return { drawnText, blob: asset.blob, dataUrl: asset.dataUrl };
  } finally {
    if (previousDocument) {
      Object.defineProperty(globalThis, 'document', previousDocument);
    } else {
      Reflect.deleteProperty(globalThis, 'document');
    }
  }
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
  assert.equal(res.headlineLabel, 'FLOATING PIPS');
  assert.equal(res.headlineColor, '#34D399');
  assert.equal(res.statusLabel, 'IN PROFIT');
  assert.equal(res.footerRightText, 'Live 1.09486');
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
  assert.equal(res.headlineLabel, 'FLOATING PIPS');
  assert.equal(res.headlineColor, '#F87171');
  assert.equal(res.statusLabel, 'ACTIVE · DRAWDOWN');
  assert.equal(res.footerRightText, 'Live 1.27120');
  assert.equal(res.isLiveQuoteActive, true);
});

test('active LIMIT order stays pending without using the quote to infer execution', () => {
  const res = resolveShareCardTradeMetrics(
    {
      symbol: 'XAU/USD',
      status: 'ACTIVE',
      orderType: 'LIMIT',
      isVip: false,
      isUnlocked: true,
    },
    makeLiveMetrics({
      isLimitPending: false,
      distanceToEntryPips: 14.5,
      floatingPips: 14.5,
      formattedPrice: '2641.45',
    })
  );

  assert.equal(res.headlineText, null);
  assert.equal(res.distanceToEntryText, '14.5 pips');
  assert.equal(res.statusLabel, 'PENDING ORDER');
  assert.equal(res.footerRightText, 'Live 2641.45');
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
  assert.equal(res.headlineLabel, 'FLOATING PIPS');
  assert.equal(res.headlineColor, '#34D399');
  assert.equal(res.securedPipsText, '+40.0 pts');
  assert.equal(res.statusLabel, 'TP1 HIT · RUNNING');
  assert.equal(res.footerRightText, 'Live 21450.5');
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
  assert.equal(res.headlineLabel, null);
  assert.equal(res.securedPipsText, null);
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
  assert.equal(res.headlineLabel, null);
  assert.equal(res.statusLabel, 'ACTIVE SIGNAL');
  assert.equal(res.footerRightText, 'Live price unavailable');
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
  assert.equal(res.headlineLabel, 'FINAL RESULT');
  assert.equal(res.statusLabel, 'CLOSED WIN');
  assert.equal(res.footerRightText, 'Status: CLOSED WIN');
  assert.equal(res.isLiveQuoteActive, false);
});

test('closed single-target trade is not relabeled FULL TP by target fields', () => {
  const resolved = resolveShareCardTradeMetrics({
    symbol: 'EUR/USD',
    orderType: 'MARKET',
    status: 'CLOSED_WIN',
    isVip: false,
    isUnlocked: true,
    resultPips: 42,
    partialPips: undefined,
  });
  assert.equal(resolved.statusLabel, 'CLOSED WIN');
});

test('closed single-target FULL TP outcome displays FULL TP HIT', () => {
  const resolved = resolveShareCardTradeMetrics(
    {
      symbol: 'EUR/USD',
      orderType: 'MARKET',
      status: 'CLOSED_WIN',
      isVip: false,
      isUnlocked: true,
      resultPips: 42,
      partialPips: undefined,
    },
    null,
    'FULL_TP_HIT'
  );
  assert.equal(resolved.statusLabel, 'FULL TP HIT');
  assert.equal(resolved.footerRightText, 'Status: FULL TP HIT');
});

test('closed two-target TP2 outcome displays TP2 HIT / FULL TP', () => {
  const resolved = resolveShareCardTradeMetrics(
    {
      symbol: 'EUR/USD',
      orderType: 'MARKET',
      status: 'CLOSED_WIN',
      isVip: false,
      isUnlocked: true,
      partialPips: 40,
      resultPips: 20,
    },
    null,
    'TP2_HIT'
  );
  assert.equal(resolved.statusLabel, 'TP2 HIT / FULL TP');
  assert.equal(resolved.footerRightText, 'Status: TP2 HIT / FULL TP');
});

test('TP1 without a valid quote shows secured pips without floating pips or a price', () => {
  const res = resolveShareCardTradeMetrics(
    {
      symbol: 'XAU/USD',
      status: 'TP1_HIT',
      orderType: 'MARKET',
      isVip: false,
      isUnlocked: true,
      partialPips: 18.5,
    },
    makeLiveMetrics({ livePrice: 0, formattedPrice: '0.00000' })
  );

  assert.equal(res.headlineText, null);
  assert.equal(res.headlineLabel, null);
  assert.equal(res.securedPipsText, '+18.5 pips');
  assert.equal(res.statusLabel, 'TP1 HIT');
  assert.equal(res.footerRightText, 'Live price unavailable');
  assert.equal(res.isLiveQuoteActive, false);
});

test('locked VIP canvas card masks every level and live metric', async () => {
  const { drawnText, blob, dataUrl } = await renderWithMockCanvas({
    trade: makeTrade({
      isVip: true,
      isUnlocked: false,
      entryPrice: 'VIP_ENTRY_2650',
      stopLoss: 'VIP_SL_2640',
      tp1: 'VIP_TP1_2660',
      tp2: 'VIP_TP2_2670',
      riskPct: '2.0%',
    }),
    liveMetrics: makeLiveMetrics({
      formattedPrice: '2666.66',
      floatingPips: 999,
    }),
  });
  const renderedText = drawnText.join('\n');

  assert.equal(blob.type, 'image/png');
  assert.equal(dataUrl, 'data:image/png;base64,test');
  assert.match(renderedText, /VIP SIGNAL/);
  assert.equal(drawnText.filter((text) => text === 'VIP').length, 4);
  assert.match(renderedText, /RISK: 2\.0%/);
  assert.doesNotMatch(
    renderedText,
    /VIP_ENTRY_2650|VIP_SL_2640|VIP_TP1_2660|VIP_TP2_2670|2666\.66|\+999/
  );
});

test('active trades display LIVE TRADE and configured risk exactly', async () => {
  const { drawnText } = await renderWithMockCanvas({
    trade: makeTrade({ riskPct: '0.75%' }),
    liveMetrics: makeLiveMetrics(),
  });
  const renderedText = drawnText.join('\n');

  assert.match(renderedText, /LIVE TRADE/);
  assert.match(renderedText, /RISK: 0\.75%/);
  assert.doesNotMatch(renderedText, /POSITION RISK|RISK: NOT SET/);
});

test('pending orders display PENDING ORDER and secondary distance after trade levels', async () => {
  const { drawnText } = await renderWithMockCanvas({
    trade: makeTrade({ orderType: 'LIMIT', status: 'ACTIVE' }),
    liveMetrics: makeLiveMetrics({
      isLimitPending: false,
      distanceToEntryPips: 14.5,
      floatingPips: 14.5,
    }),
  });
  const pendingDistanceIndex = drawnText.findIndex((text) =>
    text.includes('DISTANCE TO ENTRY: 14.5 pips')
  );
  const tp2Index = drawnText.indexOf('TP2');
  const renderedText = drawnText.join('\n');

  assert.match(renderedText, /PENDING ORDER/);
  assert.doesNotMatch(renderedText, /LIVE TRADE|FLOATING PIPS/);
  assert.ok(pendingDistanceIndex > tp2Index);
});

test('OFF and missing risk are shown as not set', async () => {
  const offRisk = await renderWithMockCanvas({
    trade: makeTrade({ riskPct: 'OFF' }),
  });
  const missingRisk = await renderWithMockCanvas({
    trade: makeTrade({ riskPct: '' }),
  });

  assert.match(offRisk.drawnText.join('\n'), /RISK: NOT SET/);
  assert.doesNotMatch(offRisk.drawnText.join('\n'), /RISK: OFF/);
  assert.match(missingRisk.drawnText.join('\n'), /RISK: NOT SET/);
});

test('missing optional levels and risk render without invented values or a quote', async () => {
  const { drawnText } = await renderWithMockCanvas({
    trade: makeTrade({
      timeframe: '1H',
      orderType: 'OFF',
      setupType: 'Off',
      entryPrice: '',
      stopLoss: '',
      tp1: undefined,
      tp2: undefined,
      riskPct: '',
    }),
  });
  const renderedText = drawnText.join('\n');

  assert.match(renderedText, /XAUUSD/);
  assert.match(renderedText, /—/);
  assert.match(renderedText, /RISK: NOT SET/);
  assert.match(renderedText, /Live price unavailable/);
  assert.doesNotMatch(renderedText, /1\.0%|undefined|Live 0/);
});

test('recap card keeps its existing content and PNG preview output', async () => {
  const { drawnText, blob, dataUrl } = await renderWithMockCanvas({
    recapData: {
      periodLabel: 'Q4 2026',
      totalClosed: 12,
      wins: 8,
      losses: 4,
      winRatePct: 66.7,
      netPips: 145.5,
      profitFactor: 1.8,
      topPair: 'XAU/USD',
      topPairPips: 92,
    },
  });
  const renderedText = drawnText.join('\n');

  assert.equal(blob.type, 'image/png');
  assert.equal(dataUrl, 'data:image/png;base64,test');
  assert.match(renderedText, /Q4 2026/);
  assert.match(renderedText, /12 Settled Trades/);
  assert.match(renderedText, /WIN RATE/);
  assert.match(renderedText, /NET PIPS/);
  assert.match(renderedText, /8W \/ 4L/);
});
