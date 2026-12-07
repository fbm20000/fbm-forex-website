import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from '../firebase';
import type { OrderSide, OrderType } from '../types/trading';
import { buildSignalCardUrl } from './signalCardSvg';

export interface PositionSizeResult {
  stopDistanceLabel: string;
  riskAmount: number;
  recommendedLots: number;
  unitLabel: string;
  projectedTp1Profit: number | null;
  rrRatio: number | null;
  stopPips: number;
  pipUnitLabel: string;
}

export function calculatePositionSizing(
  symbol: string,
  entryStr: string,
  stopStr: string,
  tp1Str: string,
  accountBalance: number,
  riskPercent: number
): PositionSizeResult | null {
  const entry = parseFloat(entryStr);
  const sl = parseFloat(stopStr);
  const tp1 = parseFloat(tp1Str);

  if (
    !Number.isFinite(entry) ||
    !Number.isFinite(sl) ||
    !Number.isFinite(accountBalance) ||
    !Number.isFinite(riskPercent) ||
    accountBalance <= 0 ||
    riskPercent <= 0
  ) {
    return null;
  }

  const priceDiff = Math.abs(entry - sl);
  if (priceDiff <= 0) return null;

  const upper = symbol.toUpperCase();
  const riskAmount = accountBalance * (riskPercent / 100);

  let stopPips = 0;
  let pipUnitLabel = 'pips';
  let dollarRiskPerUnit = 1;
  let unitLabel = 'lots';

  if (upper.includes('XAU') || upper.includes('GOLD')) {
    // 1 standard lot = 100 oz -> $1 move = $100 per lot; 1 pip = 0.10 ($10/pip)
    stopPips = priceDiff * 10;
    dollarRiskPerUnit = priceDiff * 100;
  } else if (
    upper.includes('NAS') ||
    upper.includes('US30') ||
    upper.includes('US500') ||
    upper.includes('SPX') ||
    upper.includes('GER') ||
    upper.includes('NDX')
  ) {
    // Standard CFD index contract: $1 per index point per 1.0 contract
    stopPips = priceDiff;
    pipUnitLabel = 'pts';
    dollarRiskPerUnit = priceDiff;
    unitLabel = 'contracts';
  } else if (upper.includes('BTC') || upper.includes('ETH')) {
    stopPips = priceDiff;
    pipUnitLabel = 'pts';
    dollarRiskPerUnit = priceDiff;
    unitLabel = 'coins';
  } else if (upper.includes('JPY')) {
    // 1 pip = 0.01; 1 standard lot = 100,000 base -> 1 pip = 1000 JPY ≈ 1000 / entry USD
    stopPips = priceDiff * 100;
    const pipValueUsd = entry > 0 ? 1000 / entry : 6.6;
    dollarRiskPerUnit = stopPips * pipValueUsd;
  } else if (upper.startsWith('USD/')) {
    // Base is USD (USD/CHF, USD/CAD): 1 pip = 0.0001; pip value ≈ $10 / entry
    stopPips = priceDiff * 10000;
    const pipValueUsd = entry > 0 ? 10 / entry : 10;
    dollarRiskPerUnit = stopPips * pipValueUsd;
  } else {
    // Standard FX quote USD or cross approximation: 1 pip = 0.0001, $10/pip per standard lot
    stopPips = priceDiff * 10000;
    dollarRiskPerUnit = stopPips * 10;
  }

  if (dollarRiskPerUnit <= 0) return null;

  const recommendedLots = riskAmount / dollarRiskPerUnit;
  const tp1Diff = Number.isFinite(tp1) ? Math.abs(tp1 - entry) : NaN;
  const rrRatio = Number.isFinite(tp1Diff) && tp1Diff > 0 ? tp1Diff / priceDiff : null;
  const projectedTp1Profit = rrRatio !== null ? riskAmount * rrRatio : null;

  return {
    stopDistanceLabel: `${stopPips.toFixed(1)} ${pipUnitLabel}`,
    riskAmount,
    recommendedLots,
    unitLabel,
    projectedTp1Profit,
    rrRatio,
    stopPips,
    pipUnitLabel,
  };
}

