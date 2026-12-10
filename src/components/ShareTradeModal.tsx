import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  Lock,
  RotateCcw,
  Send,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { PRESET_SYMBOLS } from '../data/marketSeed';
import {
  OrderSide,
  OrderType,
  SetupType,
  TelegramTargetChannel,
  Timeframe,
} from '../types/trading';
import {
  calculatePositionSizing,
  calculateTradePipsSummary,
  computePriceAtPipOffset,
  computeRiskRewardTargets,
  getDefaultSignalImage,
  isDefaultSignalImageUrl,
  isSafeTradeImageUrl,
  uploadChartImageToStorage,
} from '../utils/forexMath';
import { buildFormattedTradeAlert } from '../utils/telegramPreview';

interface ShareTradeModalProps {
  isOpen: boolean;
  vipTelegramConfigured?: boolean;
  onClose: () => void;
  onUploadChartImage?: (file: File, kind: 'before' | 'after') => Promise<string>;
  onShare: (trade: {
    symbol: string;
    side: OrderSide;
    orderType: OrderType;
    timeframe: Timeframe;
    setupType: SetupType;
    entryPrice: string;
    stopLoss: string;
    tp1?: string;
    tp2?: string;
    riskPct: string;
    notes: string;
    snapshotUrl?: string;
    isVip: boolean;
    dispatchAlerts: boolean;
    autoTriggerAlerts?: boolean;
    autoProfitAlertEnabled?: boolean;
    autoProfitPips?: number;
    autoProfitMoveSlBe?: boolean;
    autoTp1MoveSlBe?: boolean;
    autoNearTp1Enabled?: boolean;
    autoNearTp2Enabled?: boolean;
    autoNearTpBufferPips?: number;
    includeLinks?: boolean;
    targetChannel?: TelegramTargetChannel;
  }) => Promise<void>;
}

