import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, RefreshCw, ShieldAlert } from 'lucide-react';
import { EconomicEvent, EventCurrency } from '../types/trading';

interface SessionNewsStripProps {
  events: EconomicEvent[];
  syncMeta?: {
    syncedAt: number;
    provider: string;
    loading: boolean;
  };
  onRefreshCalendar?: () => void;
}

interface SessionWindow {
  name: string;
  openHour: number;
  closeHour: number;
  hoursText: string;
}

const SESSIONS: SessionWindow[] = [
  { name: 'Tokyo', openHour: 0, closeHour: 9, hoursText: '00:00–09:00 UTC' },
  { name: 'London', openHour: 7, closeHour: 16, hoursText: '07:00–16:00 UTC' },
  {
    name: 'NY / London Overlap',
    openHour: 12,
    closeHour: 16,
    hoursText: '12:00–16:00 UTC',
  },
  { name: 'New York', openHour: 12, closeHour: 21, hoursText: '12:00–21:00 UTC' },
];

const CURRENCY_FILTERS: EventCurrency[] = [
  'ALL',
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'AUD',
  'CAD',
  'CHF',
];

function formatUtcClock(now: Date): string {
  return now.toISOString().slice(11, 19) + ' UTC';
}

function getNextKillzoneCountdown(now: Date): string {
  const utcMins = now.getUTCHours() * 60 + now.getUTCMinutes();
  const londonStart = 7 * 60;
  const londonEnd = 10 * 60;
  const nyStart = 12 * 60;
  const nyEnd = 16 * 60;

  if (utcMins >= londonStart && utcMins < londonEnd) {
    const left = londonEnd - utcMins;
    return `London Killzone Active (${Math.floor(left / 60)}h ${left % 60}m left)`;
  }
  if (utcMins >= nyStart && utcMins < nyEnd) {
    const left = nyEnd - utcMins;
    return `NY Overlap Killzone Active (${Math.floor(left / 60)}h ${left % 60}m left)`;
  }

  let minsToNext = 0;
  let nextLabel = 'London Open';
  if (utcMins < londonStart) {
    minsToNext = londonStart - utcMins;
    nextLabel = 'London Open';
  } else if (utcMins < nyStart) {
    minsToNext = nyStart - utcMins;
    nextLabel = 'NY Overlap';
  } else {
    minsToNext = 24 * 60 - utcMins + londonStart;
    nextLabel = 'London Open';
  }
  const hrs = Math.floor(minsToNext / 60);
  const mins = minsToNext % 60;
  return `Next ${nextLabel} in ${hrs}h ${mins}m`;
}

