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
  timeframe: string;
  setupType: string;
  levels: Array<{ label: string; value: string }>;
  distanceToEntry: string;
}

export interface SignalCardInput {
  symbol?: string | null;
  side?: string | null;
  orderType?: string | null;
  status?: string | null;
  timeframe?: string | null;
  setupType?: string | null;
  entryPrice?: string | null;
  stopLoss?: string | null;
  tp1?: string | null;
  tp2?: string | null;
  distanceToEntry?: string | null;
  isVip?: boolean;
}

export interface OutcomeCardInput {
  symbol?: string | null;
  side?: string | null;
  orderType?: string | null;
  status?: string | null;
  resultPips?: number;
  partialPips?: number;
  floatingPips?: number;
  timeframe?: string | null;
  isVip?: boolean;
  outcomeHint?: 'FULL_TP_HIT' | 'TP2_HIT' | 'BREAKEVEN' | 'MANUAL_CLOSE';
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

export function getSignalCardMeta(input: SignalCardInput): SignalCardMeta {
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

  const status = String(input.status || '').trim().toUpperCase();
  const isKnownStatus = [
    'ACTIVE',
    'IN_PROFIT',
    'TP1_HIT',
    'CLOSED_WIN',
    'CLOSED_LOSS',
  ].includes(status);
  const badgeText = isKnownStatus
    ? status === 'ACTIVE' && orderType === 'LIMIT'
      ? 'PENDING ORDER'
      : status === 'ACTIVE' || status === 'IN_PROFIT'
      ? 'LIVE TRADE'
      : status === 'TP1_HIT'
      ? 'TP1 HIT'
      : 'CLOSED TRADE'
    : orderType === 'LIMIT'
    ? 'PENDING LIMIT ORDER'
    : orderType === 'MARKET'
    ? 'MARKET EXECUTION'
    : 'LIVE SIGNAL';

  const timeframe = String(input.timeframe || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  const setupType = String(input.setupType || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 32);
  const subtitleText = [assetTitle, compactSymbol, timeframe, setupType]
    .filter(Boolean)
    .join('  •  ');
  const hasValidTp2 =
    typeof input.tp2 === 'string' &&
    input.tp2.trim() &&
    Number.isFinite(Number(input.tp2.replace(/,/g, '').trim())) &&
    Number(input.tp2.replace(/,/g, '').trim()) > 0;
  const levelInputs: Array<[string, string | null | undefined]> = [
    ['ENTRY', input.entryPrice],
    ['STOP LOSS', input.stopLoss],
    [hasValidTp2 ? 'TP1' : 'TP', input.tp1],
    ['TP2', input.tp2],
  ];
  const levels = input.isVip
    ? []
    : levelInputs.flatMap(([label, rawValue]) => {
        const value = String(rawValue || '').trim().slice(0, 24);
        return value ? [{ label, value }] : [];
      });
  const distanceToEntry =
    !input.isVip &&
    (badgeText === 'PENDING ORDER' || badgeText === 'PENDING LIMIT ORDER')
      ? String(input.distanceToEntry || '').trim().replace(/\s+/g, ' ').slice(0, 32)
      : '';

  return {
    cleanSymbol: compactSymbol,
    displayPair,
    assetTitle,
    side,
    orderType,
    headline,
    badgeText,
    subtitleText,
    timeframe,
    setupType,
    levels,
    distanceToEntry,
  };
}

export function buildSignalCardUrl(input: {
  symbol?: string | null;
  side: OrderSide;
  orderType?: OrderType | null;
  distanceToEntry?: string | null;
  isVip?: boolean;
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
  if (input.distanceToEntry?.trim()) {
    params.set('distanceToEntry', input.distanceToEntry.trim());
  }
  if (input.isVip) {
    params.set('isVip', 'true');
  }
  return `/api/signal-card.png?${params.toString()}`;
}

export function buildSignalCardSvg(input: SignalCardInput): string {
  const meta = getSignalCardMeta(input);
  const isBuy = meta.side === 'BUY';
  const directionColor = isBuy ? '#58C69B' : '#E47D83';
  const badgeWidth = Math.min(440, Math.max(210, meta.badgeText.length * 12 + 44));
  const badgeX = (960 - badgeWidth) / 2;
  const levelsMarkup = meta.levels.length
    ? `<rect x="76" y="326" width="808" height="104" rx="12" fill="#15191F" stroke="#302D26" stroke-width="1.5" />
  ${meta.levels
    .map((level, index) => {
      const columnWidth = 808 / meta.levels.length;
      const centerX = 76 + columnWidth * (index + 0.5);
      const dividerX = 76 + columnWidth * index;
      return `${index > 0 ? `<line x1="${dividerX}" y1="344" x2="${dividerX}" y2="412" stroke="#292A28" stroke-width="1" />` : ''}
  <text x="${centerX}" y="367" text-anchor="middle" fill="#969CA5" font-family="Liberation Sans" font-size="14" font-weight="700" letter-spacing="1.2">${escapeXml(level.label)}</text>
  <text x="${centerX}" y="402" text-anchor="middle" fill="${level.label === 'STOP LOSS' ? '#E47D83' : level.label.startsWith('TP') ? '#58C69B' : '#F4F1EA'}" font-family="JetBrains Mono" font-size="19" font-weight="700">${escapeXml(level.value)}</text>`;
    })
    .join('\n')}`
    : '';
  const hasDistanceToEntry = Boolean(meta.distanceToEntry);
  const distanceY = meta.levels.length ? 451 : 370;
  const footerY = meta.levels.length
    ? hasDistanceToEntry
      ? 492
      : 466
    : hasDistanceToEntry
    ? 466
    : 390;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
  <rect width="960" height="540" fill="#080A0D" />
  <rect x="30" y="30" width="900" height="480" rx="20" fill="#101318" stroke="#302D26" stroke-width="2" />
  <text x="76" y="82" fill="#F4F1EA" font-family="Liberation Sans" font-size="20" font-weight="700" letter-spacing="2">FBM FOREX</text>
  <text x="884" y="82" text-anchor="end" fill="#B8AA8D" font-family="JetBrains Mono" font-size="16" font-weight="700" letter-spacing="1">${escapeXml(`${meta.assetTitle} · ${meta.cleanSymbol}`)}</text>
  <line x1="76" y1="108" x2="884" y2="108" stroke="#292A28" stroke-width="1" />

  <rect x="${badgeX}" y="132" width="${badgeWidth}" height="38" rx="19" fill="#191A19" stroke="#665D4D" stroke-width="1.5" />
  <text x="480" y="157" text-anchor="middle" fill="#B8AA8D" font-family="JetBrains Mono" font-size="15" font-weight="700" letter-spacing="1.8">${escapeXml(meta.badgeText)}</text>
  <text x="480" y="246" text-anchor="middle" fill="${directionColor}" font-family="Liberation Sans" font-size="78" font-weight="700" letter-spacing="3">${escapeXml(meta.side)}</text>
  <text x="480" y="281" text-anchor="middle" fill="#F4F1EA" font-family="JetBrains Mono" font-size="17" font-weight="600" letter-spacing="2">${escapeXml(meta.orderType === 'OFF' ? 'TRADE SETUP' : meta.orderType)}</text>
  <text x="480" y="309" text-anchor="middle" fill="#969CA5" font-family="Liberation Sans" font-size="15" font-weight="500">${escapeXml([meta.timeframe, meta.setupType].filter(Boolean).join('  •  ') || 'FBM FOREX SIGNAL')}</text>
  ${levelsMarkup}
  ${hasDistanceToEntry ? `<text x="480" y="${distanceY}" text-anchor="middle" fill="#9B907B" font-family="JetBrains Mono" font-size="13" font-weight="500">DISTANCE TO ENTRY: ${escapeXml(meta.distanceToEntry)}</text>` : ''}
  <line x1="76" y1="${footerY - 18}" x2="884" y2="${footerY - 18}" stroke="#292A28" stroke-width="1" />
  <text x="76" y="${footerY}" fill="#8B9098" font-family="Liberation Sans" font-size="13" letter-spacing="1">TRADE WITH DISCIPLINE</text>
  <text x="884" y="${footerY}" text-anchor="end" fill="#8B9098" font-family="JetBrains Mono" font-size="13">FBMFOREX.APP</text>
</svg>`;
}

export function buildOutcomeCardUrl(input: {
  symbol?: string | null;
  side: OrderSide;
  orderType?: OrderType | null;
  status: string;
  resultPips?: number;
  partialPips?: number;
  floatingPips?: number;
  timeframe?: string | null;
  isVip?: boolean;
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
  if (typeof input.floatingPips === 'number' && Number.isFinite(input.floatingPips)) {
    params.set('floatingPips', String(input.floatingPips));
  }
  if (input.isVip) {
    params.set('isVip', 'true');
  }
  if (input.timeframe) {
    params.set('timeframe', input.timeframe);
  }
  return `/api/outcome-card.png?${params.toString()}`;
}

export function buildOutcomeCardSvg(input: OutcomeCardInput): string {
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
  const hasFloating =
    status === 'TP1_HIT' &&
    !input.isVip &&
    typeof input.floatingPips === 'number' &&
    Number.isFinite(input.floatingPips);
  const hasAnyPips = hasResult || hasPartial || hasFloating;
  const isLoss = status === 'CLOSED_LOSS';
  const isTp1 = status === 'TP1_HIT';
  const outcomeTitle =
    status === 'CLOSED_WIN' && input.outcomeHint === 'FULL_TP_HIT'
      ? 'FULL TP HIT'
      : status === 'CLOSED_WIN' && input.outcomeHint === 'TP2_HIT'
      ? 'TP2 HIT'
      : status === 'TP1_HIT'
      ? 'TP1 SECURED'
      : status === 'IN_PROFIT'
      ? 'RUNNING IN PROFIT'
      : status === 'CLOSED_LOSS'
      ? 'CLOSED LOSS'
      : status === 'CLOSED_WIN'
      ? 'CLOSED WIN'
      : 'TRADE UPDATE';
  const accentColor = isLoss ? '#E47D83' : isTp1 ? '#B8AA8D' : '#58C69B';
  const badgeText =
    status === 'TP1_HIT'
      ? 'PARTIAL TARGET'
      : status === 'IN_PROFIT'
      ? 'OPEN TRADE UPDATE'
      : status === 'CLOSED_WIN' || status === 'CLOSED_LOSS'
      ? 'FINAL OUTCOME'
      : 'TRADE UPDATE';
  const formatPips = (value: number) => {
    const rounded = Number.isInteger(value) ? value.toFixed(0) : value.toFixed(1);
    return `${value > 0 ? '+' : ''}${rounded} PIPS`;
  };
  const pipsRows: Array<{ label: string; value: string; color: string }> = [];
  if (hasPartial) {
    pipsRows.push({
      label: status === 'TP1_HIT'
        ? 'SECURED PIPS'
        : status === 'CLOSED_WIN' || status === 'CLOSED_LOSS'
        ? 'TP1 SECURED'
        : 'PARTIAL SECURED',
      value: formatPips(input.partialPips!),
      color: input.partialPips! < 0 ? '#E47D83' : '#58C69B',
    });
  }
  if (hasFloating) {
    pipsRows.push({
      label: 'FLOATING PIPS',
      value: formatPips(input.floatingPips!),
      color:
        input.floatingPips! < 0
          ? '#E47D83'
          : input.floatingPips! > 0
          ? '#58C69B'
          : '#F4F1EA',
    });
  }
  if (hasResult) {
    pipsRows.push({
      label:
        status === 'IN_PROFIT'
          ? 'FLOATING PIPS'
          : status === 'TP1_HIT'
          ? 'RESULT PIPS'
          : hasPartial
          ? 'REMAINING RESULT'
          : 'FINAL RESULT',
      value: formatPips(input.resultPips!),
      color: input.resultPips! < 0 ? '#E47D83' : '#F4F1EA',
    });
  }
  const resultMarkup = hasAnyPips
    ? `<rect x="100" y="320" width="760" height="112" rx="12" fill="#15191F" stroke="#302D26" stroke-width="1.5" />
  ${pipsRows
    .map((row, index) => {
      const columnWidth = 760 / pipsRows.length;
      const centerX = 100 + columnWidth * (index + 0.5);
      const dividerX = 100 + columnWidth * index;
      return `${index > 0 ? `<line x1="${dividerX}" y1="338" x2="${dividerX}" y2="414" stroke="#292A28" stroke-width="1" />` : ''}
  <text x="${centerX}" y="365" text-anchor="middle" fill="#969CA5" font-family="Liberation Sans" font-size="14" font-weight="700" letter-spacing="1.2">${escapeXml(row.label)}</text>
  <text x="${centerX}" y="402" text-anchor="middle" fill="${row.color}" font-family="JetBrains Mono" font-size="25" font-weight="700">${escapeXml(row.value)}</text>`;
    })
    .join('\n')}`
    : '';
  const subtitle = [meta.headline, timeframe].filter(Boolean).join('  •  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
  <rect width="960" height="540" fill="#080A0D" />
  <rect x="30" y="30" width="900" height="480" rx="20" fill="#101318" stroke="#302D26" stroke-width="2" />
  <text x="76" y="82" fill="#F4F1EA" font-family="Liberation Sans" font-size="20" font-weight="700" letter-spacing="2">FBM FOREX</text>
  <text x="884" y="82" text-anchor="end" fill="#B8AA8D" font-family="JetBrains Mono" font-size="16" font-weight="700" letter-spacing="1">${escapeXml(`${meta.assetTitle} · ${meta.cleanSymbol}`)}${timeframe ? ` · ${escapeXml(timeframe)}` : ''}</text>
  <line x1="76" y1="108" x2="884" y2="108" stroke="#292A28" stroke-width="1" />
  <rect x="300" y="132" width="360" height="38" rx="19" fill="#191A19" stroke="#665D4D" stroke-width="1.5" />
  <text x="480" y="157" text-anchor="middle" fill="${accentColor}" font-family="JetBrains Mono" font-size="15" font-weight="700" letter-spacing="1.5">${escapeXml(badgeText)}</text>
  <text x="480" y="250" text-anchor="middle" fill="#F4F1EA" font-family="Liberation Sans" font-size="56" font-weight="700" letter-spacing="2">${escapeXml(outcomeTitle)}</text>
  <text x="480" y="284" text-anchor="middle" fill="#969CA5" font-family="JetBrains Mono" font-size="15" letter-spacing="1">${escapeXml(subtitle || meta.displayPair)}</text>
  ${resultMarkup}
  <line x1="76" y1="466" x2="884" y2="466" stroke="#292A28" stroke-width="1" />
  <text x="76" y="490" fill="#8B9098" font-family="Liberation Sans" font-size="13" letter-spacing="1">TRADE WITH DISCIPLINE</text>
  <text x="884" y="490" text-anchor="end" fill="#8B9098" font-family="JetBrains Mono" font-size="13">${escapeXml(meta.side)} ${meta.orderType !== 'OFF' ? `• ${escapeXml(meta.orderType)}` : ''}</text>
</svg>`;
}
