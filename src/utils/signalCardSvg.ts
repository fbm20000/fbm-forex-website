import type { OrderSide, OrderType } from '../types/trading.js';

export interface SignalCardMeta {
  cleanSymbol: string;
  displayPair: string;
  assetTitle: string;
  side: OrderSide;
  orderType: OrderType;
  headline: string;
  badgeText: string;
  subtitleText: string;
}

const SYMBOL_TITLE_MAP: Record<string, string> = {
  XAUUSD: 'GOLD',
  XAGUSD: 'SILVER',
  EURUSD: 'EURO DOLLAR',
  GBPUSD: 'BRITISH POUND',
  USDJPY: 'DOLLAR YEN',
  GBPJPY: 'POUND YEN',
  EURJPY: 'EURO YEN',
  AUDUSD: 'AUSSIE DOLLAR',
  NZDUSD: 'KIWI DOLLAR',
  USDCAD: 'DOLLAR CAD',
  USDCHF: 'SWISS FRANC',
  EURGBP: 'EURO POUND',
  EURCHF: 'EURO FRANC',
  EURAUD: 'EURO AUSSIE',
  EURCAD: 'EURO CAD',
  EURNZD: 'EURO KIWI',
  GBPAUD: 'POUND AUSSIE',
  GBPCAD: 'POUND CAD',
  GBPCHF: 'POUND FRANC',
  AUDJPY: 'AUSSIE YEN',
  CADJPY: 'CAD YEN',
  CHFJPY: 'SWISS YEN',
  NZDJPY: 'KIWI YEN',
  AUDCAD: 'AUSSIE CAD',
  AUDNZD: 'AUSSIE KIWI',
  BTCUSD: 'BITCOIN',
  ETHUSD: 'ETHEREUM',
  SOLUSD: 'SOLANA',
  XRPUSD: 'RIPPLE',
  NAS100: 'NASDAQ 100',
  US100: 'NASDAQ 100',
  US30: 'DOW JONES',
  SPX500: 'S&P 500',
  US500: 'S&P 500',
  GER40: 'DAX 40',
  UK100: 'FTSE 100',
  USOIL: 'WTI CRUDE OIL',
  UKOIL: 'BRENT CRUDE',
  DXY: 'US DOLLAR INDEX',
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function normalizeSignalSymbol(rawSymbol?: string | null): string {
  const cleaned = String(rawSymbol || 'XAU/USD')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9/_-]/g, '')
    .slice(0, 20);
  return cleaned || 'XAU/USD';
}

export function getSignalCardMeta(input: {
  symbol?: string | null;
  side?: string | null;
  orderType?: string | null;
}): SignalCardMeta {
  const displayPair = normalizeSignalSymbol(input.symbol);
  const compactSymbol = displayPair.replace(/[^A-Z0-9]/g, '') || 'XAUUSD';
  const side: OrderSide = input.side === 'SELL' ? 'SELL' : 'BUY';
  const orderType: OrderType =
    input.orderType === 'LIMIT' || input.orderType === 'MARKET' || input.orderType === 'OFF'
      ? input.orderType
      : 'OFF';

  const assetTitle =
    SYMBOL_TITLE_MAP[compactSymbol] ||
    (compactSymbol.length === 6 ? 'FOREX PAIR' : 'TRADING SETUP');

  const headline =
    orderType === 'LIMIT'
      ? `${side} LIMIT`
      : orderType === 'MARKET'
      ? `${side} MARKET`
      : side;

  const badgeText =
    orderType === 'LIMIT'
      ? 'PENDING LIMIT ORDER'
      : orderType === 'MARKET'
      ? 'MARKET EXECUTION'
      : 'LIVE SIGNAL';

  const subtitleText = `${assetTitle}  •  ${compactSymbol}`;

  return {
    cleanSymbol: compactSymbol,
    displayPair,
    assetTitle,
    side,
    orderType,
    headline,
    badgeText,
    subtitleText,
  };
}

export function buildSignalCardUrl(input: {
  symbol?: string | null;
  side: OrderSide;
  orderType?: OrderType | null;
}): string {
  const displayPair = normalizeSignalSymbol(input.symbol);
  const side: OrderSide = input.side === 'SELL' ? 'SELL' : 'BUY';
  const orderType: OrderType =
    input.orderType === 'LIMIT' || input.orderType === 'MARKET' || input.orderType === 'OFF'
      ? input.orderType
      : 'OFF';
  const params = new URLSearchParams({
    symbol: displayPair,
    side,
    orderType,
  });
  return `/api/signal-card.png?${params.toString()}`;
}