function formatEventTime(isoStr: string): string {
  const dt = new Date(isoStr);
  if (isNaN(dt.getTime())) return isoStr;
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatEventCountdown(
  scheduledAt: string,
  nowMs: number,
  hasActual: boolean
): { label: string; state: 'IMMINENT' | 'UPCOMING' | 'RELEASING' | 'PAST' } {
  const targetMs = new Date(scheduledAt).getTime();
  if (Number.isNaN(targetMs)) {
    return { label: 'Scheduled', state: 'UPCOMING' };
  }
  const diffMs = targetMs - nowMs;

  if (diffMs > 0) {
    const totalSec = Math.floor(diffMs / 1000);
    if (totalSec < 3600) {
      const m = Math.floor(totalSec / 60);
      const s = totalSec % 60;
      return {
        label: `In ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`,
        state: diffMs <= 30 * 60_000 ? 'IMMINENT' : 'UPCOMING',
      };
    }
    const totalHrs = Math.floor(totalSec / 3600);
    if (totalHrs < 24) {
      const m = Math.floor((totalSec % 3600) / 60);
      return {
        label: `In ${totalHrs}h ${m}m`,
        state: 'UPCOMING',
      };
    }
    const days = Math.floor(totalHrs / 24);
    const hrs = totalHrs % 24;
    return {
      label: `In ${days}d ${hrs}h`,
      state: 'UPCOMING',
    };
  }

  const agoSec = Math.floor(Math.abs(diffMs) / 1000);
  if (!hasActual && agoSec <= 15 * 60) {
    return { label: 'Releasing now', state: 'RELEASING' };
  }
  if (agoSec < 3600) {
    return { label: `${Math.max(1, Math.floor(agoSec / 60))}m ago`, state: 'PAST' };
  }
  const agoHrs = Math.floor(agoSec / 3600);
  if (agoHrs < 24) {
    return { label: `${agoHrs}h ago`, state: 'PAST' };
  }
  const agoDays = Math.floor(agoHrs / 24);
  return { label: `${agoDays}d ago`, state: 'PAST' };
}

export const SessionNewsStrip: React.FC<SessionNewsStripProps> = ({
  events,
  syncMeta,
  onRefreshCalendar,
}) => {
  const [now, setNow] = useState(() => new Date());
  const [currencyFilter, setCurrencyFilter] = useState<EventCurrency>('ALL');
  const [impactMode, setImpactMode] = useState<'ALL' | 'HIGH' | 'RELEASED'>(
    'ALL'
  );
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const nowMs = now.getTime();
  const utcHour = now.getUTCHours();
  const isWeekend =
    now.getUTCDay() === 6 || (now.getUTCDay() === 0 && utcHour < 22);

  const hasAutoWindowHold = events.some((ev) => {
    if (ev.pauseTrading) return true;
    if (ev.impact !== 'HIGH') return false;
    const t = new Date(ev.scheduledAt).getTime();
    return !Number.isNaN(t) && Math.abs(t - nowMs) <= 30 * 60_000;
  });

  const filteredEvents = useMemo(() => {
    const currencyScoped = events.filter((ev) =>
      currencyFilter === 'ALL'
        ? true
        : ev.currency === currencyFilter || ev.currency === 'ALL'
    );

    if (impactMode === 'RELEASED') {
      return currencyScoped
        .filter((ev) => Boolean(ev.actual) || new Date(ev.scheduledAt).getTime() <= nowMs)
        .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));
    }

    const impactScoped =
      impactMode === 'HIGH'
        ? currencyScoped.filter((ev) => ev.impact === 'HIGH')
        : currencyScoped;

    // Prioritize upcoming & recently released (-4h onward); fallback to recent week if none upcoming
    const recentCutoff = nowMs - 4 * 3600_000;
    const upcomingAndRecent = impactScoped.filter((ev) => {
      const t = new Date(ev.scheduledAt).getTime();
      return Number.isNaN(t) || t >= recentCutoff || ev.pauseTrading;
    });

    if (upcomingAndRecent.length > 0) {
      return upcomingAndRecent.sort((a, b) =>
        a.scheduledAt.localeCompare(b.scheduledAt)
      );
    }

    return [...impactScoped].sort((a, b) =>
      b.scheduledAt.localeCompare(a.scheduledAt)
    );
  }, [events, currencyFilter, impactMode, nowMs]);

  const visibleEvents = showAll ? filteredEvents.slice(0, 12) : filteredEvents.slice(0, 4);

  return (
    <section
      aria-label="Session Killzones and Economic Calendar"
      className="border-b border-[#1E2532] bg-[#0B0F16]"
    >
      <div className="max-w-[1200px] mx-auto px-6 py-8 space-y-6">
        {/* Session Killzone Row */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#18202C] pb-5">
          <div className="flex flex-wrap items-center gap-3">
            <Clock className="w-4 h-4 text-[#3B82F6]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-white">
              Forex Session Killzones
            </h2>
            <span className="text-xs font-mono tabular-nums text-[#C5D0DF]">
              {formatUtcClock(now)}
            </span>
            <span className="text-xs text-[#8B97A8]" aria-hidden="true">
              ·
            </span>
            <span className="text-xs font-medium text-[#10B981]">
              {isWeekend
                ? 'FX Market Closed (Weekend)'
                : getNextKillzoneCountdown(now)}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            {SESSIONS.map((sess) => {
              const isOpen =
                !isWeekend && utcHour >= sess.openHour && utcHour < sess.closeHour;
              return (
                <div
                  key={sess.name}
                  className="px-3 py-2 border border-[#1E2532] bg-[#0D1118] rounded-md"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white whitespace-nowrap">
                      {sess.name}
                    </span>
                    <span
                      className={`text-[11px] font-medium ${
                        isOpen ? 'text-[#10B981]' : 'text-[#6E7B8F]'
                      }`}
                    >
                      {isOpen ? 'Open' : 'Closed'}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] font-mono tabular-nums text-[#8B97A8]">
                    {sess.hoursText}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Auto-Synced Macro Economic Calendar */}
        <div className="space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <Calendar className="w-4 h-4 text-[#8B97A8]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-white">
                Live Macro Economic Calendar
              </h3>
              {syncMeta && (
                <span className="text-[11px] font-mono tabular-nums text-[#8B97A8]">
                  {syncMeta.provider}
                  {syncMeta.syncedAt > 0
                    ? ` · Synced ${new Date(syncMeta.syncedAt)
                        .toISOString()
                        .slice(11, 16)} UTC`
                    : ''}
                </span>
              )}
              {onRefreshCalendar && (
                <button
                  type="button"
                  onClick={onRefreshCalendar}
                  disabled={Boolean(syncMeta?.loading)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#C5D0DF] hover:text-white bg-[#131924] border border-[#1E2532] rounded cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${
                      syncMeta?.loading ? 'animate-spin' : ''
                    }`}
                    aria-hidden="true"
                  />
                  Refresh
                </button>
              )}
            </div>

            {hasAutoWindowHold && (
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F59E0B]">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                New entries paused 30m before &amp; after flagged red-folder events
              </div>
            )}
          </div>

          {/* Filter Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#18202C] pb-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {CURRENCY_FILTERS.map((ccy) => (
                <button
                  key={ccy}
                  type="button"
                  onClick={() => {
                    setCurrencyFilter(ccy);
                    setShowAll(false);
                  }}
                  className={`px-2 py-1 text-[11px] font-mono font-medium rounded border cursor-pointer transition-colors ${
                    currencyFilter === ccy
                      ? 'bg-[#1D283A] border-[#3B82F6] text-white'
                      : 'bg-[#0D1118] border-[#1E2532] text-[#8B97A8] hover:text-white'
                  }`}
                >
                  {ccy}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 text-[11px]">
              {(
                [
                  { id: 'ALL', label: 'Upcoming & Live' },
                  { id: 'HIGH', label: 'High Impact' },
                  { id: 'RELEASED', label: 'Released' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setImpactMode(tab.id);
                    setShowAll(false);
                  }}
                  className={`px-2.5 py-1 rounded border cursor-pointer font-medium transition-colors ${
                    impactMode === tab.id
                      ? 'bg-[#1D283A] border-[#3B82F6] text-white'
                      : 'bg-[#0D1118] border-[#1E2532] text-[#8B97A8] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredEvents.length === 0 ? (
            <div className="text-xs text-[#8B97A8] py-2">
              {syncMeta?.loading
                ? 'Syncing live macro calendar feed...'
                : 'No scheduled high or medium-impact releases match this filter.'}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                {visibleEvents.map((ev) => {
                  const countdown = formatEventCountdown(
                    ev.scheduledAt,
                    nowMs,
                    Boolean(ev.actual)
                  );
                  const evMs = new Date(ev.scheduledAt).getTime();
                  const isInsideActiveWindow =
                    ev.pauseTrading ||
                    (ev.impact === 'HIGH' &&
                      !Number.isNaN(evMs) &&
                      Math.abs(evMs - nowMs) <= 30 * 60_000);

                  const actualColor =
                    ev.actualTone === 'BEAT'
                      ? 'text-[#10B981]'
                      : ev.actualTone === 'MISS'
                      ? 'text-[#EF4444]'
                      : 'text-white';

                  return (
                    <div
                      key={ev.id}
                      className={`border rounded-md p-3.5 space-y-2 bg-[#0D1118] ${
                        isInsideActiveWindow
                          ? 'border-[#F59E0B]/45'
                          : 'border-[#1E2532]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-semibold text-[#3B82F6]">
                            {ev.currency}
                          </span>
                          <span className="text-[#475569]" aria-hidden="true">
                            ·
                          </span>
                          <span
                            className={
                              ev.impact === 'HIGH'
                                ? 'font-semibold text-[#EF4444]'
                                : 'font-medium text-[#F59E0B]'
                            }
                          >
                            {ev.impact === 'HIGH' ? 'High' : 'Medium'}
                          </span>
                        </div>

                        <span
                          className={`font-mono tabular-nums text-[11px] font-medium ${
                            countdown.state === 'IMMINENT' ||
                            countdown.state === 'RELEASING'
                              ? 'text-[#F59E0B]'
                              : countdown.state === 'UPCOMING'
                              ? 'text-[#3B82F6]'
                              : 'text-[#8B97A8]'
                          }`}
                        >
                          {countdown.label}
                        </span>
                      </div>

                      <div className="text-xs font-semibold text-white leading-snug">
                        {ev.title}
                        {ev.reference ? (
                          <span className="ml-1 font-normal text-[#6E7B8F]">
                            ({ev.reference})
                          </span>
                        ) : null}
                      </div>

                      <div className="text-[11px] font-mono tabular-nums text-[#8B97A8]">
                        {formatEventTime(ev.scheduledAt)}
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 pt-1.5 border-t border-[#18202C] text-[11px] font-mono tabular-nums">
                        <div>
                          <div className="text-[10px] text-[#6E7B8F]">Actual</div>
                          <div
                            className={`font-semibold ${
                              ev.actual ? actualColor : 'text-[#6E7B8F]'
                            }`}
                          >
                            {ev.actual || 'Pending'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#6E7B8F]">Fcst</div>
                          <div className="text-[#C5D0DF]">
                            {ev.forecast || '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#6E7B8F]">Prior</div>
                          <div className="text-[#8B97A8]">
                            {ev.previous || '—'}
                          </div>
                        </div>
                      </div>

                      {isInsideActiveWindow && (
                        <div className="text-[11px] text-[#F59E0B] font-medium">
                          Execution hold window
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {filteredEvents.length > 4 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setShowAll((prev) => !prev)}
                    className="text-xs font-medium text-[#3B82F6] hover:text-white cursor-pointer transition-colors"
                  >
                    {showAll
                      ? 'Show Top 4 Events'
                      : `Show More Events (${Math.min(12, filteredEvents.length)} of ${filteredEvents.length})`}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
};