export const ShareTradeModal: React.FC<ShareTradeModalProps> = ({
  isOpen,
  vipTelegramConfigured = false,
  onClose,
  onUploadChartImage,
  onShare,
}) => {
  const [symbol, setSymbol] = useState('XAU/USD');
  const [customSymbol, setCustomSymbol] = useState('');
  const [side, setSide] = useState<OrderSide>('BUY');
  const [orderType, setOrderType] = useState<OrderType>('OFF');
  const [timeframe, setTimeframe] = useState<Timeframe>('1H');
  const [setupType, setSetupType] = useState<SetupType>('Off');
  const [lastSetupType, setLastSetupType] =
    useState<Exclude<SetupType, 'Off'>>('High Conviction');
  const [entryPrice, setEntryPrice] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [tp1, setTp1] = useState('');
  const [tp2, setTp2] = useState('');
  const [riskPct, setRiskPct] = useState('1.0%');
  const [riskOff, setRiskOff] = useState(true);
  const [notes, setNotes] = useState('');
  const [snapshotUrl, setSnapshotUrl] = useState('');
  const [isVip, setIsVip] = useState(false);
  const [dispatchAlerts, setDispatchAlerts] = useState(true);
  const [targetChannel, setTargetChannel] =
    useState<TelegramTargetChannel>('AUTO');
  const [autoTriggerAlerts, setAutoTriggerAlerts] = useState(true);
  const [autoProfitAlertEnabled, setAutoProfitAlertEnabled] = useState(true);
  const [autoProfitPipsInput, setAutoProfitPipsInput] = useState('30');
  const [profitPipsTouched, setProfitPipsTouched] = useState(false);
  const [autoProfitMoveSlBe, setAutoProfitMoveSlBe] = useState(false);
  const [autoTp1MoveSlBe, setAutoTp1MoveSlBe] = useState(true);
  const [autoNearTp1Enabled, setAutoNearTp1Enabled] = useState(true);
  const [autoNearTp2Enabled, setAutoNearTp2Enabled] = useState(true);
  const [autoNearTpBufferInput, setAutoNearTpBufferInput] = useState('8');
  const [nearBufferTouched, setNearBufferTouched] = useState(false);
  const [includeLinks, setIncludeLinks] = useState(false);
  const [showPositionCalculator, setShowPositionCalculator] = useState(false);
  const [accountBalanceInput, setAccountBalanceInput] = useState('10000');
  const [riskPercentInput, setRiskPercentInput] = useState('1.0');
  const [showTelegramPreview, setShowTelegramPreview] = useState(false);
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [uploadingChart, setUploadingChart] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const previewSymbol = (
    symbol === 'CUSTOM' ? customSymbol.trim().toUpperCase() || 'XAU/USD' : symbol
  ).slice(0, 20);
  const isUsingDefaultSignalImage = isDefaultSignalImageUrl(snapshotUrl);
  const autoSignalCardUrl = getDefaultSignalImage(side, previewSymbol, orderType);
  const activeSignalPreview = isUsingDefaultSignalImage
    ? autoSignalCardUrl
    : snapshotUrl.trim();

  const pipsSummary = useMemo(
    () =>
      calculateTradePipsSummary(
        previewSymbol,
        side,
        entryPrice,
        stopLoss,
        tp1,
        tp2
      ),
    [previewSymbol, side, entryPrice, stopLoss, tp1, tp2]
  );

  useEffect(() => {
    if (!profitPipsTouched) {
      setAutoProfitPipsInput(String(pipsSummary.suggestedProfitAlertPips));
    }
  }, [pipsSummary.suggestedProfitAlertPips, profitPipsTouched]);

  useEffect(() => {
    if (!nearBufferTouched) {
      setAutoNearTpBufferInput(String(pipsSummary.suggestedNearTpBufferPips));
    }
  }, [pipsSummary.suggestedNearTpBufferPips, nearBufferTouched]);

  const parsedProfitPips = parseFloat(autoProfitPipsInput);
  const parsedNearBufferPips = parseFloat(autoNearTpBufferInput);

  const profitTriggerPrice = useMemo(() => {
    if (!Number.isFinite(parsedProfitPips) || parsedProfitPips <= 0) return null;
    return computePriceAtPipOffset(previewSymbol, side, entryPrice, parsedProfitPips);
  }, [previewSymbol, side, entryPrice, parsedProfitPips]);

  const nearTp1TriggerPrice = useMemo(() => {
    if (
      pipsSummary.tp1Pips === null ||
      !Number.isFinite(parsedNearBufferPips) ||
      parsedNearBufferPips <= 0 ||
      pipsSummary.tp1Pips <= parsedNearBufferPips
    ) {
      return null;
    }
    return computePriceAtPipOffset(
      previewSymbol,
      side,
      entryPrice,
      pipsSummary.tp1Pips - parsedNearBufferPips
    );
  }, [previewSymbol, side, entryPrice, pipsSummary.tp1Pips, parsedNearBufferPips]);

  const nearTp2TriggerPrice = useMemo(() => {
    if (
      pipsSummary.tp2Pips === null ||
      !Number.isFinite(parsedNearBufferPips) ||
      parsedNearBufferPips <= 0 ||
      pipsSummary.tp2Pips <= parsedNearBufferPips
    ) {
      return null;
    }
    return computePriceAtPipOffset(
      previewSymbol,
      side,
      entryPrice,
      pipsSummary.tp2Pips - parsedNearBufferPips
    );
  }, [previewSymbol, side, entryPrice, pipsSummary.tp2Pips, parsedNearBufferPips]);

  const originUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://fbmforex.app';
  const telegramPreviewText = showTelegramPreview
    ? buildFormattedTradeAlert({
        symbol: previewSymbol,
        side,
        orderType,
        timeframe,
        status: 'ACTIVE',
        eventKind: 'NEW_TRADE',
        entryPrice: entryPrice.trim() || 'TBD',
        stopLoss: stopLoss.trim() || 'TBD',
        tp1: tp1.trim() || undefined,
        tp2: tp2.trim() || undefined,
        riskPct: riskOff ? 'Off' : riskPct.trim() || 'Off',
        notes: notes.trim() || undefined,
        isVip,
        revealVipLevels: isVip || targetChannel === 'VIP_ONLY' || targetChannel === 'BOTH',
        includeLinks,
        tradesUrl: `${originUrl}/#trades`,
        liveChatUrl: `${originUrl}/#live-chat`,
      }).plainText
    : '';

  const telegramFreeTeaserPreview =
    showTelegramPreview && isVip && targetChannel !== 'VIP_ONLY'
      ? buildFormattedTradeAlert({
          symbol: previewSymbol,
          side,
          orderType,
          timeframe,
          status: 'ACTIVE',
          eventKind: 'NEW_TRADE',
          entryPrice: entryPrice.trim() || 'TBD',
          stopLoss: stopLoss.trim() || 'TBD',
          tp1: tp1.trim() || undefined,
          tp2: tp2.trim() || undefined,
          riskPct: riskOff ? 'Off' : riskPct.trim() || 'Off',
          notes: notes.trim() || undefined,
          isVip: true,
          revealVipLevels: false,
          includeLinks,
          tradesUrl: `${originUrl}/#trades`,
          liveChatUrl: `${originUrl}/#live-chat`,
        }).plainText
      : '';

  const rrTargets23 = computeRiskRewardTargets(
    previewSymbol,
    side,
    entryPrice,
    stopLoss,
    2,
    3
  );
  const rrTargets1525 = computeRiskRewardTargets(
    previewSymbol,
    side,
    entryPrice,
    stopLoss,
    1.5,
    2.5
  );

  const positionSizeResult = useMemo(() => {
    const bal = parseFloat(accountBalanceInput);
    const rPct = parseFloat(riskPercentInput);
    return calculatePositionSizing(
      previewSymbol,
      entryPrice,
      stopLoss,
      tp1,
      bal,
      rPct
    );
  }, [previewSymbol, entryPrice, stopLoss, tp1, accountBalanceInput, riskPercentInput]);

  if (!isOpen) return null;
  const pairPlaceholders = previewSymbol.includes('XAU')
    ? { entry: '2645.50', sl: '2638.00' }
    : previewSymbol.includes('BTC')
    ? { entry: '96500.00', sl: '95400.00' }
    : previewSymbol.includes('JPY')
    ? { entry: '153.400', sl: '153.050' }
    : { entry: '1.08450', sl: '1.08150' };

  const applyQuickPairPreset = (preset: {
    symbol: string;
    timeframe: Timeframe;
    risk: string;
  }) => {
    setSymbol(preset.symbol);
    setTimeframe(preset.timeframe);
    setRiskOff(false);
    setRiskPct(preset.risk);
  };

  const handleSideChange = (nextSide: OrderSide) => {
    setSide(nextSide);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setUploadingChart(true);
    try {
      const url = onUploadChartImage
        ? await onUploadChartImage(file, 'before')
        : await uploadChartImageToStorage(file, 'before');
      setSnapshotUrl(url);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to upload chart image.'
      );
    } finally {
      setUploadingChart(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalSymbol = (
      symbol === 'CUSTOM' ? customSymbol.trim().toUpperCase() : symbol
    ).slice(0, 20);
    const cleanTp1 = tp1.trim().slice(0, 24);
    const cleanTp2 = tp2.trim().slice(0, 24);

    if (
      finalSymbol.length < 2 ||
      !entryPrice.trim() ||
      !stopLoss.trim() ||
      (!cleanTp1 && !cleanTp2)
    ) {
      setError('Symbol, Entry, Stop Loss, and at least TP1 or TP2 are required.');
      return;
    }

    const cleanSnapshot = (
      isUsingDefaultSignalImage
        ? getDefaultSignalImage(side, finalSymbol, orderType)
        : snapshotUrl.trim()
    ).slice(0, 500);
    if (
      !isSafeTradeImageUrl(cleanSnapshot) &&
      !/^http:\/\//i.test(cleanSnapshot)
    ) {
      setError('Chart image URL must start with https:// or use the default signal card.');
      return;
    }

    const finalRisk = riskOff
      ? 'Off'
      : (riskPct.trim() || 'Off').slice(0, 16);

    const execDescriptor =
      orderType === 'LIMIT'
        ? `${side.toLowerCase()} limit`
        : side.toLowerCase();

    const cleanProfitPips =
      autoProfitAlertEnabled && Number.isFinite(parsedProfitPips) && parsedProfitPips > 0
        ? Number(parsedProfitPips.toFixed(1))
        : undefined;
    if (autoProfitAlertEnabled && cleanProfitPips === undefined) {
      setError('Enter a valid positive pip milestone for the Running in Profit alert.');
      return;
    }
    const cleanNearBuffer =
      (autoNearTp1Enabled || autoNearTp2Enabled) &&
      Number.isFinite(parsedNearBufferPips) &&
      parsedNearBufferPips > 0
        ? Number(parsedNearBufferPips.toFixed(1))
        : undefined;

    setError(null);
    setSubmitting(true);
    try {
      await onShare({
        symbol: finalSymbol,
        side,
        orderType,
        timeframe,
        setupType,
        entryPrice: entryPrice.trim().slice(0, 24),
        stopLoss: stopLoss.trim().slice(0, 24),
        ...(cleanTp1 ? { tp1: cleanTp1 } : {}),
        ...(cleanTp2 ? { tp2: cleanTp2 } : {}),
        riskPct: finalRisk,
        notes: (
          notes.trim() ||
          `${timeframe} ${execDescriptor} setup on ${finalSymbol} with invalidation at ${stopLoss.trim()}.`
        ).slice(0, 1000),
        snapshotUrl: cleanSnapshot,
        isVip,
        dispatchAlerts,
        autoTriggerAlerts,
        autoProfitAlertEnabled: Boolean(cleanProfitPips),
        ...(cleanProfitPips !== undefined ? { autoProfitPips: cleanProfitPips } : {}),
        autoProfitMoveSlBe: Boolean(cleanProfitPips && autoProfitMoveSlBe),
        autoTp1MoveSlBe,
        autoNearTp1Enabled: Boolean(cleanTp1 && autoNearTp1Enabled),
        autoNearTp2Enabled: Boolean(cleanTp2 && autoNearTp2Enabled),
        ...(cleanNearBuffer !== undefined ? { autoNearTpBufferPips: cleanNearBuffer } : {}),
        includeLinks,
        targetChannel,
      });

      setEntryPrice('');
      setStopLoss('');
      setTp1('');
      setTp2('');
      setNotes('');
      setSnapshotUrl('');
      setIsVip(false);
      setTargetChannel('AUTO');
      setAutoTriggerAlerts(true);
      setAutoProfitAlertEnabled(true);
      setAutoProfitPipsInput('30');
      setProfitPipsTouched(false);
      setAutoProfitMoveSlBe(false);
      setAutoNearTp1Enabled(true);
      setAutoNearTp2Enabled(true);
      setAutoNearTpBufferInput('8');
      setNearBufferTouched(false);
      setIncludeLinks(false);
      setShowTelegramPreview(false);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not publish trade setup.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fbm-backdrop fbm-admin-dialog fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-trade-title"
    >
      <div className="fbm-modal-panel fbm-admin-dialog-panel flex max-h-[94vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-text)] shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--color-border)] px-5 py-4">
          <div>
            <h2
              id="share-trade-title"
              className="text-base font-semibold tracking-tight text-[var(--color-text)]"
            >
              Share Trade Setup
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-muted)]">
              Define levels, access, and alert behavior.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-md p-2 text-[var(--color-muted)] transition-colors hover:bg-[var(--color-surface-elevated)] hover:text-[var(--color-text)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6"
        >
          {/* One-Tap Top Pair Presets */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-muted)]">
              Quick Pair Presets
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { symbol: 'XAU/USD', timeframe: '1H', risk: '1.0%' },
                  { symbol: 'EUR/USD', timeframe: '15m', risk: '1.0%' },
                  { symbol: 'BTC/USD', timeframe: '4H', risk: '0.5%' },
                ] as Array<{ symbol: string; timeframe: Timeframe; risk: string }>
              ).map((preset) => {
                const isActive = symbol === preset.symbol;
                return (
                  <button
                    key={preset.symbol}
                    type="button"
                    onClick={() => applyQuickPairPreset(preset)}
                    className={`px-2.5 py-1 text-[11px] font-mono font-semibold rounded border transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-[var(--color-surface-elevated)] border-[var(--color-accent)] text-[var(--color-text)]'
                        : 'bg-[var(--color-background)] border-[var(--color-border)] text-[var(--color-muted)] hover:text-[var(--color-text)]'
                    }`}
                  >
                    {preset.symbol} · {preset.timeframe}
                  </button>
                );
              })}
            </div>
          </div>

          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-muted)]">
            Market and levels
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs text-[var(--color-muted)] mb-1">Pair</label>
              <select
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2.5 text-sm text-[var(--color-text)] outline-none focus:border-[var(--color-accent)]"
              >
                {PRESET_SYMBOLS.map((sym) => (
                  <option key={sym} value={sym}>
                    {sym}
                  </option>
                ))}
                <option value="CUSTOM">Custom...</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--color-muted)]">Side</label>
              <div className="grid grid-cols-2 gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-1">
                {(['BUY', 'SELL'] as OrderSide[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => handleSideChange(d)}
                    className={`min-h-9 rounded text-sm font-semibold transition-colors ${
                      side === d
                        ? d === 'BUY'
                          ? 'bg-[#047857] text-[var(--color-button-text)]'
                          : 'bg-[#B91C1C] text-[var(--color-button-text)]'
                        : 'text-[var(--color-muted)]'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--color-muted)]">
                Timeframe
              </label>
              <select
                value={timeframe}
                onChange={(e) => setTimeframe(e.target.value as Timeframe)}
                className="min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2.5 text-sm font-mono text-[var(--color-text)] outline-none focus:border-[var(--color-accent)]"
              >
                {(['5m', '15m', '1H', '4H', '1D'] as Timeframe[]).map((tf) => (
                  <option key={tf} value={tf}>
                    {tf}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {symbol === 'CUSTOM' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--color-muted)]">
                Custom Pair
              </label>
              <input
                type="text"
                maxLength={20}
                value={customSymbol}
                onChange={(e) => setCustomSymbol(e.target.value)}
                placeholder="e.g. EUR/GBP or US500"
                required
                className="min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2.5 text-sm text-[var(--color-text)] outline-none focus:border-[var(--color-accent)]"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--color-muted)]">
                  {orderType === 'LIMIT' ? 'Limit Entry' : 'Entry'}
                </label>
                <input
                  type="text"
                  maxLength={24}
                  value={entryPrice}
                  onChange={(e) => setEntryPrice(e.target.value)}
                  placeholder={pairPlaceholders.entry}
                  required
                  className="min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2.5 text-sm font-mono text-[var(--color-text)] outline-none focus:border-[var(--color-accent)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#EF4444]">
                  Stop Loss
                </label>
                <input
                  type="text"
                  maxLength={24}
                  value={stopLoss}
                  onChange={(e) => setStopLoss(e.target.value)}
                  placeholder={pairPlaceholders.sl}
                  required
                  className="min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2.5 text-sm font-mono text-[var(--color-text)] outline-none focus:border-[#EF4444]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#10B981]">
                  TP1
                </label>
                <input
                  type="text"
                  maxLength={24}
                  value={tp1}
                  onChange={(e) => setTp1(e.target.value)}
                  placeholder="Optional"
                  className="min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2.5 text-sm font-mono text-[var(--color-text)] outline-none focus:border-[#10B981]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#10B981]">
                  TP2
                </label>
                <input
                  type="text"
                  maxLength={24}
                  value={tp2}
                  onChange={(e) => setTp2(e.target.value)}
                  placeholder="Optional"
                  className="min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2.5 text-sm font-mono text-[var(--color-text)] outline-none focus:border-[#10B981]"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[var(--color-muted)]">
                {rrTargets23
                  ? `SL distance: ${rrTargets23.stopDistanceLabel} · Auto-fill targets:`
                  : 'Fill TP1, TP2, or both. Enter Entry & SL to auto-calculate R:R.'}
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!rrTargets1525}
                  onClick={() => {
                    if (!rrTargets1525) return;
                    setTp1(rrTargets1525.tp1);
                    setTp2(rrTargets1525.tp2);
                  }}
                  className="px-2 py-0.5 text-[11px] font-mono bg-[var(--color-background)] hover:bg-[var(--color-surface-elevated)] disabled:opacity-40 border border-[var(--color-border-strong)] text-[#34D399] rounded cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                >
                  1:1.5 &amp; 1:2.5
                </button>
                <button
                  type="button"
                  disabled={!rrTargets23}
                  onClick={() => {
                    if (!rrTargets23) return;
                    setTp1(rrTargets23.tp1);
                    setTp2(rrTargets23.tp2);
                  }}
                  className="px-2 py-0.5 text-[11px] font-mono bg-[var(--color-background)] hover:bg-[var(--color-surface-elevated)] disabled:opacity-40 border border-[var(--color-border-strong)] text-[#34D399] rounded cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                >
                  1:2 &amp; 1:3
                </button>
              </div>
            </div>

            {/* Live Pips Auto-Calculator Strip */}
            {(pipsSummary.stopPips !== null ||
              pipsSummary.tp1Pips !== null ||
              pipsSummary.tp2Pips !== null) && (
              <div className="grid grid-cols-3 gap-2 p-2 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-md text-[11px] font-mono tabular-nums">
                <div>
                  <span className="text-[var(--color-muted)]">SL Risk: </span>
                  <span className="text-[#EF4444] font-semibold">
                    {pipsSummary.stopPips !== null
                      ? `${pipsSummary.stopPips.toFixed(1)} ${pipsSummary.unitSuffix}`
                      : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--color-muted)]">TP1: </span>
                  <span className="text-[#10B981] font-semibold">
                    {pipsSummary.tp1Pips !== null
                      ? `+${pipsSummary.tp1Pips.toFixed(1)} ${pipsSummary.unitSuffix}${
                          pipsSummary.tp1Rr ? ` (1:${pipsSummary.tp1Rr.toFixed(1)})` : ''
                        }`
                      : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--color-muted)]">TP2: </span>
                  <span className="text-[#10B981] font-semibold">
                    {pipsSummary.tp2Pips !== null
                      ? `+${pipsSummary.tp2Pips.toFixed(1)} ${pipsSummary.unitSuffix}${
                          pipsSummary.tp2Rr ? ` (1:${pipsSummary.tp2Rr.toFixed(1)})` : ''
                        }`
                      : '—'}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs text-[var(--color-muted)] mb-1">
              Notes (optional)
            </label>
            <textarea
              rows={2}
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Quick setup note or management plan..."
              className="w-full resize-none rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2.5 text-sm text-[var(--color-text)] placeholder:text-[var(--color-muted)] outline-none focus:border-[var(--color-accent)]"
            />
          </div>

          {/* Order Type quick selector */}
          <div>
            <label className="block text-[11px] text-[var(--color-muted)] mb-1">
              Execution type
            </label>
            <div className="grid grid-cols-3 gap-1 bg-[var(--color-background)] p-1 rounded-md border border-[var(--color-border)]">
              {(
                [
                  { id: 'OFF', label: 'Standard' },
                  { id: 'MARKET', label: 'Market Execution' },
                  {
                    id: 'LIMIT',
                    label: `${side === 'BUY' ? 'Buy' : 'Sell'} Limit`,
                  },
                ] as { id: OrderType; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setOrderType(opt.id)}
                  className={`min-h-9 rounded px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    orderType === opt.id
                      ? opt.id === 'LIMIT'
                        ? 'bg-[var(--color-accent)] text-[var(--color-button-text)]'
                        : 'bg-[var(--color-surface-elevated)] text-[var(--color-text)]'
                      : 'text-[var(--color-muted)] hover:text-[var(--color-text)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Attached Signal Card Preview + Optional Custom Chart */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={activeSignalPreview}
                alt={`${previewSymbol} ${side} ${orderType} signal card`}
                className="w-20 h-11 object-cover rounded border border-[var(--color-border-strong)] shrink-0"
              />
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--color-text)] truncate">
                  {isUsingDefaultSignalImage
                    ? `${previewSymbol} · ${
                        orderType === 'LIMIT'
                          ? `${side} LIMIT`
                          : orderType === 'MARKET'
                          ? `${side} MARKET`
                          : side
                      } Card`
                    : 'Custom Chart Image attached'}
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <label className="inline-flex items-center gap-1 text-[11px] text-[var(--color-accent)] hover:text-[var(--color-text)] cursor-pointer">
                    <Upload className="w-3 h-3" aria-hidden="true" />
                    {uploadingChart ? 'Uploading...' : 'Replace image'}
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingChart}
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                  {!isUsingDefaultSignalImage && (
                    <button
                      type="button"
                      onClick={() => setSnapshotUrl('')}
                      className="inline-flex items-center gap-1 text-[11px] text-[var(--color-muted)] hover:text-[var(--color-text)] cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      Use Auto Card
                    </button>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              aria-expanded={showMoreOptions}
              aria-controls="share-trade-setup-options"
              onClick={() => setShowMoreOptions((v) => !v)}
              className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-medium text-[var(--color-accent)] transition-colors hover:bg-[var(--color-surface-elevated)]"
            >
              Setup details
              {showMoreOptions ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          </div>

          {showMoreOptions && (
            <div
              id="share-trade-setup-options"
              className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-[var(--color-muted)] mb-1">
                    Setup Type
                  </label>
                  <div className="flex items-center gap-1">
                    <select
                      value={setupType}
                      onChange={(e) => {
                        const next = e.target.value as SetupType;
                        setSetupType(next);
                        if (next !== 'Off') setLastSetupType(next);
                      }}
                      className={`flex-1 bg-[var(--color-background)] border border-[var(--color-border)] rounded px-2.5 py-1.5 text-xs outline-none ${
                        setupType === 'Off' ? 'text-[var(--color-muted)]' : 'text-[var(--color-text)]'
                      }`}
                    >
                      <option value="Off">Off</option>
                      <option value="High Conviction">High Conviction</option>
                      <option value="Swing Setup">Swing Setup</option>
                      <option value="Intraday Scalp">Intraday Scalp</option>
                      <option value="Breakout">Breakout</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        setSetupType((prev) =>
                          prev === 'Off' ? lastSetupType : 'Off'
                        )
                      }
                      className={`px-2.5 py-1.5 text-[11px] font-semibold rounded border cursor-pointer ${
                        setupType === 'Off'
                          ? 'bg-[var(--color-surface-elevated)] border-[var(--color-accent)] text-[var(--color-text)]'
                          : 'bg-[var(--color-background)] border-[var(--color-border)] text-[var(--color-muted)] hover:text-[var(--color-text)]'
                      }`}
                    >
                      Off
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--color-muted)] mb-1">
                    Suggested Risk
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      maxLength={16}
                      disabled={riskOff}
                      value={riskOff ? 'Off' : riskPct}
                      onChange={(e) => setRiskPct(e.target.value)}
                      placeholder="1.0%"
                      className={`flex-1 bg-[var(--color-background)] border border-[var(--color-border)] rounded px-2.5 py-1.5 text-xs font-mono outline-none ${
                        riskOff ? 'text-[var(--color-muted)] opacity-70' : 'text-[var(--color-text)]'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (riskOff) {
                          setRiskOff(false);
                          if (!riskPct.trim() || riskPct.trim() === 'Off') {
                            setRiskPct('1.0%');
                          }
                        } else {
                          setRiskOff(true);
                        }
                      }}
                      className={`px-2.5 py-1.5 text-[11px] font-semibold rounded border cursor-pointer ${
                        riskOff
                          ? 'bg-[var(--color-surface-elevated)] border-[var(--color-accent)] text-[var(--color-text)]'
                          : 'bg-[var(--color-background)] border-[var(--color-border)] text-[var(--color-muted)] hover:text-[var(--color-text)]'
                      }`}
                    >
                      Off
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-[var(--color-muted)] mb-1">
                  Custom Chart URL (optional)
                </label>
                <input
                  type="text"
                  maxLength={500}
                  value={isUsingDefaultSignalImage ? '' : snapshotUrl}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSnapshotUrl(val);
                  }}
                  placeholder="https://..."
                  className="w-full bg-[var(--color-background)] border border-[var(--color-border)] rounded px-2.5 py-1.5 text-xs text-[var(--color-text)] placeholder:text-[var(--color-muted)] outline-none"
                />
              </div>
            </div>
          )}

          {/* VIP Gating & Alert Broadcast Toggles */}
          <div className="space-y-2 border-y border-[var(--color-border)] py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-muted)]">
              Publishing
            </p>
            <div className="flex flex-wrap gap-x-6 gap-y-3">
              <label className="flex min-h-10 items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isVip}
                  onChange={(e) => setIsVip(e.target.checked)}
                  className="accent-[var(--color-accent)]"
                />
                <span className="text-xs font-semibold text-[var(--color-text)] flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#F59E0B]" aria-hidden="true" />
                  VIP Only
                </span>
              </label>

              <label className="flex min-h-10 items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={dispatchAlerts}
                  onChange={(e) => setDispatchAlerts(e.target.checked)}
                  className="accent-[var(--color-accent)]"
                />
                <span className="text-xs font-semibold text-[var(--color-text)] flex items-center gap-1.5">
                  <Send className="w-3.5 h-3.5 text-[var(--color-accent)]" aria-hidden="true" />
                  Send Telegram Alert
                </span>
              </label>
            </div>
          </div>

          <details className="group rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-lg px-4 py-3.5 hover:bg-[var(--color-surface-elevated)]">
              <span className="flex min-w-0 items-center gap-2.5">
                <Zap className="h-4 w-4 shrink-0 text-[#F59E0B]" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-[var(--color-text)]">
                    Advanced automation
                  </span>
                  <span className="mt-0.5 block text-xs text-[var(--color-muted)]">
                    Trade alerts, Telegram delivery, and position sizing
                  </span>
                </span>
              </span>
              <ChevronDown
                className="h-4 w-4 shrink-0 text-[var(--color-muted)] transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="space-y-5 border-t border-[var(--color-border)] px-4 py-4 sm:px-5">
          {/* Live Auto-Alerts & Pip Milestones */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--color-text)] flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-[#F59E0B]" aria-hidden="true" />
                Live Auto-Alerts &amp; Pip Milestones
              </span>
              <span className="text-[10px] text-[var(--color-muted)]">
                {orderType === 'LIMIT'
                  ? 'Limit Order: Alerts when active, then targets'
                  : 'Market Execution: Tracks live price automatically'}
              </span>
            </div>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoTriggerAlerts}
                onChange={(e) => setAutoTriggerAlerts(e.target.checked)}
                className="mt-0.5 accent-[#F59E0B]"
              />
              <span className="text-xs text-[var(--color-text)]">
                {orderType === 'LIMIT' ? (
                  <>
                    Auto-Alert when <strong className="text-[var(--color-text)]">Limit Order is Active</strong>, plus{' '}
                    <strong className="text-[var(--color-text)]">TP1 / TP2 / SL</strong>
                  </>
                ) : (
                  <>
                    Auto-Alert on <strong className="text-[var(--color-text)]">TP1 Hit / TP2 Hit / SL Hit</strong>
                  </>
                )}
              </span>
            </label>

            {/* Running in Profit Auto-Alert + Pip Auto-Calculator */}
            <div className="pt-2 border-t border-[var(--color-border)] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoProfitAlertEnabled}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setAutoProfitAlertEnabled(next);
                      if (next && (!autoProfitPipsInput || Number(autoProfitPipsInput) <= 0)) {
                        setProfitPipsTouched(false);
                        setAutoProfitPipsInput(String(pipsSummary.suggestedProfitAlertPips));
                      }
                    }}
                    className="accent-[#10B981]"
                  />
                  <span className="text-xs text-[#10B981] font-medium">
                    Alert &ldquo;Running in Profit&rdquo; at
                  </span>
                </label>

                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={autoProfitPipsInput}
                    onChange={(e) => {
                      setProfitPipsTouched(true);
                      setAutoProfitPipsInput(e.target.value);
                    }}
                    aria-label="Running in profit pip milestone"
                    className="w-16 bg-[var(--color-background)] border border-[var(--color-border-strong)] rounded px-2 py-1 text-xs font-mono tabular-nums text-[var(--color-text)] outline-none"
                  />
                  <span className="text-[11px] font-mono text-[var(--color-muted)]">
                    {pipsSummary.unitSuffix}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setProfitPipsTouched(false);
                      setAutoProfitPipsInput(String(pipsSummary.suggestedProfitAlertPips));
                    }}
                    className="px-2 py-1 text-[10px] font-mono bg-[var(--color-background)] hover:bg-[var(--color-surface-elevated)] border border-[var(--color-border-strong)] text-[#34D399] rounded cursor-pointer whitespace-nowrap"
                  >
                    Auto ({pipsSummary.suggestedProfitAlertPips}
                    {pipsSummary.unitSuffix === 'pts' ? 'pts' : 'p'})
                  </button>
                </div>
              </div>

              <div className="pl-5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <label className="flex items-center gap-2 text-[var(--color-text)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoTp1MoveSlBe}
                    onChange={(e) => setAutoTp1MoveSlBe(e.target.checked)}
                    className="accent-[#10B981]"
                  />
                  <span>Move SL to Breakeven on TP1</span>
                </label>
              </div>

              {(autoProfitAlertEnabled || profitTriggerPrice) && (
                <div className="pl-5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <label className="flex items-center gap-2 text-[var(--color-text)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoProfitMoveSlBe}
                      onChange={(e) => setAutoProfitMoveSlBe(e.target.checked)}
                      className="accent-[#10B981]"
                    />
                    <span>Also move SL to Breakeven when reached</span>
                  </label>
                  {profitTriggerPrice && (
                    <span className="font-mono tabular-nums text-[#34D399]">
                      Trigger @ {profitTriggerPrice}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Near-TP1 / Near-TP2 Proximity Auto-Alerts */}
            <div className="pt-2 border-t border-[var(--color-border)] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoNearTp1Enabled}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setAutoNearTp1Enabled(next);
                        if (next && (!autoNearTpBufferInput || Number(autoNearTpBufferInput) <= 0)) {
                          setNearBufferTouched(false);
                          setAutoNearTpBufferInput(String(pipsSummary.suggestedNearTpBufferPips));
                        }
                      }}
                      className="accent-[#F59E0B]"
                    />
                    <span className="text-xs text-[var(--color-text)]">
                      Few pips to <strong className="text-[var(--color-text)]">TP1</strong>
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoNearTp2Enabled}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setAutoNearTp2Enabled(next);
                        if (next && (!autoNearTpBufferInput || Number(autoNearTpBufferInput) <= 0)) {
                          setNearBufferTouched(false);
                          setAutoNearTpBufferInput(String(pipsSummary.suggestedNearTpBufferPips));
                        }
                      }}
                      className="accent-[#F59E0B]"
                    />
                    <span className="text-xs text-[var(--color-text)]">
                      Few pips to <strong className="text-[var(--color-text)]">TP2</strong>
                    </span>
                  </label>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-[var(--color-muted)]">Within</span>
                  <input
                    type="number"
                    min={1}
                    step={0.5}
                    value={autoNearTpBufferInput}
                    onChange={(e) => {
                      setNearBufferTouched(true);
                      setAutoNearTpBufferInput(e.target.value);
                    }}
                    aria-label="Near TP pip buffer"
                    className="w-14 bg-[var(--color-background)] border border-[var(--color-border-strong)] rounded px-2 py-1 text-xs font-mono tabular-nums text-[var(--color-text)] outline-none"
                  />
                  <span className="text-[11px] font-mono text-[var(--color-muted)]">
                    {pipsSummary.unitSuffix}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setNearBufferTouched(false);
                      setAutoNearTpBufferInput(String(pipsSummary.suggestedNearTpBufferPips));
                    }}
                    className="px-2 py-1 text-[10px] font-mono bg-[var(--color-background)] hover:bg-[var(--color-surface-elevated)] border border-[var(--color-border-strong)] text-[#F59E0B] rounded cursor-pointer whitespace-nowrap"
                  >
                    Auto ({pipsSummary.suggestedNearTpBufferPips}
                    {pipsSummary.unitSuffix === 'pts' ? 'pts' : 'p'})
                  </button>
                </div>
              </div>

              {(nearTp1TriggerPrice || nearTp2TriggerPrice) && (
                <div className="pl-1 flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-[var(--color-muted)]">
                  {nearTp1TriggerPrice && (
                    <span>
                      Near TP1 @ <strong className="text-[#F59E0B]">{nearTp1TriggerPrice}</strong>
                    </span>
                  )}
                  {nearTp2TriggerPrice && (
                    <span>
                      Near TP2 @ <strong className="text-[#F59E0B]">{nearTp2TriggerPrice}</strong>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {dispatchAlerts && (
            <div className="space-y-2.5">
              {(isVip || vipTelegramConfigured) && (
                <div className="px-3 py-2.5 border border-[var(--color-border)] bg-[var(--color-surface)] rounded-md space-y-2">
                  {isVip ? (
                    <>
                      <label className="flex items-center justify-between gap-2 cursor-pointer">
                        <span className="text-xs font-semibold text-[var(--color-text)]">
                          Share to VIP Telegram Channel Only (Skip Free Teaser)
                        </span>
                        <input
                          type="checkbox"
                          checked={targetChannel === 'VIP_ONLY'}
                          onChange={(e) =>
                            setTargetChannel(e.target.checked ? 'VIP_ONLY' : 'AUTO')
                          }
                          className="accent-[#F59E0B]"
                        />
                      </label>
                      <p className="text-[11px] text-[#F59E0B]">
                        {targetChannel === 'VIP_ONLY'
                          ? 'Unlocked Entry, SL & TP levels will ONLY be posted to your VIP Telegram channel. Free Telegram gets nothing.'
                          : vipTelegramConfigured
                          ? 'Unlocked Entry, SL & TP levels go to your VIP Telegram channel; a locked website teaser goes to Free Telegram.'
                          : 'Set TELEGRAM_VIP_CHAT_ID in Secrets to post unlocked VIP levels separately from Free teasers.'}
                      </p>
                    </>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--color-text)]">
                        Telegram Channel Target
                      </span>
                      <select
                        value={targetChannel}
                        onChange={(e) =>
                          setTargetChannel(e.target.value as TelegramTargetChannel)
                        }
                        className="bg-[var(--color-background)] border border-[var(--color-border-strong)] rounded px-2.5 py-1 text-xs text-[var(--color-text)] outline-none"
                      >
                        <option value="AUTO">Free Channel Only</option>
                        <option value="VIP_ONLY">VIP Channel Only (Unlocked)</option>
                        <option value="BOTH">Both Free &amp; VIP Channels</option>
                      </select>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border border-[var(--color-border)] bg-[var(--color-surface)] rounded-md">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeLinks}
                    onChange={(e) => setIncludeLinks(e.target.checked)}
                    className="accent-[var(--color-accent)]"
                  />
                  <span className="text-xs text-[var(--color-text)]">
                    Include website &amp; Live Q&amp;A links (optional)
                  </span>
                </label>

                <button
                  type="button"
                  onClick={() => setShowTelegramPreview((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-accent)] hover:text-[var(--color-text)] cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  {showTelegramPreview ? 'Hide Preview' : 'Preview Telegram'}
                </button>
              </div>

              {showTelegramPreview && (
                <div className="p-3 bg-[var(--color-background)] border border-[var(--color-border-strong)] rounded-md space-y-2.5">
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-[#F59E0B]">
                      {isVip || targetChannel === 'VIP_ONLY' || targetChannel === 'BOTH'
                        ? 'VIP Telegram Channel Preview (Unlocked Levels)'
                        : 'Telegram Channel Preview'}
                    </div>
                    <pre className="text-[11px] font-mono text-[var(--color-text)] whitespace-pre-wrap leading-relaxed">
                      {telegramPreviewText}
                    </pre>
                  </div>
                  {telegramFreeTeaserPreview && (
                    <div className="pt-2 border-t border-[var(--color-border)] space-y-1">
                      <div className="text-[11px] font-semibold text-[var(--color-accent)]">
                        Free Telegram Channel Preview (Locked Teaser)
                      </div>
                      <pre className="text-[11px] font-mono text-[var(--color-muted)] whitespace-pre-wrap leading-relaxed">
                        {telegramFreeTeaserPreview}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Exness Position Sizing & Pip Calculator Widget */}
          <div className="border border-[var(--color-border)] bg-[var(--color-surface)] rounded-md p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--color-text)] flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse" />
                Exness Lot &amp; Pip Calculator
              </span>
              <button
                type="button"
                onClick={() => setShowPositionCalculator((v) => !v)}
                className="text-[11px] font-medium text-[var(--color-accent)] hover:text-[var(--color-text)] cursor-pointer"
              >
                {showPositionCalculator ? 'Hide Calculator' : 'Show Pip & Lot Calculator'}
              </button>
            </div>

            {showPositionCalculator && (
              <div className="space-y-3 pt-2 border-t border-[var(--color-border)] text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="text-[var(--color-muted)] text-[11px]">Account Balance ($)</span>
                    <input
                      type="number"
                      min={100}
                      step={100}
                      value={accountBalanceInput}
                      onChange={(e) => setAccountBalanceInput(e.target.value)}
                      className="w-full bg-[var(--color-background)] border border-[var(--color-border)] focus:border-[var(--color-accent)] rounded px-2.5 py-1.5 text-[var(--color-text)] font-mono tabular-nums outline-none"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[var(--color-muted)] text-[11px]">Risk Limit (%)</span>
                    <input
                      type="number"
                      min={0.1}
                      max={10}
                      step={0.1}
                      value={riskPercentInput}
                      onChange={(e) => setRiskPercentInput(e.target.value)}
                      className="w-full bg-[var(--color-background)] border border-[var(--color-border)] focus:border-[var(--color-accent)] rounded px-2.5 py-1.5 text-[var(--color-text)] font-mono tabular-nums outline-none"
                    />
                  </label>
                </div>

                {positionSizeResult ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-[var(--color-background)] border border-[var(--color-border)] rounded-md p-3 font-mono text-center">
                    <div className="bg-[var(--color-surface-elevated)] p-2 rounded border border-[var(--color-border)]">
                      <div className="text-[10px] text-[var(--color-muted)] uppercase tracking-wider">Pip Distance</div>
                      <div className="text-[#34D399] font-bold text-sm mt-0.5">
                        {positionSizeResult.stopPips.toFixed(1)} <span className="text-[10px] text-[var(--color-muted)]">{positionSizeResult.pipUnitLabel}</span>
                      </div>
                    </div>
                    <div className="bg-[var(--color-surface-elevated)] p-2 rounded border border-[var(--color-border)]">
                      <div className="text-[10px] text-[var(--color-muted)] uppercase tracking-wider">Risk Amount</div>
                      <div className="text-[var(--color-text)] font-semibold text-sm mt-0.5">
                        ${positionSizeResult.riskAmount.toFixed(0)}
                      </div>
                    </div>
                    <div className="bg-[var(--color-surface-elevated)] p-2 rounded border border-[var(--color-border)]">
                      <div className="text-[10px] text-[var(--color-muted)] uppercase tracking-wider">Exness Lot Size</div>
                      <div className="text-[#10B981] font-extrabold text-sm mt-0.5">
                        {positionSizeResult.recommendedLots.toFixed(2)}{' '}
                        <span className="text-[10px] font-normal text-[var(--color-muted)]">{positionSizeResult.unitLabel}</span>
                      </div>
                    </div>
                    <div className="bg-[var(--color-surface-elevated)] p-2 rounded border border-[var(--color-border)]">
                      <div className="text-[10px] text-[var(--color-muted)] uppercase tracking-wider">TP1 Profit / R:R</div>
                      <div className="text-[var(--color-accent)] font-semibold text-xs mt-0.5">
                        {positionSizeResult.projectedTp1Profit !== null
                          ? `+$${positionSizeResult.projectedTp1Profit.toFixed(0)}${positionSizeResult.rrRatio ? ` (${positionSizeResult.rrRatio.toFixed(1)}R)` : ''}`
                          : '—'}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-[var(--color-muted)] italic text-center py-2 bg-[var(--color-surface-elevated)] rounded border border-[var(--color-border)]">
                    Enter valid Entry and Stop Loss prices above to auto-calculate pips and Exness lot size.
                  </p>
                )}
              </div>
            )}
          </div>
            </div>
          </details>

          {error && <p className="text-xs text-[#EF4444]">{error}</p>}

          <div className="sticky bottom-0 z-10 -mx-4 flex items-center justify-between gap-3 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 sm:-mx-6 sm:px-6">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md px-4 py-2.5 text-sm font-medium text-[var(--color-muted)] transition-colors hover:bg-[var(--color-surface-elevated)] hover:text-[var(--color-text)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || uploadingChart}
              className="min-h-11 flex-1 rounded-md bg-[var(--color-accent)] px-5 py-2.5 text-sm font-semibold text-[var(--color-button-text)] transition-colors hover:bg-[var(--color-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? 'Publishing...' : 'Publish Trade'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
