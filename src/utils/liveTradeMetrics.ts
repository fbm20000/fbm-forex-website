export function getDefaultNearTpBuffer(
  symbol: string,
  tp1Pips?: number | null
): number {
  const upper = symbol.toUpperCase();
  if (typeof tp1Pips === 'number' && Number.isFinite(tp1Pips) && tp1Pips > 0) {
    if (upper.includes('BTC') || upper.includes('ETH')) {
      return Math.max(50, Math.min(500, Math.round((tp1Pips * 0.15) / 10) * 10));
    }
    return Math.max(3, Math.min(15, Math.round(tp1Pips * 0.15)));
  }
  if (upper.includes('BTC') || upper.includes('ETH')) return 150;
  if (upper.includes('NAS') || upper.includes('US30') || upper.includes('US500')) return 15;
  if (upper.includes('XAU') || upper.includes('GOLD')) return 8;
  return 5;
}

export type LiveTradeTrigger =
  | 'SL_HIT'
  | 'TP2_HIT'
  | 'TP1_HIT'
  | 'LIMIT_FILLED'
  | 'NEAR_TP2'
  | 'NEAR_TP1'
  | 'PROFIT_TARGET';

export interface LiveTradeMetrics {
  livePrice: number;
  formattedPrice: string;
  floatingPips: number;
  unitSuffix: 'pips' | 'pts';
  isLimitPending: boolean;
  distanceToEntryPips: number;
  distanceToTp1Pips: number | null;
  distanceToTp2Pips: number | null;
  trigger: LiveTradeTrigger | null;
  progressPct: number;
  entryMarkerPct: number;
}

export function getSymbolPipSpec(symbol: string): {
  pipMultiplier: number;
  unitSuffix: 'pips' | 'pts';
  defaultDecimals: number;
} {
  const upper = symbol.toUpperCase();
  if (upper.includes('XAU') || upper.includes('GOLD')) {
    return { pipMultiplier: 10, unitSuffix: 'pips', defaultDecimals: 2 };
  }
  if (
    upper.includes('NAS') ||
    upper.includes('US30') ||
    upper.includes('US500') ||
    upper.includes('SPX') ||
    upper.includes('GER') ||
    upper.includes('NDX')
  ) {
    return { pipMultiplier: 1, unitSuffix: 'pts', defaultDecimals: 1 };
  }
  if (upper.includes('BTC') || upper.includes('ETH')) {
    return { pipMultiplier: 1, unitSuffix: 'pts', defaultDecimals: 2 };
  }
  if (upper.includes('JPY')) {
    return { pipMultiplier: 100, unitSuffix: 'pips', defaultDecimals: 3 };
  }
  return { pipMultiplier: 10000, unitSuffix: 'pips', defaultDecimals: 5 };
}

export function formatPriceLikeReference(
  price: number,
  referenceStr: string | undefined,
  symbol: string
): string {
  const spec = getSymbolPipSpec(symbol);
  let decimals = spec.defaultDecimals;
  if (referenceStr) {
    const clean = referenceStr.replace(/[^0-9.]/g, '');
    const dotIdx = clean.indexOf('.');
    if (dotIdx !== -1) {
      decimals = Math.min(6, Math.max(1, clean.length - dotIdx - 1));
    }
  }
  return price.toFixed(decimals);
}