export function computeRiskRewardTargets(
  symbol: string,
  side: OrderSide,
  entryStr: string,
  stopStr: string,
  rr1 = 2,
  rr2 = 3
): { tp1: string; tp2: string; stopDistanceLabel: string } | null {
  const entry = Number(entryStr.replace(/,/g, '').trim());
  const sl = Number(stopStr.replace(/,/g, '').trim());
  if (!Number.isFinite(entry) || !Number.isFinite(sl) || entry <= 0 || sl <= 0) {
    return null;
  }
  const diff = Math.abs(entry - sl);
  if (diff <= 0) return null;

  const upper = symbol.toUpperCase();
  const entryDecimals = (entryStr.trim().split('.')[1] || '').length;
  const slDecimals = (stopStr.trim().split('.')[1] || '').length;
  const defaultDecimals = upper.includes('XAU')
    ? 2
    : upper.includes('BTC') || upper.includes('ETH') || upper.includes('NAS') || upper.includes('US30')
    ? 2
    : upper.includes('JPY')
    ? 3
    : 5;
  const decimals = Math.min(6, Math.max(defaultDecimals, entryDecimals, slDecimals));

  const dir = side === 'BUY' ? 1 : -1;
  const tp1Num = entry + dir * diff * rr1;
  const tp2Num = entry + dir * diff * rr2;
  if (tp1Num <= 0 || tp2Num <= 0) return null;

  let stopLabel = `${(diff * 10000).toFixed(1)} pips`;
  if (upper.includes('XAU') || upper.includes('GOLD')) {
    stopLabel = `${(diff * 10).toFixed(1)} pips`;
  } else if (upper.includes('JPY')) {
    stopLabel = `${(diff * 100).toFixed(1)} pips`;
  } else if (
    upper.includes('BTC') ||
    upper.includes('ETH') ||
    upper.includes('NAS') ||
    upper.includes('US30')
  ) {
    stopLabel = `${diff.toFixed(1)} pts`;
  }

  return {
    tp1: tp1Num.toFixed(decimals),
    tp2: tp2Num.toFixed(decimals),
    stopDistanceLabel: stopLabel,
  };
}

export interface TradePipsSummary {
  unitSuffix: 'pips' | 'pts';
  decimals: number;
  stopPips: number | null;
  tp1Pips: number | null;
  tp2Pips: number | null;
  tp1Rr: number | null;
  tp2Rr: number | null;
  suggestedProfitAlertPips: number;
  suggestedNearTpBufferPips: number;
}