export function buildSignalCardSvg(input: {
  symbol?: string | null;
  side?: string | null;
  orderType?: string | null;
}): string {
  const meta = getSignalCardMeta(input);
  const isBuy = meta.side === 'BUY';
  const isLimit = meta.orderType === 'LIMIT';

  const cardGradTop = isBuy ? '#135330' : '#731623';
  const cardGradBottom = isBuy ? '#0C3720' : '#4E0E17';
  const cardBorder = isBuy ? '#34D399' : '#F87171';
  const lineAccent = isBuy ? '#6EE7B7' : '#FCA5A5';

  const badgeBg = isLimit
    ? '#2A210B'
    : isBuy
    ? '#0A2C1A'
    : '#420B13';
  const badgeBorder = isLimit
    ? '#FBBF24'
    : isBuy
    ? '#34D399'
    : '#F87171';
  const badgeColor = isLimit
    ? '#FDE68A'
    : isBuy
    ? '#A7F3D0'
    : '#FECACA';

  const symbolGold =
    meta.cleanSymbol === 'BTCUSD' || meta.cleanSymbol === 'ETHUSD'
      ? '#FCD34D'
      : meta.cleanSymbol === 'EURUSD'
      ? '#93C5FD'
      : '#F4C44E';

  const headlineFontSize =
    meta.headline.length >= 10 ? 84 : meta.headline.length >= 8 ? 92 : 116;

  const badgeWidth = Math.max(210, meta.badgeText.length * 12 + 44);
  const badgeX = (960 - badgeWidth) / 2;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0C1118" />
      <stop offset="100%" stop-color="#080B10" />
    </linearGradient>
    <linearGradient id="cardGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${cardGradTop}" />
      <stop offset="100%" stop-color="${cardGradBottom}" />
    </linearGradient>
  </defs>

  <rect width="960" height="540" fill="url(#bgGrad)" />
  <line x1="24" y1="0" x2="24" y2="540" stroke="#D4AF37" stroke-opacity="0.55" stroke-width="2" />
  <line x1="936" y1="0" x2="936" y2="540" stroke="#D4AF37" stroke-opacity="0.55" stroke-width="2" />

  <rect x="112" y="72" width="736" height="396" rx="28" fill="url(#cardGrad)" stroke="${cardBorder}" stroke-width="2.5" />

  <text x="152" y="122" fill="#FFFFFF" fill-opacity="0.72" font-family="Liberation Sans" font-size="16" font-weight="700" letter-spacing="3">FBM FOREX</text>
  <text x="808" y="122" text-anchor="end" fill="${symbolGold}" font-family="JetBrains Mono" font-size="18" font-weight="700" letter-spacing="2">${escapeXml(meta.displayPair)}</text>

  <rect x="${badgeX}" y="148" width="${badgeWidth}" height="34" rx="17" fill="${badgeBg}" stroke="${badgeBorder}" stroke-width="1.5" />
  <text x="480" y="170" text-anchor="middle" fill="${badgeColor}" font-family="JetBrains Mono" font-size="15" font-weight="700" letter-spacing="2.2">${escapeXml(meta.badgeText)}</text>

  <text x="480" y="290" text-anchor="middle" fill="#FFFFFF" font-family="Liberation Sans" font-size="${headlineFontSize}" font-weight="700" letter-spacing="3">${escapeXml(meta.headline)}</text>

  <line x1="290" y1="322" x2="670" y2="322" stroke="${lineAccent}" stroke-opacity="0.7" stroke-width="2" />

  <text x="480" y="384" text-anchor="middle" fill="${symbolGold}" font-family="JetBrains Mono" font-size="28" font-weight="700" letter-spacing="4">${escapeXml(meta.subtitleText)}</text>
</svg>`;
}

export function buildOutcomeCardUrl(input: {
  symbol?: string | null;
  side: OrderSide;
  orderType?: OrderType | null;
  status: string;
  resultPips?: number;
  partialPips?: number;
  timeframe?: string | null;
}): string {
  const params = new URLSearchParams({
    symbol: normalizeSignalSymbol(input.symbol),
    side: input.side === 'SELL' ? 'SELL' : 'BUY',
    orderType:
      input.orderType === 'LIMIT' || input.orderType === 'MARKET'
        ? input.orderType
        : 'OFF',
    status: input.status || 'CLOSED_WIN',
  });
  if (typeof input.resultPips === 'number' && Number.isFinite(input.resultPips)) {
    params.set('resultPips', String(input.resultPips));
  }
  if (typeof input.partialPips === 'number' && Number.isFinite(input.partialPips)) {
    params.set('partialPips', String(input.partialPips));
  }
  if (input.timeframe) {
    params.set('timeframe', input.timeframe);
  }
  return `/api/outcome-card.png?${params.toString()}`;
}

export function buildOutcomeCardSvg(input: {
  symbol?: string | null;
  side?: string | null;
  orderType?: string | null;
  status?: string | null;
  resultPips?: number;
  partialPips?: number;
  timeframe?: string | null;
}): string {
  const meta = getSignalCardMeta(input);
  const status = String(input.status || 'CLOSED_WIN').toUpperCase();
  const timeframe = String(input.timeframe || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);

  const hasResult =
    typeof input.resultPips === 'number' && Number.isFinite(input.resultPips);
  const hasPartial =
    typeof input.partialPips === 'number' && Number.isFinite(input.partialPips);
  const totalPips =
    (hasPartial ? input.partialPips! : 0) + (hasResult ? input.resultPips! : 0);
  const hasAnyPips = hasResult || hasPartial;

  const isLoss = status === 'CLOSED_LOSS' || (hasAnyPips && totalPips < 0);
  const isTp1 = status === 'TP1_HIT';

  const cardGradTop = isLoss ? '#731623' : isTp1 ? '#124933' : '#135330';
  const cardGradBottom = isLoss ? '#4E0E17' : isTp1 ? '#0B2D20' : '#0C3720';
  const cardBorder = isLoss ? '#F87171' : isTp1 ? '#FBBF24' : '#34D399';
  const lineAccent = isLoss ? '#FCA5A5' : isTp1 ? '#FDE68A' : '#6EE7B7';

  const badgeText =
    status === 'TP1_HIT'
      ? 'TP1 HIT · PARTIAL SECURED'
      : status === 'IN_PROFIT'
      ? 'TRADE RUNNING IN PROFIT'
      : status === 'CLOSED_LOSS'
      ? 'STOPPED OUT · CLOSED LOSS'
      : 'TARGET HIT · CLOSED WIN';

  const badgeBg = isLoss ? '#420B13' : isTp1 ? '#2A210B' : '#0A2C1A';
  const badgeBorder = isLoss ? '#F87171' : isTp1 ? '#FBBF24' : '#34D399';
  const badgeColor = isLoss ? '#FECACA' : isTp1 ? '#FDE68A' : '#A7F3D0';

  let headline = 'CLOSED WIN';
  if (hasAnyPips) {
    if (totalPips === 0) {
      headline = 'BREAKEVEN';
    } else {
      const formatted = Number.isInteger(totalPips)
        ? totalPips.toFixed(0)
        : totalPips.toFixed(1);
      headline = `${totalPips > 0 ? '+' : ''}${formatted} PIPS`;
    }
  } else if (status === 'TP1_HIT') {
    headline = 'TP1 HIT';
  } else if (status === 'IN_PROFIT') {
    headline = 'IN PROFIT';
  } else if (status === 'CLOSED_LOSS') {
    headline = 'CLOSED LOSS';
  }

  const headlineColor = isLoss ? '#FECACA' : '#FFFFFF';
  const headlineFontSize =
    headline.length >= 11 ? 78 : headline.length >= 8 ? 92 : 108;

  const topRightLabel = timeframe
    ? `${meta.displayPair} · ${timeframe}`
    : meta.displayPair;
  const bottomSubtitle = `${meta.assetTitle}  •  ${meta.cleanSymbol}  •  ${meta.headline}`;
  const badgeWidth = Math.max(250, badgeText.length * 11.5 + 48);
  const badgeX = (960 - badgeWidth) / 2;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0C1118" />
      <stop offset="100%" stop-color="#080B10" />
    </linearGradient>
    <linearGradient id="cardGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${cardGradTop}" />
      <stop offset="100%" stop-color="${cardGradBottom}" />
    </linearGradient>
  </defs>

  <rect width="960" height="540" fill="url(#bgGrad)" />
  <line x1="24" y1="0" x2="24" y2="540" stroke="#D4AF37" stroke-opacity="0.55" stroke-width="2" />
  <line x1="936" y1="0" x2="936" y2="540" stroke="#D4AF37" stroke-opacity="0.55" stroke-width="2" />

  <rect x="112" y="72" width="736" height="396" rx="28" fill="url(#cardGrad)" stroke="${cardBorder}" stroke-width="2.5" />

  <text x="152" y="122" fill="#FFFFFF" fill-opacity="0.72" font-family="Liberation Sans" font-size="16" font-weight="700" letter-spacing="3">FBM FOREX</text>
  <text x="808" y="122" text-anchor="end" fill="#F4C44E" font-family="JetBrains Mono" font-size="17" font-weight="700" letter-spacing="1.8">${escapeXml(topRightLabel)}</text>

  <rect x="${badgeX}" y="148" width="${badgeWidth}" height="34" rx="17" fill="${badgeBg}" stroke="${badgeBorder}" stroke-width="1.5" />
  <text x="480" y="170" text-anchor="middle" fill="${badgeColor}" font-family="JetBrains Mono" font-size="14" font-weight="700" letter-spacing="2">${escapeXml(badgeText)}</text>

  <text x="480" y="290" text-anchor="middle" fill="${headlineColor}" font-family="Liberation Sans" font-size="${headlineFontSize}" font-weight="700" letter-spacing="2.5">${escapeXml(headline)}</text>

  <line x1="270" y1="322" x2="690" y2="322" stroke="${lineAccent}" stroke-opacity="0.7" stroke-width="2" />

  <text x="480" y="384" text-anchor="middle" fill="#F4C44E" font-family="JetBrains Mono" font-size="22" font-weight="700" letter-spacing="3">${escapeXml(bottomSubtitle)}</text>
</svg>`;
}