export function calculateLiveTradeMetrics(
  trade: {
    symbol: string;
    side: 'BUY' | 'SELL';
    orderType?: 'OFF' | 'MARKET' | 'LIMIT';
    status: 'ACTIVE' | 'IN_PROFIT' | 'TP1_HIT' | 'CLOSED_WIN' | 'CLOSED_LOSS';
    entryPrice: string;
    stopLoss: string;
    tp1?: string;
    tp2?: string;
    isVip?: boolean;
    isUnlocked?: boolean;
    autoProfitAlertEnabled?: boolean;
    autoProfitPips?: number;
    autoNearTp1Enabled?: boolean;
    autoNearTp2Enabled?: boolean;
    autoNearTpBufferPips?: number;
  },
  livePrice: number | undefined
): LiveTradeMetrics | null {
  if (
    typeof livePrice !== 'number' ||
    !Number.isFinite(livePrice) ||
    livePrice <= 0
  ) {
    return null;
  }
  if (trade.isVip && !trade.isUnlocked) return null;
  if (trade.status === 'CLOSED_WIN' || trade.status === 'CLOSED_LOSS') {
    return null;
  }

  const entry = parseFloat(trade.entryPrice.replace(/,/g, ''));
  const sl = parseFloat(trade.stopLoss.replace(/,/g, ''));
  const parsePositivePrice = (value?: string) => {
    if (!value?.trim()) return NaN;
    const parsed = Number(value.replace(/,/g, '').trim());
    return Number.isFinite(parsed) && parsed > 0 ? parsed : NaN;
  };
  const tp1 = parsePositivePrice(trade.tp1);
  const tp2 = parsePositivePrice(trade.tp2);
  const hasTwoTargets = Number.isFinite(tp1) && Number.isFinite(tp2);
  const hasSingleTarget = Number.isFinite(tp1) && !Number.isFinite(tp2);

  if (!Number.isFinite(entry) || !Number.isFinite(sl)) return null;

  const spec = getSymbolPipSpec(trade.symbol);
  const isBuy = trade.side === 'BUY';
  const roundPips = (value: number) => Math.round(value * 1e4) / 1e4;
  const rawDiff = isBuy ? livePrice - entry : entry - livePrice;
  const floatingPips = roundPips(rawDiff * spec.pipMultiplier);
  const distanceToEntryPips = roundPips(
    Math.abs(livePrice - entry) * spec.pipMultiplier
  );
  const distanceToTp1Pips = Number.isFinite(tp1)
    ? roundPips((isBuy ? tp1 - livePrice : livePrice - tp1) * spec.pipMultiplier)
    : null;
  const distanceToTp2Pips = Number.isFinite(tp2)
    ? roundPips((isBuy ? tp2 - livePrice : livePrice - tp2) * spec.pipMultiplier)
    : null;

  const isLimitPending =
    trade.orderType === 'LIMIT' &&
    trade.status === 'ACTIVE' &&
    (isBuy ? livePrice > entry : livePrice < entry);
  const tp1TotalPips = Number.isFinite(tp1)
    ? Math.abs(tp1 - entry) * spec.pipMultiplier
    : null;
  const nearBuffer =
    typeof trade.autoNearTpBufferPips === 'number' &&
    Number.isFinite(trade.autoNearTpBufferPips) &&
    trade.autoNearTpBufferPips > 0
      ? trade.autoNearTpBufferPips
      : getDefaultNearTpBuffer(trade.symbol, tp1TotalPips);

  let trigger: LiveTradeTrigger | null = null;
  const slHit = isBuy ? livePrice <= sl : livePrice >= sl;
  const tp2Hit =
    Number.isFinite(tp2) && (isBuy ? livePrice >= tp2 : livePrice <= tp2);
  const tp1Hit =
    Number.isFinite(tp1) && (isBuy ? livePrice >= tp1 : livePrice <= tp1);
  const singleTargetHit = hasSingleTarget && tp1Hit;

  if (trade.orderType === 'LIMIT' && trade.status === 'ACTIVE') {
    if (isBuy ? livePrice <= entry : livePrice >= entry) {
      trigger = slHit ? 'SL_HIT' : 'LIMIT_FILLED';
    }
  } else if (slHit) {
    trigger = 'SL_HIT';
  } else if (tp2Hit) {
    trigger = 'TP2_HIT';
  } else if (singleTargetHit) {
    trigger = 'TP2_HIT';
  } else if (hasTwoTargets && tp1Hit && trade.status !== 'TP1_HIT') {
    trigger = 'TP1_HIT';
  } else if (!isLimitPending && floatingPips > 0) {
    const canCheckNearTp2 =
      Boolean(trade.autoNearTp2Enabled) &&
      distanceToTp2Pips !== null &&
      distanceToTp2Pips > 0 &&
      distanceToTp2Pips <= nearBuffer &&
      (!Number.isFinite(tp1) || trade.status === 'TP1_HIT' || tp1Hit);
    const canCheckNearTp1 =
      Boolean(trade.autoNearTp1Enabled) &&
      distanceToTp1Pips !== null &&
      distanceToTp1Pips > 0 &&
      distanceToTp1Pips <= nearBuffer &&
      hasTwoTargets &&
      trade.status !== 'TP1_HIT';
    const canCheckProfitTarget =
      Boolean(trade.autoProfitAlertEnabled) &&
      typeof trade.autoProfitPips === 'number' &&
      Number.isFinite(trade.autoProfitPips) &&
      trade.autoProfitPips > 0 &&
      trade.status === 'ACTIVE' &&
      floatingPips >= trade.autoProfitPips;
    if (canCheckNearTp2) {
      trigger = 'NEAR_TP2';
    } else if (canCheckNearTp1) {
      trigger = 'NEAR_TP1';
    } else if (canCheckProfitTarget) {
      trigger = 'PROFIT_TARGET';
    }
  }

  const target = Number.isFinite(tp2) ? tp2 : Number.isFinite(tp1) ? tp1 : NaN;
  let progressPct = 50;
  let entryMarkerPct = 30;
  if (Number.isFinite(target)) {
    const totalSpan = Math.abs(target - sl);
    if (totalSpan > 0) {
      const movedFromSl = isBuy ? livePrice - sl : sl - livePrice;
      const entryFromSl = isBuy ? entry - sl : sl - entry;
      progressPct = Math.max(0, Math.min(100, (movedFromSl / totalSpan) * 100));
      entryMarkerPct = Math.max(
        5,
        Math.min(95, (entryFromSl / totalSpan) * 100)
      );
    }
  }

  return {
    livePrice,
    formattedPrice: formatPriceLikeReference(
      livePrice,
      trade.entryPrice,
      trade.symbol
    ),
    floatingPips,
    unitSuffix: spec.unitSuffix,
    isLimitPending,
    distanceToEntryPips,
    distanceToTp1Pips,
    distanceToTp2Pips,
    trigger,
    progressPct,
    entryMarkerPct,
  };
}
