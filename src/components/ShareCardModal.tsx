import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Download, Image as ImageIcon, X } from 'lucide-react';
import { SharedTrade } from '../types/trading';
import { type LiveTradeMetrics } from '../utils/forexMath';
import {
  renderShareCardPng,
  ShareRecapCardData,
} from '../utils/shareCardCanvas';

interface ShareCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  trade?: SharedTrade | null;
  liveMetrics?: LiveTradeMetrics | null;
  recapData?: ShareRecapCardData | null;
  closedOutcomeHint?: 'FULL_TP_HIT' | 'TP2_HIT';
}

export const ShareCardModal: React.FC<ShareCardModalProps> = ({
  isOpen,
  onClose,
  trade,
  liveMetrics,
  recapData,
  closedOutcomeHint,
}) => {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pngBlob, setPngBlob] = useState<Blob | null>(null);
  const [rendering, setRendering] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const latestInputRef = useRef({
    trade,
    liveMetrics,
    recapData,
    closedOutcomeHint,
  });
  latestInputRef.current = {
    trade,
    liveMetrics,
    recapData,
    closedOutcomeHint,
  };

  // Serialize primitive fields so parent 1-second timer re-renders never cause modal flicker
  const renderKey = useMemo(() => {
    if (!isOpen) return '';
    if (trade) {
      return [
        'trade',
        trade.id,
        trade.symbol,
        trade.side,
        trade.orderType ?? '',
        trade.setupType ?? '',
        trade.timeframe,
        trade.entryPrice,
        trade.stopLoss,
        trade.tp1 ?? '',
        trade.tp2 ?? '',
        trade.riskPct,
        trade.status,
        trade.partialPips ?? '',
        trade.resultPips ?? '',
        trade.isVip ? '1' : '0',
        trade.isUnlocked ? '1' : '0',
        liveMetrics ? liveMetrics.formattedPrice : '',
        liveMetrics ? liveMetrics.floatingPips.toFixed(1) : '',
        liveMetrics ? (liveMetrics.isLimitPending ? '1' : '0') : '',
        liveMetrics ? liveMetrics.distanceToEntryPips.toFixed(1) : '',
        liveMetrics ? liveMetrics.unitSuffix : '',
        closedOutcomeHint ?? '',
      ].join('|');
    }
    if (recapData) {
      return [
        'recap',
        recapData.periodLabel,
        recapData.totalClosed,
        recapData.wins,
        recapData.losses,
        Number(recapData.winRatePct || 0).toFixed(2),
        Number(recapData.netPips || 0).toFixed(2),
        typeof recapData.profitFactor === 'number'
          ? recapData.profitFactor.toFixed(2)
          : '',
        typeof recapData.avgRr === 'number' ? recapData.avgRr.toFixed(2) : '',
        recapData.topPair ?? '',
        typeof recapData.topPairPips === 'number'
          ? recapData.topPairPips.toFixed(2)
          : '',
      ].join('|');
    }
    return '';
  }, [isOpen, trade, liveMetrics, recapData, closedOutcomeHint]);

  useEffect(() => {
    if (!renderKey) {
      setPreviewUrl(null);
      setPngBlob(null);
      setCopied(false);
      setError(null);
      setRendering(false);
      return;
    }

    let cancelled = false;
    setRendering(true);
    setCopied(false);
    setError(null);

    const {
      trade: currentTrade,
      liveMetrics: currentLiveMetrics,
      recapData: currentRecap,
      closedOutcomeHint: currentClosedOutcomeHint,
    } = latestInputRef.current;

    renderShareCardPng({
      trade: currentTrade,
      liveMetrics: currentLiveMetrics,
      recapData: currentRecap,
      closedOutcomeHint: currentClosedOutcomeHint,
    })
      .then((asset) => {
        if (!cancelled) {
          setPreviewUrl(asset.dataUrl);
          setPngBlob(asset.blob);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to render PNG card preview.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setRendering(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [renderKey]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || (!trade && !recapData)) return null;

  const handleDownloadPng = () => {
    if (!previewUrl) return;
    setError(null);
    const link = document.createElement('a');
    link.download = trade
      ? `fbm_forex_${trade.symbol.replace(/[^a-zA-Z0-9]/g, '')}_${trade.side}.png`
      : `fbm_forex_track_record.png`;
    link.href = previewUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleCopyImage = async () => {
    if (!pngBlob) return;
    setError(null);
    if (
      typeof ClipboardItem === 'undefined' ||
      !navigator.clipboard?.write
    ) {
      setError(
        'Clipboard image copy is unavailable in this browser. Use Download PNG instead.'
      );
      return;
    }
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': pngBlob }),
      ]);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      const inIframe =
        typeof window !== 'undefined' && window.self !== window.top;
      setError(
        inIframe
          ? 'Embedded preview tabs block clipboard image writes. Use Download PNG or open in a standalone tab.'
          : 'Clipboard write permission was denied. Use Download PNG instead.'
      );
    }
  };

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Shareable Trading Card Generator"
      onClick={onClose}
      className="fbm-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="fbm-modal-panel relative w-full max-w-2xl bg-[#0D1118] border border-[#1E2532] rounded-xl p-6 space-y-5 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#18202C] pb-4">
          <div className="flex items-center gap-2.5">
            <ImageIcon className="w-5 h-5 text-[#3B82F6]" aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold text-white">
                {trade ? 'Shareable Signal Card' : 'Performance Recap Card'}
              </h2>
              <p className="text-xs text-[#8B97A8]">
                High-resolution PNG ready for Telegram, X, or Discord.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-2 text-[#8B97A8] hover:text-white bg-[#131924] border border-[#1E2532] rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Exact PNG Preview Frame */}
        <div
          data-keep-dark="true"
          className="bg-[#090C11] border border-[#1E2532] rounded-xl p-4 flex items-center justify-center min-h-[260px]"
        >
          {previewUrl ? (
            <img
              src={previewUrl}
              alt={
                trade
                  ? `${trade.symbol} ${trade.side} shareable signal card`
                  : `${recapData?.periodLabel ?? 'Track record'} recap card`
              }
              className="w-full max-w-[600px] rounded-lg shadow-xl object-contain"
            />
          ) : rendering ? (
            <div className="text-xs font-mono text-[#8B97A8]">
              Rendering PNG card...
            </div>
          ) : (
            <div className="text-xs text-[#8B97A8]">
              Unable to generate preview.
            </div>
          )}
        </div>

        {error && (
          <p className="text-xs text-[#F59E0B] text-center" role="status">
            {error}
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            disabled={!previewUrl}
            onClick={handleDownloadPng}
            className="flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white rounded-lg cursor-pointer transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            Download PNG
          </button>
          <button
            type="button"
            disabled={!pngBlob}
            onClick={handleCopyImage}
            className="flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold bg-[#131924] hover:bg-[#1C2533] border border-[#1E2532] disabled:opacity-50 text-white rounded-lg cursor-pointer transition-colors whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 text-[#10B981]" aria-hidden="true" />
                Copied to Clipboard!
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 text-[#3B82F6]" aria-hidden="true" />
                Copy Image
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalNode, document.body)
    : modalNode;
};
