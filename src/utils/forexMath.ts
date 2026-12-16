import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from '../firebase.js';
import type { OrderSide, OrderType } from '../types/trading.js';
import { buildSignalCardUrl } from './signalCardSvg.js';
import {
  getDefaultNearTpBuffer,
  getSymbolPipSpec,
} from './liveTradeMetrics.js';
export {
  calculateLiveTradeMetrics,
  formatPriceLikeReference,
  getDefaultNearTpBuffer,
  getSymbolPipSpec,
} from './liveTradeMetrics.js';
export type {
  LiveTradeMetrics,
  LiveTradeTrigger,
} from './liveTradeMetrics.js';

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