export function getDefaultNearTpBuffer(symbol: string, tp1Pips?: number | null): number {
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

export function calculateTradePipsSummary(
  symbol: string,
  side: OrderSide,
  entryStr: string,
  stopStr: string,
  tp1Str?: string,
  tp2Str?: string
): TradePipsSummary {
  const spec = getSymbolPipSpec(symbol);
  const entry = Number(entryStr.replace(/,/g, '').trim());
  const sl = Number((stopStr || '').replace(/,/g, '').trim());
  const tp1 = tp1Str ? Number(tp1Str.replace(/,/g, '').trim()) : NaN;
  const tp2 = tp2Str ? Number(tp2Str.replace(/,/g, '').trim()) : NaN;
  const dir = side === 'BUY' ? 1 : -1;

  const entryDecimals = (entryStr.trim().split('.')[1] || '').length;
  const decimals = Math.min(6, Math.max(spec.defaultDecimals, entryDecimals));

  const validEntry = Number.isFinite(entry) && entry > 0;
  const stopPips =
    validEntry && Number.isFinite(sl) && sl > 0
      ? Math.abs(entry - sl) * spec.pipMultiplier
      : null;

  const tp1Raw =
    validEntry && Number.isFinite(tp1) && tp1 > 0
      ? (tp1 - entry) * dir * spec.pipMultiplier
      : NaN;
  const tp1Pips = Number.isFinite(tp1Raw) && tp1Raw > 0 ? tp1Raw : null;

  const tp2Raw =
    validEntry && Number.isFinite(tp2) && tp2 > 0
      ? (tp2 - entry) * dir * spec.pipMultiplier
      : NaN;
  const tp2Pips = Number.isFinite(tp2Raw) && tp2Raw > 0 ? tp2Raw : null;

  const tp1Rr =
    stopPips && stopPips > 0 && tp1Pips ? tp1Pips / stopPips : null;
  const tp2Rr =
    stopPips && stopPips > 0 && tp2Pips ? tp2Pips / stopPips : null;

  const upper = symbol.toUpperCase();
  const isCrypto = upper.includes('BTC') || upper.includes('ETH');
  const baseDefaultProfitPips = isCrypto ? 300 : 30;
  let suggestedProfitAlertPips = baseDefaultProfitPips;

  if (tp1Pips && tp1Pips > 0) {
    if (isCrypto && tp1Pips < 400) {
      suggestedProfitAlertPips = Math.max(
        50,
        Math.round((tp1Pips * 0.5) / 50) * 50
      );
    } else if (!isCrypto && tp1Pips < 40) {
      suggestedProfitAlertPips = Math.max(
        5,
        Math.round((tp1Pips * 0.5) / 5) * 5
      );
    }
  }

  return {
    unitSuffix: spec.unitSuffix,
    decimals,
    stopPips,
    tp1Pips,
    tp2Pips,
    tp1Rr,
    tp2Rr,
    suggestedProfitAlertPips,
    suggestedNearTpBufferPips: getDefaultNearTpBuffer(symbol, tp1Pips),
  };
}

export function computePriceAtPipOffset(
  symbol: string,
  side: OrderSide,
  entryStr: string,
  pipOffset: number
): string | null {
  const entry = Number(entryStr.replace(/,/g, '').trim());
  if (!Number.isFinite(entry) || entry <= 0 || !Number.isFinite(pipOffset)) {
    return null;
  }
  const spec = getSymbolPipSpec(symbol);
  const entryDecimals = (entryStr.trim().split('.')[1] || '').length;
  const decimals = Math.min(6, Math.max(spec.defaultDecimals, entryDecimals));
  const dir = side === 'BUY' ? 1 : -1;
  const price = entry + dir * (pipOffset / spec.pipMultiplier);
  if (price <= 0) return null;
  return price.toFixed(decimals);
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
  const tp1 = trade.tp1 ? parseFloat(trade.tp1.replace(/,/g, '')) : NaN;
  const tp2 = trade.tp2 ? parseFloat(trade.tp2.replace(/,/g, '')) : NaN;

  if (!Number.isFinite(entry) || !Number.isFinite(sl)) return null;

  const spec = getSymbolPipSpec(trade.symbol);
  const isBuy = trade.side === 'BUY';
  const roundPips = (v: number) => Math.round(v * 1e4) / 1e4;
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
  const tp2Hit = Number.isFinite(tp2) && (isBuy ? livePrice >= tp2 : livePrice <= tp2);
  const tp1Hit = Number.isFinite(tp1) && (isBuy ? livePrice >= tp1 : livePrice <= tp1);

  if (trade.orderType === 'LIMIT' && trade.status === 'ACTIVE') {
    if (isBuy ? livePrice <= entry : livePrice >= entry) {
      trigger = slHit ? 'SL_HIT' : 'LIMIT_FILLED';
    }
  } else if (slHit) {
    trigger = 'SL_HIT';
  } else if (tp2Hit) {
    trigger = 'TP2_HIT';
  } else if (tp1Hit && trade.status !== 'TP1_HIT') {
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

export type CloudinaryUploadPurpose =
  | 'chat'
  | 'trade-before'
  | 'trade-after'
  | 'desk-post';

export const DEFAULT_BUY_SIGNAL_IMAGE = '/assets/aistudio/IMG_9705_2749d0c3.PNG';
export const DEFAULT_SELL_SIGNAL_IMAGE = '/assets/aistudio/IMG_9704_c71b0ce6.PNG';

export function isDefaultSignalImageUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return true;
  const trimmed = url.trim();
  return (
    !trimmed ||
    trimmed === DEFAULT_BUY_SIGNAL_IMAGE ||
    trimmed === DEFAULT_SELL_SIGNAL_IMAGE ||
    trimmed.startsWith('/api/signal-card.png')
  );
}

export function getDefaultSignalImage(
  side: OrderSide,
  symbol?: string,
  orderType?: OrderType
): string {
  return buildSignalCardUrl({
    side,
    symbol: symbol || 'XAU/USD',
    orderType: orderType || 'OFF',
  });
}

export function isSafeHttpsImageUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  return /^https:\/\/[^\s]+$/i.test(url.trim());
}

export function isSafeTradeImageUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  return (
    /^https:\/\/[^\s]+$/i.test(trimmed) ||
    /^\/assets\/aistudio\/[a-zA-Z0-9._-]+$/i.test(trimmed) ||
    /^\/api\/signal-card\.png(\?[^\s]+)?$/i.test(trimmed)
  );
}

