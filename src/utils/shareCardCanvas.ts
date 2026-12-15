import { SharedTrade, TradeStatus } from '../types/trading';
import { getSymbolPipSpec, type LiveTradeMetrics } from './forexMath';
import { getDisplayTradeStatus, isTradeRunningInProfit } from './tradeStatus';

export interface ShareRecapCardData {
  periodLabel: string;
  totalClosed: number;
  wins: number;
  losses: number;
  winRatePct: number;
  netPips: number;
  profitFactor?: number;
  avgRr?: number;
  topPair?: string;
  topPairPips?: number;
}

export interface GeneratedCardAsset {
  dataUrl: string;
  blob: Blob;
}

export interface ResolvedShareCardTradeMetrics {
  headlineText: string | null;
  headlineColor: string;
  statusLabel: string;
  statusColor: string;
  footerRightText: string;
  isLiveQuoteActive: boolean;
}

const STATUS_DISPLAY: Record<TradeStatus, { label: string; color: string }> = {
  ACTIVE: { label: 'ACTIVE SIGNAL', color: '#60A5FA' },
  IN_PROFIT: { label: 'IN PROFIT', color: '#34D399' },
  TP1_HIT: { label: 'TP1 HIT', color: '#FBBF24' },
  CLOSED_WIN: { label: 'CLOSED WIN', color: '#34D399' },
  CLOSED_LOSS: { label: 'CLOSED LOSS', color: '#F87171' },
};

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function formatPips(
  val: number,
  unitSuffix: 'pips' | 'pts' = 'pips',
  forceDecimal = false
): string {
  const safeVal = Number.isFinite(val) ? val : 0;
  const rounded =
    !forceDecimal && Number.isInteger(safeVal)
      ? safeVal.toFixed(0)
      : safeVal.toFixed(1);
  return `${safeVal > 0 ? '+' : ''}${rounded} ${unitSuffix}`;
}

export function resolveShareCardTradeMetrics(
  trade: Pick<
    SharedTrade,
    | 'symbol'
    | 'status'
    | 'orderType'
    | 'isVip'
    | 'isUnlocked'
    | 'resultPips'
    | 'partialPips'
  >,
  liveMetrics?: LiveTradeMetrics | null
): ResolvedShareCardTradeMetrics {
  const isLockedVip = Boolean(trade.isVip && !trade.isUnlocked);
  if (isLockedVip) {
    return {
      headlineText: null,
      headlineColor: '#FBBF24',
      statusLabel: 'VIP SIGNAL',
      statusColor: '#FBBF24',
      footerRightText: 'VIP Exclusive Setup',
      isLiveQuoteActive: false,
    };
  }

  const spec = getSymbolPipSpec(trade.symbol);
  const unitSuffix = liveMetrics?.unitSuffix ?? spec.unitSuffix;
  const isClosed =
    trade.status === 'CLOSED_WIN' || trade.status === 'CLOSED_LOSS';

  if (isClosed) {
    const statusMeta = STATUS_DISPLAY[trade.status];
    const totalPips = (Number(trade.partialPips) || 0) + (Number(trade.resultPips) || 0);
    const hasSettledPips =
      typeof trade.resultPips === 'number' || typeof trade.partialPips === 'number';
    return {
      headlineText: hasSettledPips ? formatPips(totalPips, unitSuffix) : null,
      headlineColor:
        totalPips > 0 ? '#34D399' : totalPips < 0 ? '#F87171' : '#E2E8F0',
      statusLabel: statusMeta.label,
      statusColor: statusMeta.color,
      footerRightText: `Status: ${statusMeta.label}`,
      isLiveQuoteActive: false,
    };
  }

  if (liveMetrics) {
    if (liveMetrics.isLimitPending) {
      return {
        headlineText: `${liveMetrics.distanceToEntryPips.toFixed(1)} ${unitSuffix}`,
        headlineColor: '#F59E0B',
        statusLabel: 'PENDING LIMIT',
        statusColor: '#F59E0B',
        footerRightText: `Live ${liveMetrics.formattedPrice} · Pending Limit`,
        isLiveQuoteActive: true,
      };
    }

    const floating = Number.isFinite(liveMetrics.floatingPips)
      ? liveMetrics.floatingPips
      : 0;
    const floatingHeadline = formatPips(floating, unitSuffix, true);
    const floatingColor =
      floating > 0 ? '#34D399' : floating < 0 ? '#F87171' : '#E2E8F0';

    if (trade.status === 'TP1_HIT') {
      const partialNote =
        typeof trade.partialPips === 'number' &&
        Number.isFinite(trade.partialPips) &&
        trade.partialPips !== 0
          ? `TP1 ${trade.partialPips > 0 ? '+' : ''}${trade.partialPips.toFixed(1)} · RUNNING`
          : 'TP1 HIT · RUNNING';
      return {
        headlineText: floatingHeadline,
        headlineColor: floatingColor,
        statusLabel: partialNote,
        statusColor: '#FBBF24',
        footerRightText: `Live ${liveMetrics.formattedPrice} · TP1 Hit`,
        isLiveQuoteActive: true,
      };
    }

    const effectiveStatus = getDisplayTradeStatus(trade, liveMetrics);
    const statusLabel =
      effectiveStatus === 'IN_PROFIT' || floating > 0
        ? 'IN PROFIT'
        : floating < 0
        ? 'ACTIVE · DRAWDOWN'
        : 'ACTIVE SIGNAL';
    const statusColor =
      effectiveStatus === 'IN_PROFIT' || floating > 0
        ? '#34D399'
        : floating < 0
        ? '#F87171'
        : '#60A5FA';

    return {
      headlineText: floatingHeadline,
      headlineColor: floatingColor,
      statusLabel,
      statusColor,
      footerRightText: `Live ${liveMetrics.formattedPrice} · Live Activity`,
      isLiveQuoteActive: true,
    };
  }

  // Fallback when live quote is unavailable for an open trade
  const effectiveStatus = getDisplayTradeStatus(trade, null);
  const statusMeta = STATUS_DISPLAY[effectiveStatus] ?? {
    label: effectiveStatus,
    color: '#60A5FA',
  };
  const totalPips = (Number(trade.partialPips) || 0) + (Number(trade.resultPips) || 0);
  const canShowRecordedOpenPips =
    (typeof trade.resultPips === 'number' || typeof trade.partialPips === 'number') &&
    (effectiveStatus === 'TP1_HIT' || isTradeRunningInProfit(trade, null));

  return {
    headlineText: canShowRecordedOpenPips ? formatPips(totalPips, unitSuffix) : null,
    headlineColor:
      totalPips > 0 ? '#34D399' : totalPips < 0 ? '#F87171' : '#E2E8F0',
    statusLabel: statusMeta.label,
    statusColor: statusMeta.color,
    footerRightText:
      effectiveStatus === 'TP1_HIT' || effectiveStatus === 'IN_PROFIT'
        ? `Status: ${statusMeta.label}`
        : 'Live Execution Setup',
    isLiveQuoteActive: false,
  };
}

