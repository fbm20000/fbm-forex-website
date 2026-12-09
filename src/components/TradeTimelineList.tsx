import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { TradeTimelineEvent, TradeTimelineKind } from '../types/trading';
import { isSafeTradeImageUrl } from '../utils/forexMath';

interface TradeTimelineListProps {
  events: TradeTimelineEvent[];
  loading?: boolean;
  onInspectImage?: (imageUrl: string) => void;
  emptyLabel?: string;
}

function formatKindLabel(kind: TradeTimelineKind): {
  label: string;
  color: string;
  dotColor: string;
} {
  switch (kind) {
    case 'PUBLISHED':
      return {
        label: 'Setup Published',
        color: 'text-[#3B82F6]',
        dotColor: 'bg-[#3B82F6]',
      };
    case 'RUNNING':
      return {
        label: 'Running in Profit',
        color: 'text-[#10B981]',
        dotColor: 'bg-[#10B981]',
      };
    case 'TP1_HIT':
      return {
        label: 'TP1 Secured',
        color: 'text-[#10B981]',
        dotColor: 'bg-[#10B981]',
      };
    case 'CLOSED_WIN':
      return {
        label: 'Closed Win',
        color: 'text-[#10B981]',
        dotColor: 'bg-[#10B981]',
      };
    case 'CLOSED_LOSS':
      return {
        label: 'Stopped Out',
        color: 'text-[#EF4444]',
        dotColor: 'bg-[#EF4444]',
      };
    case 'LEVELS_EDITED':
      return {
        label: 'Levels Updated',
        color: 'text-[#F59E0B]',
        dotColor: 'bg-[#F59E0B]',
      };
    case 'REOPENED':
      return {
        label: 'Reopened Active',
        color: 'text-[#C5D0DF]',
        dotColor: 'bg-[#6E7B8F]',
      };
  }
}

export const TradeTimelineList: React.FC<TradeTimelineListProps> = ({
  events,
  loading = false,
  onInspectImage,
  emptyLabel = 'No lifecycle updates logged yet.',
}) => {
  if (loading) {
    return (
      <div className="py-3 text-xs text-[#8B97A8]">Loading trade timeline...</div>
    );
  }

  if (events.length === 0) {
    return <div className="py-2 text-xs text-[#8B97A8]">{emptyLabel}</div>;
  }

  const ordered = [...events].sort((a, b) => a.createdAt - b.createdAt);

  return (
    <ol className="space-y-3" aria-label="Trade lifecycle timeline">
      {ordered.map((ev, idx) => {
        const meta = formatKindLabel(ev.kind);
        const isLast = idx === ordered.length - 1;
        const safeImg = isSafeTradeImageUrl(ev.imageUrl)
          ? ev.imageUrl!.trim()
          : null;
        const timeText = new Date(ev.createdAt).toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });

        return (
          <li key={ev.id} className="flex gap-3">
            <div className="flex flex-col items-center pt-1.5 shrink-0">
              <span
                className={`w-2 h-2 rounded-full ${meta.dotColor}`}
                aria-hidden="true"
              />
              {!isLast && (
                <span
                  className="w-px flex-1 bg-[#1E2532] mt-1.5"
                  aria-hidden="true"
                />
              )}
            </div>

            <div className="flex-1 min-w-0 pb-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className={`font-semibold ${meta.color}`}>
                  {meta.label}
                </span>
                {typeof ev.partialPips === 'number' && ev.partialPips !== 0 && (
                  <span className="font-mono tabular-nums text-[#10B981]">
                    · +{ev.partialPips.toFixed(1)}p partial
                  </span>
                )}
                {typeof ev.pips === 'number' && (
                  <span
                    className={`font-mono tabular-nums ${
                      ev.pips >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
                    }`}
                  >
                    · {ev.pips >= 0 ? '+' : ''}
                    {ev.pips.toFixed(1)}p
                  </span>
                )}
                {ev.movedToBreakeven && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#10B981]">
                    · <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                    SL moved to BE
                  </span>
                )}
                <span className="text-[11px] font-mono tabular-nums text-[#6E7B8F] ml-auto">
                  {timeText}
                </span>
              </div>

              <p className="text-xs text-[#C5D0DF] leading-relaxed break-words">
                {ev.note}
              </p>

              {safeImg && (
                <div className="pt-1">
                  {onInspectImage ? (
                    <button
                      type="button"
                      onClick={() => onInspectImage(safeImg)}
                      className="inline-block border border-[#1E2532] hover:border-[#3B82F6] rounded overflow-hidden cursor-pointer transition-colors"
                    >
                      <img
                        src={safeImg}
                        alt={`${meta.label} chart screenshot`}
                        referrerPolicy="no-referrer"
                        className="h-20 w-auto object-contain bg-[#090C11]"
                      />
                    </button>
                  ) : (
                    <img
                      src={safeImg}
                      alt={`${meta.label} chart screenshot`}
                      referrerPolicy="no-referrer"
                      className="h-20 w-auto object-contain bg-[#090C11] border border-[#1E2532] rounded"
                    />
                  )}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
};