export async function uploadImageToCloudinary(
  file: File,
  purpose: CloudinaryUploadPurpose,
  idToken: string
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Select a PNG, JPG, GIF, or WebP image.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Image must be 5 MB or smaller.');
  }

  const signResp = await fetch('/api/cloudinary/sign', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ purpose }),
  });

  if (!signResp.ok) {
    let errCode = '';
    try {
      const errJson = (await signResp.json()) as { error?: string };
      errCode = errJson.error || '';
    } catch {
      errCode = '';
    }
    if (signResp.status === 503 || errCode === 'CLOUDINARY_NOT_CONFIGURED') {
      throw new Error('CLOUDINARY_NOT_CONFIGURED');
    }
    throw new Error(errCode || 'Unable to authorize image upload.');
  }

  const signed = (await signResp.json()) as {
    cloudName: string;
    apiKey: string;
    timestamp: number;
    folder: string;
    signature: string;
  };

  const formData = new FormData();
  formData.append('file', file);
  formData.append('api_key', signed.apiKey);
  formData.append('timestamp', String(signed.timestamp));
  formData.append('folder', signed.folder);
  formData.append('signature', signed.signature);

  const uploadResp = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(signed.cloudName)}/image/upload`,
    {
      method: 'POST',
      body: formData,
    }
  );

  if (!uploadResp.ok) {
    let detail = '';
    try {
      const errJson = (await uploadResp.json()) as {
        error?: { message?: string };
      };
      detail = errJson.error?.message || '';
    } catch {
      detail = '';
    }
    throw new Error(detail || 'Cloudinary image upload failed.');
  }

  const uploaded = (await uploadResp.json()) as { secure_url?: string };
  if (!uploaded.secure_url || !/^https:\/\//i.test(uploaded.secure_url)) {
    throw new Error('Cloudinary did not return a valid HTTPS image URL.');
  }
  return uploaded.secure_url.slice(0, 500);
}

export async function uploadChartImageToStorage(
  file: File,
  folder: 'before' | 'after',
  idToken?: string | null
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Select a PNG, JPG, or WebP chart image.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Chart image must be 5 MB or smaller.');
  }

  if (idToken) {
    try {
      return await uploadImageToCloudinary(
        file,
        folder === 'before' ? 'trade-before' : 'trade-after',
        idToken
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg !== 'CLOUDINARY_NOT_CONFIGURED') {
        throw err;
      }
      // Fall through to Firebase Storage if Cloudinary secrets are not yet configured
    }
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60);
  const storageRef = ref(
    storage,
    `trade-charts/${folder}/${Date.now()}_${safeName}`
  );

  try {
    const snap = await uploadBytes(storageRef, file, {
      contentType: file.type,
    });
    const url = await getDownloadURL(snap.ref);
    return url.slice(0, 500);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('storage/unauthorized') || msg.includes('retry-limit')) {
      throw new Error(
        'Configure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY & CLOUDINARY_API_SECRET in Secrets (or paste an HTTPS chart URL).'
      );
    }
    throw new Error(
      'Unable to upload chart image right now. Configure Cloudinary Secrets or paste an HTTPS URL.'
    );
  }
}