export async function renderShareCardPng(input: {
  trade?: SharedTrade | null;
  liveMetrics?: LiveTradeMetrics | null;
  recapData?: ShareRecapCardData | null;
}): Promise<GeneratedCardAsset> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await Promise.race([
      document.fonts.ready,
      new Promise((resolve) => setTimeout(resolve, 160)),
    ]);
  }

  const logicalW = 600;
  const logicalH = 350;
  const scale = 2;

  const canvas = document.createElement('canvas');
  canvas.width = logicalW * scale;
  canvas.height = logicalH * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.');
  }

  ctx.scale(scale, scale);

  const sansFont = "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";
  const monoFont = "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace";

  // Clean high-contrast dark surface
  ctx.fillStyle = '#0B1018';
  ctx.fillRect(0, 0, logicalW, logicalH);

  drawRoundRect(ctx, 1, 1, logicalW - 2, logicalH - 2, 16);
  ctx.fillStyle = '#0B1018';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#1E293B';
  ctx.stroke();

  // Top Header Row (y: 22..54)
  drawRoundRect(ctx, 32, 22, 30, 30, 7);
  ctx.fillStyle = '#2563EB';
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 16px ${sansFont}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('F', 47, 38);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 17px ${sansFont}`;
  ctx.fillText('fbm forex', 72, 38);

  const rightHeaderLabel = input.trade
    ? input.trade.isVip
      ? 'VIP SIGNAL'
      : 'TRADE SIGNAL'
    : (input.recapData?.periodLabel || 'TRACK RECORD').toUpperCase();

  ctx.textAlign = 'right';
  ctx.fillStyle = input.trade?.isVip ? '#FBBF24' : '#94A3B8';
  ctx.font = `700 12px ${monoFont}`;
  ctx.fillText(fitText(ctx, rightHeaderLabel, 240), logicalW - 32, 38);

  // Subtle Header Divider
  ctx.beginPath();
  ctx.moveTo(32, 66);
  ctx.lineTo(logicalW - 32, 66);
  ctx.strokeStyle = '#1A2230';
  ctx.lineWidth = 1;
  ctx.stroke();

  const { trade, liveMetrics, recapData } = input;

  if (trade) {
    // Hero Row: Big Pair + BUY/SELL Pill on Left, Live Pips + Status on Right
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 32px ${sansFont}`;
    const symbolText = fitText(ctx, trade.symbol, 220);
    ctx.fillText(symbolText, 32, 114);
    const symbolWidth = ctx.measureText(symbolText).width;

    const isBuy = trade.side === 'BUY';
    const sideColor = isBuy ? '#34D399' : '#F87171';
    const sideBg = isBuy ? '#0E2921' : '#2D1418';
    const sideBorder = isBuy ? '#1B5E48' : '#6B222D';
    const sideX = 32 + symbolWidth + 14;

    ctx.font = `700 13px ${monoFont}`;
    const sideW = ctx.measureText(trade.side).width + 22;
    drawRoundRect(ctx, sideX, 90, sideW, 28, 6);
    ctx.fillStyle = sideBg;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = sideBorder;
    ctx.stroke();

    ctx.fillStyle = sideColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(trade.side, sideX + sideW / 2, 105);

    // Subtitle under pair
    const orderTypeMeta =
      trade.orderType && trade.orderType !== 'OFF' ? ` · ${trade.orderType}` : '';
    const setupMeta =
      trade.setupType && trade.setupType !== 'Off' ? ` · ${trade.setupType}` : '';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#94A3B8';
    ctx.font = `500 13px ${monoFont}`;
    ctx.fillText(
      fitText(ctx, `${trade.timeframe}${orderTypeMeta}${setupMeta}`, 310),
      32,
      138
    );

    // Hero Right: Actual Live Pips (or Settled Pips) + Status
    const resolved = resolveShareCardTradeMetrics(trade, liveMetrics);

    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    if (resolved.headlineText) {
      ctx.fillStyle = resolved.headlineColor;
      ctx.font = `700 26px ${monoFont}`;
      ctx.fillText(fitText(ctx, resolved.headlineText, 210), logicalW - 32, 114);

      ctx.fillStyle = resolved.statusColor;
      ctx.font = `700 12px ${monoFont}`;
      ctx.fillText(fitText(ctx, resolved.statusLabel, 210), logicalW - 32, 138);
    } else {
      ctx.fillStyle = resolved.statusColor;
      ctx.font = `700 20px ${monoFont}`;
      ctx.fillText(fitText(ctx, resolved.statusLabel, 210), logicalW - 32, 112);

      ctx.fillStyle = '#94A3B8';
      ctx.font = `500 13px ${monoFont}`;
      ctx.fillText(`Risk ${trade.riskPct || '1.0%'}`, logicalW - 32, 138);
    }

    // Spacious 4-Column Key Levels Box
    const boxX = 32;
    const boxY = 160;
    const boxW = logicalW - 64;
    const boxH = 104;
    drawRoundRect(ctx, boxX, boxY, boxW, boxH, 10);
    ctx.fillStyle = '#111824';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#1E293B';
    ctx.stroke();

    const isLockedVip = Boolean(trade.isVip && !trade.isUnlocked);
    const levels = [
      {
        label: trade.orderType === 'LIMIT' ? 'LIMIT ENTRY' : 'ENTRY',
        value: isLockedVip ? 'VIP' : trade.entryPrice || '—',
        color: isLockedVip ? '#FBBF24' : '#FFFFFF',
      },
      {
        label: 'STOP LOSS',
        value: isLockedVip ? 'VIP' : trade.stopLoss || '—',
        color: isLockedVip ? '#FBBF24' : '#F87171',
      },
      {
        label: 'TP1',
        value: isLockedVip ? 'VIP' : trade.tp1 || '—',
        color: isLockedVip ? '#FBBF24' : '#34D399',
      },
      trade.tp2
        ? {
            label: 'TP2',
            value: isLockedVip ? 'VIP' : trade.tp2,
            color: isLockedVip ? '#FBBF24' : '#34D399',
          }
        : { label: 'RISK', value: trade.riskPct || '1.0%', color: '#E2E8F0' },
    ];

    const colW = boxW / levels.length;
    levels.forEach((lv, idx) => {
      const centerX = boxX + colW * idx + colW / 2;
      if (idx > 0) {
        ctx.beginPath();
        ctx.moveTo(boxX + colW * idx, boxY + 18);
        ctx.lineTo(boxX + colW * idx, boxY + boxH - 18);
        ctx.strokeStyle = '#1D2738';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#94A3B8';
      ctx.font = `700 11px ${sansFont}`;
      ctx.fillText(lv.label, centerX, boxY + 34);

      ctx.fillStyle = lv.color;
      ctx.font = `700 18px ${monoFont}`;
      ctx.fillText(fitText(ctx, lv.value, colW - 14), centerX, boxY + 68);
    });

    // Clean single metadata + live market activity row below grid
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#94A3B8';
    ctx.font = `500 12px ${monoFont}`;
    ctx.fillText(
      `Position Risk: ${trade.riskPct || '1.0%'}`,
      32,
      288
    );

    ctx.textAlign = 'right';
    ctx.font = `${resolved.isLiveQuoteActive ? '600' : '500'} 12px ${monoFont}`;
    ctx.fillStyle = resolved.isLiveQuoteActive ? '#E2E8F0' : '#CBD5E1';
    const rightMeta = fitText(ctx, resolved.footerRightText, 310);
    ctx.fillText(rightMeta, logicalW - 32, 288);

    if (resolved.isLiveQuoteActive) {
      const textWidth = ctx.measureText(rightMeta).width;
      const dotX = logicalW - 32 - textWidth - 10;
      ctx.beginPath();
      ctx.arc(dotX, 288, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = resolved.headlineColor;
      ctx.fill();
    }
  } else if (recapData) {
    const safeTotal = Number.isFinite(recapData.totalClosed)
      ? recapData.totalClosed
      : 0;
    const safeWins = Number.isFinite(recapData.wins) ? recapData.wins : 0;
    const safeLosses = Number.isFinite(recapData.losses) ? recapData.losses : 0;
    const safeWinRate = Number.isFinite(recapData.winRatePct)
      ? recapData.winRatePct
      : 0;
    const safeNetPips = Number.isFinite(recapData.netPips)
      ? recapData.netPips
      : 0;

    // Clean Headline
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 26px ${sansFont}`;
    ctx.fillText(fitText(ctx, recapData.periodLabel, 360), 32, 110);

    ctx.fillStyle = '#94A3B8';
    ctx.font = `500 13px ${monoFont}`;
    ctx.fillText(`${safeTotal} Settled Trades`, 32, 134);

    // 3 Spacious High-Contrast KPI Tiles
    const gap = 12;
    const startX = 32;
    const boxY = 154;
    const totalW = logicalW - 64;
    const tileW = (totalW - gap * 2) / 3;
    const tileH = 104;

    const formattedNetPips = `${safeNetPips > 0 ? '+' : ''}${
      Number.isInteger(safeNetPips)
        ? safeNetPips.toFixed(0)
        : safeNetPips.toFixed(1)
    }`;
    const formattedWinRate =
      safeTotal > 0 ? `${Math.round(safeWinRate)}%` : '—';

    const kpis = [
      {
        label: 'WIN RATE',
        value: formattedWinRate,
        color: safeWinRate >= 50 && safeTotal > 0 ? '#34D399' : '#FFFFFF',
      },
      {
        label: 'NET PIPS',
        value: formattedNetPips,
        color: safeNetPips >= 0 ? '#34D399' : '#F87171',
      },
      {
        label: 'WIN / LOSS',
        value: `${safeWins}W / ${safeLosses}L`,
        color: '#FFFFFF',
      },
    ];

    kpis.forEach((k, idx) => {
      const tileX = startX + idx * (tileW + gap);
      drawRoundRect(ctx, tileX, boxY, tileW, tileH, 10);
      ctx.fillStyle = '#111824';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#1E293B';
      ctx.stroke();

      const centerX = tileX + tileW / 2;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#94A3B8';
      ctx.font = `700 11px ${sansFont}`;
      ctx.fillText(k.label, centerX, boxY + 32);

      ctx.fillStyle = k.color;
      ctx.font = `700 28px ${monoFont}`;
      ctx.fillText(fitText(ctx, k.value, tileW - 20), centerX, boxY + 72);
    });

    // Clean single summary row below tiles
    const leftMeta =
      typeof recapData.profitFactor === 'number' &&
      Number.isFinite(recapData.profitFactor) &&
      recapData.profitFactor > 0
        ? `Profit Factor ${recapData.profitFactor.toFixed(2)}`
        : `Verified Execution`;

    const rightMeta = recapData.topPair
      ? `Best Pair: ${recapData.topPair}${
          typeof recapData.topPairPips === 'number' &&
          Number.isFinite(recapData.topPairPips)
            ? ` (${recapData.topPairPips >= 0 ? '+' : ''}${recapData.topPairPips.toFixed(
                0
              )}p)`
            : ''
        }`
      : 'Transparent Desk Ledger';

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `600 13px ${monoFont}`;
    ctx.fillText(fitText(ctx, leftMeta, 240), 32, 286);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#60A5FA';
    ctx.font = `600 13px ${monoFont}`;
    ctx.fillText(fitText(ctx, rightMeta, 270), logicalW - 32, 286);
  }

  // Minimal Footer Bar
  ctx.beginPath();
  ctx.moveTo(32, logicalH - 40);
  ctx.lineTo(logicalW - 32, logicalH - 40);
  ctx.strokeStyle = '#1A2230';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748B';
  ctx.font = `500 12px ${monoFont}`;
  ctx.fillText('fbmforex.app', 32, logicalH - 20);

  const stamp = new Date().toISOString().slice(0, 10);
  ctx.textAlign = 'right';
  ctx.fillText(stamp, logicalW - 32, logicalH - 20);

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Unable to encode PNG image.'))),
      'image/png'
    );
  });

  return { dataUrl, blob };
}
