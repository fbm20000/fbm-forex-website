import { SharedTrade, TradeStatus } from '../types/trading';
import { getSymbolPipSpec, type LiveTradeMetrics } from './forexMath';
import { getDisplayTradeStatus } from './tradeStatus';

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
  headlineLabel: string | null;
  headlineColor: string;
  distanceToEntryText: string | null;
  securedPipsText: string | null;
  statusLabel: string;
  statusColor: string;
  footerRightText: string;
  isLiveQuoteActive: boolean;
}

const CARD_COLORS = {
  background: '#080A0D',
  surface: '#11151B',
  border: '#292720',
  divider: '#23231F',
  champagne: '#B8AA8D',
  champagneMuted: '#9B907B',
  text: '#F4F1EA',
  muted: '#969CA5',
};

const STATUS_DISPLAY: Record<TradeStatus, { label: string; color: string }> = {
  ACTIVE: { label: 'ACTIVE SIGNAL', color: CARD_COLORS.champagneMuted },
  IN_PROFIT: { label: 'IN PROFIT', color: '#34D399' },
  TP1_HIT: { label: 'TP1 HIT', color: CARD_COLORS.champagne },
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

function hasValidLiveQuote(
  liveMetrics?: LiveTradeMetrics | null
): liveMetrics is LiveTradeMetrics {
  return Boolean(
    liveMetrics &&
      Number.isFinite(liveMetrics.livePrice) &&
      liveMetrics.livePrice > 0 &&
    typeof liveMetrics.formattedPrice === 'string' &&
      liveMetrics.formattedPrice.trim()
  );
}

function getSecuredPipsText(
  trade: Pick<SharedTrade, 'status' | 'partialPips'>,
  unitSuffix: 'pips' | 'pts'
): string | null {
  return trade.status === 'TP1_HIT' &&
    typeof trade.partialPips === 'number' &&
    Number.isFinite(trade.partialPips)
    ? formatPips(trade.partialPips, unitSuffix, true)
    : null;
}

function getCardSymbol(symbol: string): string {
  const compact = symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return compact === 'XAUUSD' || compact === 'GOLD' ? 'XAUUSD' : symbol.trim();
}

function isPendingLimitOrder(
  trade: Pick<SharedTrade, 'orderType' | 'status'>
): boolean {
  return trade.orderType === 'LIMIT' && trade.status === 'ACTIVE';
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
  liveMetrics?: LiveTradeMetrics | null,
  closedOutcomeHint?: 'FULL_TP_HIT' | 'TP2_HIT'
): ResolvedShareCardTradeMetrics {
  const isLockedVip = Boolean(trade.isVip && !trade.isUnlocked);
  if (isLockedVip) {
    return {
      headlineText: null,
      headlineLabel: null,
      headlineColor: CARD_COLORS.champagne,
      distanceToEntryText: null,
      securedPipsText: null,
      statusLabel: 'VIP SIGNAL',
      statusColor: CARD_COLORS.champagne,
      footerRightText: 'VIP Exclusive Setup',
      isLiveQuoteActive: false,
    };
  }

  const spec = getSymbolPipSpec(trade.symbol);
  const validLiveMetrics = hasValidLiveQuote(liveMetrics) ? liveMetrics : null;
  const unitSuffix = validLiveMetrics?.unitSuffix ?? spec.unitSuffix;
  const isClosed =
    trade.status === 'CLOSED_WIN' || trade.status === 'CLOSED_LOSS';

  if (isClosed) {
    const statusMeta = STATUS_DISPLAY[trade.status];
    const hasResultPips =
      typeof trade.resultPips === 'number' && Number.isFinite(trade.resultPips);
    const hasPartialPips =
      typeof trade.partialPips === 'number' && Number.isFinite(trade.partialPips);
    const totalPips =
      (hasPartialPips ? trade.partialPips : 0) +
      (hasResultPips ? trade.resultPips : 0);
    const hasSettledPips = hasResultPips || hasPartialPips;
    return {
      headlineText: hasSettledPips ? formatPips(totalPips, unitSuffix) : null,
      headlineLabel: hasSettledPips ? 'FINAL RESULT' : null,
      headlineColor:
        totalPips > 0 ? '#34D399' : totalPips < 0 ? '#F87171' : '#E2E8F0',
      distanceToEntryText: null,
      securedPipsText: null,
      statusLabel:
        trade.status === 'CLOSED_WIN' && closedOutcomeHint === 'FULL_TP_HIT'
          ? 'FULL TP HIT'
          : trade.status === 'CLOSED_WIN' && closedOutcomeHint === 'TP2_HIT'
          ? 'TP2 HIT / FULL TP'
          : statusMeta.label,
      statusColor: statusMeta.color,
      footerRightText:
        trade.status === 'CLOSED_WIN' && closedOutcomeHint === 'FULL_TP_HIT'
          ? 'Status: FULL TP HIT'
          : trade.status === 'CLOSED_WIN' && closedOutcomeHint === 'TP2_HIT'
          ? 'Status: TP2 HIT / FULL TP'
          : `Status: ${statusMeta.label}`,
      isLiveQuoteActive: false,
    };
  }

  if (validLiveMetrics) {
    const securedPipsText = getSecuredPipsText(trade, unitSuffix);
    if (isPendingLimitOrder(trade)) {
      return {
        headlineText: null,
        headlineLabel: null,
        headlineColor: CARD_COLORS.champagne,
        distanceToEntryText: Number.isFinite(validLiveMetrics.distanceToEntryPips)
          ? `${Math.abs(validLiveMetrics.distanceToEntryPips).toFixed(1)} ${unitSuffix}`
          : null,
        statusLabel: 'PENDING ORDER',
        statusColor: CARD_COLORS.champagne,
        securedPipsText: null,
        footerRightText: `Live ${validLiveMetrics.formattedPrice}`,
        isLiveQuoteActive: true,
      };
    }

    const hasFloatingPips = Number.isFinite(validLiveMetrics.floatingPips);
    const floating = hasFloatingPips ? validLiveMetrics.floatingPips : 0;
    const floatingColor =
      floating > 0 ? '#34D399' : floating < 0 ? '#F87171' : '#E2E8F0';

    if (trade.status === 'TP1_HIT') {
      return {
        headlineText: hasFloatingPips ? formatPips(floating, unitSuffix, true) : null,
        headlineLabel: hasFloatingPips ? 'FLOATING PIPS' : null,
        headlineColor: floatingColor,
        distanceToEntryText: null,
        securedPipsText,
        statusLabel: 'TP1 HIT · RUNNING',
        statusColor: CARD_COLORS.champagne,
        footerRightText: `Live ${validLiveMetrics.formattedPrice}`,
        isLiveQuoteActive: true,
      };
    }

    const effectiveStatus = getDisplayTradeStatus(trade, validLiveMetrics);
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
        : CARD_COLORS.champagneMuted;

    return {
      headlineText: hasFloatingPips ? formatPips(floating, unitSuffix, true) : null,
      headlineLabel: hasFloatingPips ? 'FLOATING PIPS' : null,
      headlineColor: floatingColor,
      distanceToEntryText: null,
      securedPipsText: null,
      statusLabel,
      statusColor,
      footerRightText: `Live ${validLiveMetrics.formattedPrice}`,
      isLiveQuoteActive: true,
    };
  }

  const effectiveStatus = getDisplayTradeStatus(trade, null);
  const statusMeta = STATUS_DISPLAY[effectiveStatus] ?? {
    label: effectiveStatus,
    color: CARD_COLORS.champagneMuted,
  };
  const statusLabel = isPendingLimitOrder(trade)
    ? 'PENDING ORDER'
    : statusMeta.label;

  return {
    headlineText: null,
    headlineLabel: null,
    headlineColor: '#E2E8F0',
    distanceToEntryText: null,
    securedPipsText: getSecuredPipsText(trade, unitSuffix),
    statusLabel,
    statusColor: statusMeta.color,
    footerRightText: 'Live price unavailable',
    isLiveQuoteActive: false,
  };
}

export async function renderShareCardPng(input: {
  trade?: SharedTrade | null;
  liveMetrics?: LiveTradeMetrics | null;
  recapData?: ShareRecapCardData | null;
  closedOutcomeHint?: 'FULL_TP_HIT' | 'TP2_HIT';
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

  ctx.fillStyle = CARD_COLORS.background;
  ctx.fillRect(0, 0, logicalW, logicalH);

  drawRoundRect(ctx, 1, 1, logicalW - 2, logicalH - 2, 16);
  ctx.fillStyle = CARD_COLORS.background;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = CARD_COLORS.border;
  ctx.stroke();

  // Top Header Row (y: 22..54)
  drawRoundRect(ctx, 32, 22, 30, 30, 7);
  ctx.fillStyle = CARD_COLORS.champagne;
  ctx.fill();

  ctx.fillStyle = CARD_COLORS.background;
  ctx.font = `800 16px ${sansFont}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('F', 47, 38);

  ctx.textAlign = 'left';
  ctx.fillStyle = CARD_COLORS.text;
  ctx.font = `700 17px ${sansFont}`;
  ctx.fillText('FBM FOREX', 72, 38);

  const rightHeaderLabel = input.trade
    ? input.trade.isVip
      ? 'VIP SIGNAL'
      : input.trade.status === 'CLOSED_WIN' ||
        input.trade.status === 'CLOSED_LOSS'
      ? 'CLOSED TRADE'
      : isPendingLimitOrder(input.trade)
      ? 'PENDING ORDER'
      : 'LIVE TRADE'
    : (input.recapData?.periodLabel || 'TRACK RECORD').toUpperCase();

  ctx.textAlign = 'right';
  ctx.fillStyle = input.trade?.isVip
    ? CARD_COLORS.champagne
    : CARD_COLORS.champagneMuted;
  ctx.font = `700 12px ${monoFont}`;
  ctx.fillText(fitText(ctx, rightHeaderLabel, 240), logicalW - 32, 38);

  // Subtle Header Divider
  ctx.beginPath();
  ctx.moveTo(32, 66);
  ctx.lineTo(logicalW - 32, 66);
  ctx.strokeStyle = CARD_COLORS.divider;
  ctx.lineWidth = 1;
  ctx.stroke();

  const { trade, liveMetrics, recapData } = input;

  if (trade) {
    // Hero Row: Big Pair + BUY/SELL Pill on Left, Live Pips + Status on Right
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = CARD_COLORS.text;
    ctx.font = `800 32px ${sansFont}`;
    const symbolText = fitText(ctx, getCardSymbol(trade.symbol), 220);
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
    ctx.fillStyle = CARD_COLORS.muted;
    ctx.font = `500 13px ${monoFont}`;
    const tradeMetadata = [
      trade.timeframe,
      orderTypeMeta.replace(/^ · /, ''),
      setupMeta.replace(/^ · /, ''),
    ]
      .filter(Boolean)
      .join(' · ');
    if (tradeMetadata) {
      ctx.fillText(fitText(ctx, tradeMetadata, 310), 32, 138);
    }

    const resolved = resolveShareCardTradeMetrics(
      trade,
      liveMetrics,
      input.closedOutcomeHint
    );

    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    if (resolved.headlineText) {
      ctx.fillStyle = CARD_COLORS.champagneMuted;
      ctx.font = `700 10px ${monoFont}`;
      ctx.fillText(
        fitText(ctx, resolved.headlineLabel || '', 210),
        logicalW - 32,
        91
      );

      ctx.fillStyle = resolved.headlineColor;
      ctx.font = `700 26px ${monoFont}`;
      ctx.fillText(fitText(ctx, resolved.headlineText, 210), logicalW - 32, 116);

      ctx.fillStyle = resolved.statusColor;
      ctx.font = `700 12px ${monoFont}`;
      ctx.fillText(fitText(ctx, resolved.statusLabel, 210), logicalW - 32, 138);
    } else {
      ctx.fillStyle = resolved.statusColor;
      ctx.font = `700 16px ${monoFont}`;
      ctx.fillText(fitText(ctx, resolved.statusLabel, 210), logicalW - 32, 109);
    }

    // Spacious 4-Column Key Levels Box
    const boxX = 32;
    const boxY = 160;
    const boxW = logicalW - 64;
    const boxH = 104;
    drawRoundRect(ctx, boxX, boxY, boxW, boxH, 10);
    ctx.fillStyle = CARD_COLORS.surface;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = CARD_COLORS.border;
    ctx.stroke();

    const isLockedVip = Boolean(trade.isVip && !trade.isUnlocked);
    const levels = [
      {
        label: trade.orderType === 'LIMIT' ? 'LIMIT ENTRY' : 'ENTRY',
        value: isLockedVip ? 'VIP' : trade.entryPrice || '—',
        color: isLockedVip ? CARD_COLORS.champagne : CARD_COLORS.text,
      },
      {
        label: 'STOP LOSS',
        value: isLockedVip ? 'VIP' : trade.stopLoss || '—',
        color: isLockedVip ? CARD_COLORS.champagne : '#F87171',
      },
      {
        label: 'TP1',
        value: isLockedVip ? 'VIP' : trade.tp1 || '—',
        color: isLockedVip ? CARD_COLORS.champagne : '#34D399',
      },
      {
        label: 'TP2',
        value: isLockedVip ? 'VIP' : trade.tp2 || '—',
        color: isLockedVip ? CARD_COLORS.champagne : '#34D399',
      },
    ];

    const colW = boxW / levels.length;
    levels.forEach((lv, idx) => {
      const centerX = boxX + colW * idx + colW / 2;
      if (idx > 0) {
        ctx.beginPath();
        ctx.moveTo(boxX + colW * idx, boxY + 18);
        ctx.lineTo(boxX + colW * idx, boxY + boxH - 18);
        ctx.strokeStyle = CARD_COLORS.divider;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = CARD_COLORS.muted;
      ctx.font = `700 11px ${sansFont}`;
      ctx.fillText(lv.label, centerX, boxY + 34);

      ctx.fillStyle = lv.color;
      ctx.font = `700 18px ${monoFont}`;
      ctx.fillText(fitText(ctx, lv.value, colW - 14), centerX, boxY + 68);
    });

    const configuredRisk =
      typeof trade.riskPct === 'string' &&
      trade.riskPct.trim() &&
      trade.riskPct.trim().toUpperCase() !== 'OFF';
    const riskText = configuredRisk
      ? `RISK: ${trade.riskPct.trim()}`
      : 'RISK: NOT SET';
    const securedColor =
      typeof trade.partialPips === 'number' && trade.partialPips < 0
        ? '#F87171'
        : typeof trade.partialPips === 'number' && trade.partialPips > 0
        ? '#34D399'
        : CARD_COLORS.champagne;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = CARD_COLORS.muted;
    ctx.font = `500 10px ${monoFont}`;
    if (riskText) {
      ctx.fillText(fitText(ctx, riskText, 165), 32, 288);
    }

    if (resolved.distanceToEntryText) {
      ctx.textAlign = 'center';
      ctx.fillStyle = CARD_COLORS.champagneMuted;
      ctx.fillText(
        fitText(
          ctx,
          `DISTANCE TO ENTRY: ${resolved.distanceToEntryText}`,
          220
        ),
        logicalW / 2,
        288
      );
    } else if (resolved.securedPipsText) {
      ctx.textAlign = 'center';
      ctx.fillStyle = securedColor;
      ctx.fillText(
        fitText(ctx, `SECURED PIPS ${resolved.securedPipsText}`, 190),
        logicalW / 2,
        288
      );
    }

    ctx.textAlign = 'right';
    ctx.font = `${resolved.isLiveQuoteActive ? '600' : '500'} 10px ${monoFont}`;
    ctx.fillStyle = resolved.isLiveQuoteActive
      ? CARD_COLORS.text
      : CARD_COLORS.muted;
    const rightMeta = fitText(ctx, resolved.footerRightText, 170);
    ctx.fillText(rightMeta, logicalW - 32, 288);

    if (resolved.isLiveQuoteActive) {
      const textWidth = ctx.measureText(rightMeta).width;
      const dotX = logicalW - 32 - textWidth - 10;
      ctx.beginPath();
      ctx.arc(dotX, 288, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = CARD_COLORS.champagne;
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
    ctx.fillStyle = CARD_COLORS.text;
    ctx.font = `800 26px ${sansFont}`;
    ctx.fillText(fitText(ctx, recapData.periodLabel, 360), 32, 110);

    ctx.fillStyle = CARD_COLORS.muted;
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
      ctx.fillStyle = CARD_COLORS.surface;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = CARD_COLORS.border;
      ctx.stroke();

      const centerX = tileX + tileW / 2;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = CARD_COLORS.muted;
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
    ctx.fillStyle = CARD_COLORS.text;
    ctx.font = `600 13px ${monoFont}`;
    ctx.fillText(fitText(ctx, leftMeta, 240), 32, 286);

    ctx.textAlign = 'right';
    ctx.fillStyle = CARD_COLORS.champagne;
    ctx.font = `600 13px ${monoFont}`;
    ctx.fillText(fitText(ctx, rightMeta, 270), logicalW - 32, 286);
  }

  // Minimal Footer Bar
  ctx.beginPath();
  ctx.moveTo(32, logicalH - 40);
  ctx.lineTo(logicalW - 32, logicalH - 40);
  ctx.strokeStyle = CARD_COLORS.divider;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = CARD_COLORS.muted;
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
