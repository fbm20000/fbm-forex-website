import React, { Suspense, lazy, useMemo, useState } from 'react';
import { Download, Image as ImageIcon, Printer } from 'lucide-react';
import { SharedTrade } from '../types/trading';
import { ShareRecapCardData } from '../utils/shareCardCanvas';

const ShareCardModal = lazy(() =>
  import('./ShareCardModal').then((module) => ({
    default: module.ShareCardModal,
  }))
);

interface PerformanceViewProps {
  trades: SharedTrade[];
}

export const PerformanceView: React.FC<PerformanceViewProps> = ({ trades }) => {
  const [shareCardOpen, setShareCardOpen] = useState(false);
  const [pairFilter, setPairFilter] = useState('ALL');
  const [timeframeFilter, setTimeframeFilter] = useState('ALL');
  const [setupFilter, setSetupFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('ALL');

  const pairOptions = useMemo(
    () => Array.from(new Set(trades.map((trade) => trade.symbol))).sort(),
    [trades]
  );
  const timeframeOptions = useMemo(
    () => Array.from(new Set(trades.map((trade) => trade.timeframe))).sort(),
    [trades]
  );
  const setupOptions = useMemo(
    () =>
      Array.from(
        new Set(
          trades.map((trade) =>
            trade.setupType === 'Off' ? 'General / Untagged' : trade.setupType
          )
        )
      ).sort(),
    [trades]
  );

  const filteredTrades = useMemo(() => {
    const now = Date.now();
    const dateLimit =
      dateFilter === '30D'
        ? 30 * 24 * 60 * 60 * 1000
        : dateFilter === '90D'
        ? 90 * 24 * 60 * 60 * 1000
        : dateFilter === '365D'
        ? 365 * 24 * 60 * 60 * 1000
        : null;

    return trades.filter((trade) => {
      if (pairFilter !== 'ALL' && trade.symbol !== pairFilter) return false;
      if (timeframeFilter !== 'ALL' && trade.timeframe !== timeframeFilter)
        return false;
      if (
        setupFilter !== 'ALL' &&
        (trade.setupType === 'Off'
          ? 'General / Untagged'
          : trade.setupType) !== setupFilter
      )
        return false;
      if (dateLimit && now - trade.createdAt > dateLimit) return false;
      return true;
    });
  }, [trades, pairFilter, timeframeFilter, setupFilter, dateFilter]);

  const stats = useMemo(() => {
    const completed = filteredTrades.filter(
      (t) => t.status === 'CLOSED_WIN' || t.status === 'CLOSED_LOSS'
    );
    const pipsScope = filteredTrades.filter(
      (t) =>
        t.status === 'TP1_HIT' ||
        t.status === 'CLOSED_WIN' ||
        t.status === 'CLOSED_LOSS'
    );
    const wins = completed.filter((t) => t.status === 'CLOSED_WIN');
    const losses = completed.filter((t) => t.status === 'CLOSED_LOSS');
    const winRate = completed.length > 0 ? (wins.length / completed.length) * 100 : 0;

    const settledTradePips = (t: SharedTrade) =>
      (Number(t.partialPips) || 0) + (Number(t.resultPips) || 0);

    const netPips = pipsScope.reduce((sum, t) => sum + settledTradePips(t), 0);
    const grossWinPips = wins.reduce(
      (sum, t) => sum + Math.max(0, settledTradePips(t)),
      0
    );
    const grossLossPips = losses.reduce(
      (sum, t) => sum + Math.abs(Math.min(0, settledTradePips(t))),
      0
    );
    const profitFactor =
      grossLossPips > 0
        ? grossWinPips / grossLossPips
        : grossWinPips > 0
        ? grossWinPips
        : 0;
    const avgWinPips = wins.length > 0 ? grossWinPips / wins.length : 0;
    const avgLossPips = losses.length > 0 ? grossLossPips / losses.length : 0;
    const totalCopies = filteredTrades.reduce((sum, t) => sum + t.copiedCount, 0);

    const rrList = filteredTrades
      .map((t) => {
        if (t.isVip && !t.isUnlocked) return null;
        const e = parseFloat(t.entryPrice);
        const s = parseFloat(t.stopLoss);
        const tp = parseFloat(t.tp1 || t.tp2 || '');
        if (isNaN(e) || isNaN(s) || isNaN(tp) || Math.abs(e - s) === 0) return null;
        return Math.abs(tp - e) / Math.abs(e - s);
      })
      .filter((v): v is number => v !== null);
    const avgRr =
      rrList.length > 0
        ? rrList.reduce((a, b) => a + b, 0) / rrList.length
        : 0;

    const chronological = [...pipsScope].sort((a, b) => a.createdAt - b.createdAt);
    const curve = [0];
    let running = 0;
    let peak = 0;
    let maxDrawdown = 0;
    chronological.forEach((tr) => {
      running += settledTradePips(tr);
      curve.push(running);
      if (running > peak) peak = running;
      const dd = peak - running;
      if (dd > maxDrawdown) maxDrawdown = dd;
    });

    const bySymbol = new Map<string, { count: number; pips: number; wins: number }>();
    const byMonth = new Map<
      string,
      { label: string; count: number; wins: number; losses: number; pips: number }
    >();
    const bySetupType = new Map<
      string,
      { count: number; decided: number; wins: number; pips: number }
    >();

    filteredTrades.forEach((t) => {
      const isPipsScope =
        t.status === 'TP1_HIT' ||
        t.status === 'CLOSED_WIN' ||
        t.status === 'CLOSED_LOSS';
      const settledPips = isPipsScope ? settledTradePips(t) : 0;
      const curr = bySymbol.get(t.symbol) ?? { count: 0, pips: 0, wins: 0 };
      curr.count += 1;
      curr.pips += settledPips;
      if (t.status === 'CLOSED_WIN') curr.wins += 1;
      bySymbol.set(t.symbol, curr);

      const d = new Date(t.createdAt);
      const monthKey = `${d.getUTCFullYear()}-${String(
        d.getUTCMonth() + 1
      ).padStart(2, '0')}`;
      const monthLabel = d.toLocaleDateString(undefined, {
        month: 'short',
        year: 'numeric',
      });
      const m = byMonth.get(monthKey) ?? {
        label: monthLabel,
        count: 0,
        wins: 0,
        losses: 0,
        pips: 0,
      };
      m.count += 1;
      m.pips += settledPips;
      if (t.status === 'CLOSED_WIN') m.wins += 1;
      if (t.status === 'CLOSED_LOSS') m.losses += 1;
      byMonth.set(monthKey, m);

      const setupLabel = t.setupType === 'Off' ? 'General / Untagged' : t.setupType;
      const st = bySetupType.get(setupLabel) ?? {
        count: 0,
        decided: 0,
        wins: 0,
        pips: 0,
      };
      st.count += 1;
      st.pips += settledPips;
      if (t.status === 'CLOSED_WIN') {
        st.decided += 1;
        st.wins += 1;
      } else if (t.status === 'CLOSED_LOSS') {
        st.decided += 1;
      }
      bySetupType.set(setupLabel, st);
    });

    const monthlyRows = Array.from(byMonth.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([, val]) => val);

    const symbolRows = Array.from(bySymbol.entries());
    const topSymbolRow = [...symbolRows].sort(
      (a, b) => b[1].pips - a[1].pips
    )[0];

    return {
      totalShared: filteredTrades.length,
      decidedCount: completed.length,
      winCount: wins.length,
      lossCount: losses.length,
      winRate,
      netPips,
      profitFactor,
      avgWinPips,
      avgLossPips,
      maxDrawdown,
      totalCopies,
      avgRr,
      curve,
      symbolRows,
      topPair: topSymbolRow?.[0],
      topPairPips: topSymbolRow?.[1]?.pips,
      monthlyRows,
      setupRows: Array.from(bySetupType.entries()),
    };
  }, [filteredTrades]);

  const recapCardData = useMemo<ShareRecapCardData>(
    () => ({
      periodLabel: 'Verified Track Record',
      totalClosed: stats.decidedCount,
      wins: stats.winCount,
      losses: stats.lossCount,
      winRatePct: stats.winRate,
      netPips: stats.netPips,
      profitFactor: stats.profitFactor,
      avgRr: stats.avgRr,
      topPair: stats.topPair,
      topPairPips: stats.topPairPips,
    }),
    [
      stats.decidedCount,
      stats.winCount,
      stats.lossCount,
      stats.winRate,
      stats.netPips,
      stats.profitFactor,
      stats.avgRr,
      stats.topPair,
      stats.topPairPips,
    ]
  );

  const handleExportCsv = () => {
    const headers = [
      'ID',
      'Symbol',
      'Side',
      'Timeframe',
      'Setup_Type',
      'VIP_Only',
      'Entry',
      'Stop_Loss',
      'TP1',
      'TP2',
      'Risk',
      'Status',
      'Partial_Pips',
      'Result_Pips',
      'Copies',
      'Created_At',
    ];
    const rows = filteredTrades.map((t) => {
      const locked = Boolean(t.isVip && !t.isUnlocked);
      return [
        t.id,
        t.symbol,
        t.side,
        t.timeframe,
        t.setupType,
        t.isVip ? 'YES' : 'NO',
        locked ? 'VIP_LOCKED' : t.entryPrice,
        locked ? 'VIP_LOCKED' : t.stopLoss,
        locked ? 'VIP_LOCKED' : (t.tp1 ?? ''),
        locked ? 'VIP_LOCKED' : (t.tp2 ?? ''),
        t.riskPct,
        t.status,
        t.partialPips ?? '',
        t.resultPips ?? '',
        t.copiedCount,
        new Date(t.createdAt).toISOString(),
      ];
    });
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fbm-forex-track-record.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const svgW = 860;
  const svgH = 200;
  const padX = 16;
  const padY = 20;
  const pts = stats.curve;
  const minVal = Math.min(0, ...pts);
  const maxVal = Math.max(20, ...pts);
  const range = Math.max(20, maxVal - minVal);

  const polyline = pts
    .map((val, idx) => {
      const x = padX + (idx / Math.max(1, pts.length - 1)) * (svgW - padX * 2);
      const y = padY + ((maxVal - val) / range) * (svgH - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const areaPath =
    pts.length > 1
      ? `M ${padX},${svgH - padY} L ${polyline
          .split(' ')
          .join(' L ')} L ${svgW - padX},${svgH - padY} Z`
      : '';

  return (
    <section
      id="track-record"
      className="fbm-home-performance scroll-mt-16 border-b border-[#1E2532] bg-[#090C11]"
    >
      <div className="max-w-[1200px] mx-auto px-6 py-16 lg:py-20 space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Verified Track Record &amp; Analytics
            </h2>
            <p className="mt-1.5 text-sm text-[#A8B4C4]">
              Transparent monthly ledger, profit factor, drawdown, and setup-type performance across fbm forex.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {trades.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setShareCardOpen(true)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  Generate Card
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-[#131924] hover:bg-[#1B2333] border border-[#1E2532] text-[#C5D0DF] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                  Print Tear Sheet
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-[#131924] hover:bg-[#1B2333] border border-[#1E2532] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Download CSV Ledger
                </button>
              </>
            )}
          </div>
        </div>

        {trades.length > 0 && (
          <div className="flex flex-wrap items-end gap-2.5 border border-[#1E2532] bg-[#0D1118] rounded-lg p-3">
            <label className="text-[11px] text-[#8B97A8] space-y-1">
              <span className="block">Pair</span>
              <select
                value={pairFilter}
                onChange={(event) => setPairFilter(event.target.value)}
                className="min-w-28 bg-[#131924] border border-[#243044] rounded-md px-2.5 py-1.5 text-xs text-white"
              >
                <option value="ALL">All pairs</option>
                {pairOptions.map((pair) => (
                  <option key={pair} value={pair}>{pair}</option>
                ))}
              </select>
            </label>
            <label className="text-[11px] text-[#8B97A8] space-y-1">
              <span className="block">Timeframe</span>
              <select
                value={timeframeFilter}
                onChange={(event) => setTimeframeFilter(event.target.value)}
                className="min-w-24 bg-[#131924] border border-[#243044] rounded-md px-2.5 py-1.5 text-xs text-white"
              >
                <option value="ALL">All timeframes</option>
                {timeframeOptions.map((timeframe) => (
                  <option key={timeframe} value={timeframe}>{timeframe}</option>
                ))}
              </select>
            </label>
            <label className="text-[11px] text-[#8B97A8] space-y-1">
              <span className="block">Setup type</span>
              <select
                value={setupFilter}
                onChange={(event) => setSetupFilter(event.target.value)}
                className="min-w-36 bg-[#131924] border border-[#243044] rounded-md px-2.5 py-1.5 text-xs text-white"
              >
                <option value="ALL">All setup types</option>
                {setupOptions.map((setup) => (
                  <option key={setup} value={setup}>{setup}</option>
                ))}
              </select>
            </label>
            <label className="text-[11px] text-[#8B97A8] space-y-1">
              <span className="block">Date range</span>
              <select
                value={dateFilter}
                onChange={(event) => setDateFilter(event.target.value)}
                className="min-w-28 bg-[#131924] border border-[#243044] rounded-md px-2.5 py-1.5 text-xs text-white"
              >
                <option value="ALL">All time</option>
                <option value="30D">Last 30 days</option>
                <option value="90D">Last 90 days</option>
                <option value="365D">Last 12 months</option>
              </select>
            </label>
            {filteredTrades.length !== trades.length && (
              <button
                type="button"
                onClick={() => {
                  setPairFilter('ALL');
                  setTimeframeFilter('ALL');
                  setSetupFilter('ALL');
                  setDateFilter('ALL');
                }}
                className="px-3 py-1.5 text-xs font-medium text-[#3B82F6] hover:text-white border border-[#243044] rounded-md"
              >
                Clear filters
              </button>
            )}
          </div>
        )}

        {trades.length === 0 ? (
          <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-12 text-center">
            <p className="text-sm text-[#8B97A8]">
              Track record analytics will appear here once trades are published and settled.
            </p>
          </div>
        ) : filteredTrades.length === 0 ? (
          <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-12 text-center space-y-3">
            <p className="text-sm text-[#C5D0DF]">
              No trades match the selected filters.
            </p>
            <button
              type="button"
              onClick={() => {
                setPairFilter('ALL');
                setTimeframeFilter('ALL');
                setSetupFilter('ALL');
                setDateFilter('ALL');
              }}
              className="px-3 py-1.5 text-xs font-semibold bg-[#131924] border border-[#243044] text-[#3B82F6] rounded-md"
            >
              Reset track record filters
            </button>
          </div>
        ) : (
        <>
        {/* Analytics Metric Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#1E2532] bg-[#0D1118] rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-[#1E2532]">
          <div className="p-5">
            <div className="text-xs text-[#8B97A8]">Profit Factor</div>
            <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-white">
              {stats.profitFactor > 0 ? stats.profitFactor.toFixed(2) : '—'}
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs text-[#8B97A8]">Avg Win / Avg Loss</div>
            <div className="mt-1.5 text-xl font-mono font-bold tabular-nums text-white">
              <span className="text-[#10B981]">+{stats.avgWinPips.toFixed(1)}</span>
              <span className="text-[#6E7B8F] mx-1.5">/</span>
              <span className="text-[#EF4444]">-{stats.avgLossPips.toFixed(1)}</span>
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs text-[#8B97A8]">Max Pips Drawdown</div>
            <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-[#EF4444]">
              -{stats.maxDrawdown.toFixed(1)}
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs text-[#8B97A8]">Average Planned R:R</div>
            <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-[#3B82F6]">
              1 : {stats.avgRr.toFixed(2)}
            </div>
          </div>
        </div>

        {/* 2-Column Proof Layout: Cumulative Curve + Pair Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 border border-[#1E2532] bg-[#0D1118] rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                Cumulative Pips Curve
              </h3>
              <span className="text-xs font-mono tabular-nums text-[#8B97A8]">
                {stats.winCount}W / {stats.lossCount}L ({stats.winRate.toFixed(0)}% win rate)
              </span>
            </div>

            <div className="w-full overflow-hidden">
              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="w-full h-52"
                role="img"
                aria-label="Cumulative pips track record curve"
              >
                <defs>
                  <linearGradient id="pipsGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10B981" stopOpacity="0.26" />
                    <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {areaPath && <path d={areaPath} fill="url(#pipsGrad)" />}
                <polyline
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="2.2"
                  points={polyline}
                />
              </svg>
            </div>
          </div>

          <div className="lg:col-span-5 border border-[#1E2532] bg-[#0D1118] rounded-lg overflow-hidden flex flex-col">
            <div className="px-5 py-3.5 border-b border-[#1E2532] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                Pair Breakdown
              </h3>
              <span className="text-xs font-mono tabular-nums text-[#8B97A8]">
                {stats.totalCopies.toLocaleString()} copies
              </span>
            </div>

            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#1A202C] text-[11px] text-[#6E7B8F] font-medium">
                    <th className="py-2.5 px-5">Symbol</th>
                    <th className="py-2.5 px-3 text-right">Setups</th>
                    <th className="py-2.5 px-3 text-right">Wins</th>
                    <th className="py-2.5 px-5 text-right">Net Pips</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#151B25] text-xs">
                  {stats.symbolRows.map(([sym, info]) => (
                    <tr key={sym} className="hover:bg-[#121722] h-10">
                      <td className="py-2.5 px-5 font-semibold text-white">{sym}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#C5D0DF]">
                        {info.count}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#C5D0DF]">
                        {info.wins}
                      </td>
                      <td
                        className={`py-2.5 px-5 text-right font-mono font-semibold tabular-nums ${
                          info.pips >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
                        }`}
                      >
                        {info.pips >= 0 ? '+' : ''}
                        {info.pips.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Monthly Ledger + Setup-Type Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-6 border border-[#1E2532] bg-[#0D1118] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E2532]">
              <h3 className="text-sm font-semibold text-white">
                Monthly Ledger
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#1A202C] text-[11px] text-[#6E7B8F] font-medium">
                    <th className="py-2.5 px-5">Month</th>
                    <th className="py-2.5 px-3 text-right">Setups</th>
                    <th className="py-2.5 px-3 text-right">W / L</th>
                    <th className="py-2.5 px-5 text-right">Net Pips</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#151B25] text-xs">
                  {stats.monthlyRows.map((m) => (
                    <tr key={m.label} className="hover:bg-[#121722] h-10">
                      <td className="py-2.5 px-5 font-semibold text-white">
                        {m.label}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#C5D0DF]">
                        {m.count}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#C5D0DF]">
                        {m.wins}W / {m.losses}L
                      </td>
                      <td
                        className={`py-2.5 px-5 text-right font-mono font-semibold tabular-nums ${
                          m.pips >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
                        }`}
                      >
                        {m.pips >= 0 ? '+' : ''}
                        {m.pips.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-6 border border-[#1E2532] bg-[#0D1118] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E2532]">
              <h3 className="text-sm font-semibold text-white">
                Setup-Type Performance
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#1A202C] text-[11px] text-[#6E7B8F] font-medium">
                    <th className="py-2.5 px-5">Setup Type</th>
                    <th className="py-2.5 px-3 text-right">Setups</th>
                    <th className="py-2.5 px-3 text-right">Win Rate</th>
                    <th className="py-2.5 px-5 text-right">Net Pips</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#151B25] text-xs">
                  {stats.setupRows.map(([type, info]) => {
                    const wr =
                      info.decided > 0 ? (info.wins / info.decided) * 100 : 0;
                    return (
                      <tr key={type} className="hover:bg-[#121722] h-10">
                        <td className="py-2.5 px-5 font-semibold text-white">
                          {type}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#C5D0DF]">
                          {info.count}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#C5D0DF]">
                          {info.decided > 0 ? `${wr.toFixed(0)}%` : '—'}
                        </td>
                        <td
                          className={`py-2.5 px-5 text-right font-mono font-semibold tabular-nums ${
                            info.pips >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
                          }`}
                        >
                          {info.pips >= 0 ? '+' : ''}
                          {info.pips.toFixed(1)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        </>
        )}
      </div>

      <Suspense fallback={null}>
        <ShareCardModal
          isOpen={shareCardOpen}
          onClose={() => setShareCardOpen(false)}
          recapData={recapCardData}
        />
      </Suspense>
    </section>
  );
};
