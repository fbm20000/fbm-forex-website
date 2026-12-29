import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOutcomeCardUrl,
  buildOutcomeCardSvg,
  buildSignalCardUrl,
  buildSignalCardSvg,
  getSignalCardMeta,
} from './signalCardSvg.js';

test('signal SVG renders premium branding, pending status, metadata, and supplied levels', () => {
  const svg = buildSignalCardSvg({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'LIMIT',
    status: 'ACTIVE',
    timeframe: '1H',
    setupType: 'Swing Setup',
    entryPrice: '2650.00',
    stopLoss: '2640.00',
    tp1: '2660.00',
  });

  assert.match(svg, /fill="#080A0D"/);
  assert.match(svg, /FBM FOREX/);
  assert.match(svg, /GOLD · XAUUSD/);
  assert.match(svg, /PENDING ORDER/);
  assert.match(svg, /1H  •  Swing Setup/);
  assert.match(svg, />ENTRY</);
  assert.match(svg, />2650\.00</);
  assert.match(svg, />STOP LOSS</);
  assert.match(svg, />2640\.00</);
  assert.match(svg, />TP</);
  assert.doesNotMatch(svg, />TP2</);
  assert.doesNotMatch(svg, /#D4AF37|#FBBF24|#F4C44E/);
});

test('signal SVG uses actual active status and omits unavailable details', () => {
  const svg = buildSignalCardSvg({
    symbol: 'XAUUSD',
    side: 'SELL',
    orderType: 'MARKET',
    status: 'ACTIVE',
  });

  assert.match(svg, /LIVE TRADE/);
  assert.match(svg, />SELL</);
  assert.doesNotMatch(svg, /PENDING ORDER|STOP LOSS|>TP1</);
  assert.doesNotMatch(svg, /undefined|null|1H/);
});

test('signal status without an execution state keeps legacy request behavior', () => {
  assert.equal(
    getSignalCardMeta({ symbol: 'EUR/USD', side: 'BUY', orderType: 'LIMIT' })
      .badgeText,
    'PENDING LIMIT ORDER'
  );
  assert.equal(
    getSignalCardMeta({ symbol: 'EUR/USD', side: 'BUY', orderType: 'MARKET' })
      .badgeText,
    'MARKET EXECUTION'
  );
});

test('pending signal renders only an explicitly supplied distance in a secondary section', () => {
  const withDistance = buildSignalCardSvg({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'LIMIT',
    status: 'ACTIVE',
    distanceToEntry: '14.5 pips',
  });
  const withoutDistance = buildSignalCardSvg({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'LIMIT',
    status: 'ACTIVE',
  });
  const activeWithDistance = buildSignalCardSvg({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'MARKET',
    status: 'ACTIVE',
    distanceToEntry: '14.5 pips',
  });

  assert.match(withDistance, /PENDING ORDER/);
  assert.match(withDistance, /DISTANCE TO ENTRY: 14\.5 pips/);
  assert.match(withDistance, /font-size="13"[^>]*>DISTANCE TO ENTRY:/);
  assert.doesNotMatch(withoutDistance, /DISTANCE TO ENTRY/);
  assert.doesNotMatch(activeWithDistance, /DISTANCE TO ENTRY/);
});

test('VIP signal SVG masks levels and pending distance even if supplied', () => {
  const svg = buildSignalCardSvg({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'LIMIT',
    status: 'ACTIVE',
    isVip: true,
    entryPrice: 'PRIVATE_ENTRY',
    stopLoss: 'PRIVATE_SL',
    tp1: 'PRIVATE_TP1',
    distanceToEntry: 'PRIVATE_DISTANCE',
  });

  test('single-target signal SVG labels the only target as TP, not TP1', () => {
    const svg = buildSignalCardSvg({
      symbol: 'XAU/USD',
      side: 'BUY',
      orderType: 'MARKET',
      status: 'ACTIVE',
      entryPrice: '2350.00',
      stopLoss: '2340.00',
      tp1: '2360.00',
      tp2: '',
    });
    assert.match(svg, />TP<\/text>/);
    assert.doesNotMatch(svg, />TP1<\/text>/);
  });

  assert.match(svg, /PENDING ORDER/);
  assert.doesNotMatch(
    svg,
    /PRIVATE_ENTRY|PRIVATE_SL|PRIVATE_TP1|PRIVATE_DISTANCE|DISTANCE TO ENTRY/
  );
});

test('TP1 outcome presents secured pips separately from runner pips', () => {
  const svg = buildOutcomeCardSvg({
    symbol: 'XAU/USD',
    side: 'BUY',
    status: 'TP1_HIT',
    partialPips: 42.5,
    resultPips: 18,
  });

  assert.match(svg, /TP1 SECURED/);
  assert.match(svg, /RESULT PIPS/);
  assert.match(svg, /\+42\.5 PIPS/);
  assert.match(svg, /\+18 PIPS/);
  assert.doesNotMatch(svg, /\+60\.5 PIPS/);
});

test('full target outcome card presents FULL TP HIT', () => {
  const svg = buildOutcomeCardSvg({
    symbol: 'XAU/USD',
    side: 'BUY',
    status: 'CLOSED_WIN',
    outcomeHint: 'FULL_TP_HIT',
    resultPips: 100,
  });
  assert.match(svg, /FULL TP HIT/);
  assert.doesNotMatch(svg, /TP1 SECURED|TP2 HIT/);
});

test('TP1 card displays genuine floating pips separately from secured and result pips', () => {
  const svg = buildOutcomeCardSvg({
    symbol: 'XAU/USD',
    side: 'BUY',
    status: 'TP1_HIT',
    partialPips: 42.5,
    floatingPips: 13.5,
    resultPips: 17,
  });

  assert.match(svg, /SECURED PIPS/);
  assert.match(svg, /FLOATING PIPS/);
  assert.match(svg, /RESULT PIPS/);
  assert.match(svg, /\+42\.5 PIPS/);
  assert.match(svg, /\+13\.5 PIPS/);
  assert.match(svg, /\+17 PIPS/);
  assert.doesNotMatch(svg, /\+56 PIPS/);
});

test('TP1 displays floating pips when no secured or result pips are available', () => {
  const svg = buildOutcomeCardSvg({
    symbol: 'XAU/USD',
    side: 'BUY',
    status: 'TP1_HIT',
    floatingPips: 13.5,
  });

  assert.match(svg, /FLOATING PIPS/);
  assert.match(svg, /\+13\.5 PIPS/);
});

test('TP1 without floating pips retains RESULT PIPS and does not relabel it', () => {
  const svg = buildOutcomeCardSvg({
    symbol: 'XAU/USD',
    side: 'BUY',
    status: 'TP1_HIT',
    partialPips: 42.5,
    resultPips: 17,
  });

  assert.match(svg, /SECURED PIPS/);
  assert.match(svg, /RESULT PIPS/);
  assert.doesNotMatch(svg, /FLOATING PIPS/);
});

test('VIP outcome card does not expose supplied floating pips', () => {
  const svg = buildOutcomeCardSvg({
    symbol: 'XAU/USD',
    side: 'BUY',
    status: 'TP1_HIT',
    partialPips: 42.5,
    floatingPips: 987.6,
    isVip: true,
  });

  assert.match(svg, /SECURED PIPS/);
  assert.doesNotMatch(svg, /FLOATING PIPS|987\.6/);
});

test('signal and outcome URL helpers retain old requests and accept optional values', () => {
  const oldSignalUrl = buildSignalCardUrl({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'LIMIT',
  });
  const pendingSignalUrl = buildSignalCardUrl({
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'LIMIT',
    distanceToEntry: '14.5 pips',
  });
  const oldOutcomeUrl = buildOutcomeCardUrl({
    symbol: 'XAU/USD',
    side: 'BUY',
    status: 'TP1_HIT',
  });
  const outcomeUrl = buildOutcomeCardUrl({
    symbol: 'XAU/USD',
    side: 'BUY',
    status: 'TP1_HIT',
    floatingPips: 13.5,
  });

  assert.equal(oldSignalUrl, '/api/signal-card.png?symbol=XAU%2FUSD&side=BUY&orderType=LIMIT');
  assert.match(pendingSignalUrl, /distanceToEntry=14\.5\+pips/);
  assert.equal(oldOutcomeUrl, '/api/outcome-card.png?symbol=XAU%2FUSD&side=BUY&orderType=OFF&status=TP1_HIT');
  assert.match(outcomeUrl, /floatingPips=13\.5/);
});

test('closed outcomes show partial and remaining results separately', () => {
  const win = buildOutcomeCardSvg({
    symbol: 'XAU/USD',
    side: 'BUY',
    status: 'CLOSED_WIN',
    partialPips: 40,
    resultPips: 12.5,
  });
  const loss = buildOutcomeCardSvg({
    symbol: 'XAU/USD',
    side: 'SELL',
    status: 'CLOSED_LOSS',
    partialPips: 30,
    resultPips: -10,
  });

  assert.match(win, /CLOSED WIN/);
  assert.match(win, /TP1 SECURED/);
  assert.match(win, /REMAINING RESULT/);
  assert.match(win, /\+40 PIPS/);
  assert.match(win, /\+12\.5 PIPS/);
  assert.doesNotMatch(win, /\+52\.5 PIPS/);

  assert.match(loss, /CLOSED LOSS/);
  assert.match(loss, /TP1 SECURED/);
  assert.match(loss, /REMAINING RESULT/);
  assert.match(loss, /\+30 PIPS/);
  assert.match(loss, /-10 PIPS/);
  assert.doesNotMatch(loss, /STOPPED OUT/);
});

test('outcome without pips keeps the status but omits unsupported result values', () => {
  const svg = buildOutcomeCardSvg({
    symbol: 'XAU/USD',
    side: 'BUY',
    status: 'CLOSED_WIN',
  });

  assert.match(svg, /CLOSED WIN/);
  assert.doesNotMatch(svg, /PIPS|REMAINING RESULT|TP1 SECURED/);
  assert.doesNotMatch(svg, /EXIT PRICE|CLOSE REASON|TIME/);
});
