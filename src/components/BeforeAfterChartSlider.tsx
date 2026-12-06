import React, { useRef, useState } from 'react';
import { MoveHorizontal } from 'lucide-react';

interface BeforeAfterChartSliderProps {
  beforeUrl: string;
  afterUrl: string;
  beforeLabel: string;
  afterLabel: string;
  symbol: string;
}

export const BeforeAfterChartSlider: React.FC<BeforeAfterChartSliderProps> = ({
  beforeUrl,
  afterUrl,
  beforeLabel,
  afterLabel,
  symbol,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [splitPct, setSplitPct] = useState(50);
  const [dragging, setDragging] = useState(false);

  const updateFromClientX = (clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.max(4, Math.min(96, pct)));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragging) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors
      }
      setDragging(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSplitPct((p) => Math.max(4, p - 4));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSplitPct((p) => Math.min(96, p + 4));
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8B97A8]">
        <span>Drag handle or use arrow keys to compare setup vs. current price action</span>
        <span className="font-mono tabular-nums text-[#C5D0DF]">
          {Math.round(splitPct)}% After / {Math.round(100 - splitPct)}% Before
        </span>
      </div>

      <div
        ref={containerRef}
        data-keep-dark="true"
        role="slider"
        tabIndex={0}
        aria-label={`Before and after chart comparison for ${symbol}`}
        aria-valuemin={4}
        aria-valuemax={96}
        aria-valuenow={Math.round(splitPct)}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="relative w-full aspect-video border border-[#1E2532] bg-[#090C11] rounded-md overflow-hidden select-none touch-none cursor-ew-resize focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
      >
        {/* Base Layer: Before / Entry Setup */}
        <img
          src={beforeUrl}
          alt={`${symbol} ${beforeLabel}`}
          referrerPolicy="no-referrer"
          draggable={false}
          className="absolute inset-0 w-full h-full object-contain pointer-events-none"
        />

        {/* Top Clipped Layer: After / Running or Outcome */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            clipPath: `inset(0 ${100 - splitPct}% 0 0)`,
          }}
        >
          <img
            src={afterUrl}
            alt={`${symbol} ${afterLabel}`}
            referrerPolicy="no-referrer"
            draggable={false}
            className="w-full h-full object-contain bg-[#090C11]"
          />
        </div>

        {/* Corner Scrim Labels */}
        <div className="absolute top-3 left-3 px-2.5 py-1 rounded bg-black/75 border border-[#10B981]/30 text-[11px] font-semibold text-[#10B981] pointer-events-none">
          {afterLabel}
        </div>
        <div className="absolute top-3 right-3 px-2.5 py-1 rounded bg-black/75 border border-[#1E2532] text-[11px] font-semibold text-[#E6EDF5] pointer-events-none">
          {beforeLabel}
        </div>

        {/* Vertical Divider & Drag Handle */}
        <div
          className="absolute inset-y-0 w-0.5 bg-[#3B82F6] pointer-events-none"
          style={{ left: `${splitPct}%` }}
        >
          <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-8 h-8 rounded-md bg-[#0D1118] border border-[#3B82F6] flex items-center justify-center text-white shadow-lg">
            <MoveHorizontal className="w-4 h-4" aria-hidden="true" />
          </div>
        </div>
      </div>
    </div>
  );
};
