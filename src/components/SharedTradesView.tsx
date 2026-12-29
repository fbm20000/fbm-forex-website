import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Bookmark,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  Download,
  Heart,
  History,
  Image as ImageIcon,
  KeyRound,
  LayoutDashboard,
  Lock,
  MoveHorizontal,
  NotebookPen,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  JournalOutcome,
  LiveMarketQuote,
  OrderSide,
  SharedTrade,
  TradeStatus,
  TradeTimelineEvent,
  TraderJournalEntry,
  VipStatus,
} from '../types/trading';
import {
  calculateLiveTradeMetrics,
  calculatePositionSizing,
  getDefaultSignalImage,
  isDefaultSignalImageUrl,
  isSafeTradeImageUrl,
} from '../utils/forexMath';
import { BeforeAfterChartSlider } from './BeforeAfterChartSlider';
import { TradeTimelineList } from './TradeTimelineList';
import { buildTraderJournalCsv } from '../utils/traderJournalExport';
import {
  getClosedOutcomeLabel,
  getDisplayTradeStatus,
  isTradeRunningInProfit,
} from '../utils/tradeStatus';
import { hasExplicitTradeClassification } from '../utils/sharedTradeVisibility';

const ShareCardModal = lazy(() =>
  import('./ShareCardModal').then((module) => ({
    default: module.ShareCardModal,
  }))
);

export type TradeFilterTab = 'ALL' | 'ACTIVE' | 'CLOSED' | 'VIP' | 'SAVED';

interface SharedTradesViewProps {
  trades: SharedTrade[];
  isAdmin: boolean;
  isSignedIn: boolean;
  vipStatus: VipStatus | null;
  vipExpiresAtMs?: number | null;
  vipInviteLink?: string | null;
  vipTelegramUsername?: string | null;
  vipWelcomeSentAt?: number | null;
  telegramBotUsername?: string | null;
  currentUserUid?: string | null;
  nowMs?: number;
  externalFilterTab?: TradeFilterTab | null;
  journalEntries?: Record<string, TraderJournalEntry>;
  liveQuotes?: Record<string, LiveMarketQuote>;
  tradeTimelines?: Record<string, TradeTimelineEvent[]>;
  onSubscribeTimeline?: (tradeId: string) => () => void;
  onRequestVipAccess: () => Promise<void>;
  onRedeemVipCode?: (code: string) => Promise<void>;
  onToggleSaveTrade?: (trade: SharedTrade) => Promise<void>;
  onSaveJournalEntry?: (
    trade: SharedTrade,
    entry: {
      bookmarked: boolean;
      taken: boolean;
      outcome: JournalOutcome;
      personalPips?: number;
      lotSize?: string;
      note?: string;
    }
  ) => Promise<void>;
  onDeleteJournalEntry?: (tradeId: string) => Promise<void>;
  onOpenAuth: (mode: 'login' | 'signup') => void;
  onOpenOwnerStudio: () => void;
  onCopyTradeSetup: (trade: SharedTrade, customLotNote?: string) => void;
  onToggleLikeTrade: (trade: SharedTrade) => void;
}

const CALC_BALANCE_KEY = 'fbm_calc_balance';
const CALC_RISK_KEY = 'fbm_calc_risk';

function loadStoredCalcValue(key: string, fallback: string): string {
  try {
    if (typeof window === 'undefined') return fallback;
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const num = parseFloat(raw);
    return Number.isFinite(num) && num > 0 ? raw : fallback;
  } catch {
    return fallback;
  }
}

export const SharedTradesView: React.FC<SharedTradesViewProps> = ({
  trades,
  isAdmin,
  isSignedIn,
  vipStatus,
  vipExpiresAtMs = null,
  vipInviteLink = null,
  vipTelegramUsername = null,
  vipWelcomeSentAt = null,
  telegramBotUsername = null,
  currentUserUid = null,
  nowMs,
  externalFilterTab = null,
  journalEntries = {},
  liveQuotes = {},
  tradeTimelines = {},
  onSubscribeTimeline,
  onRequestVipAccess,
  onRedeemVipCode,
  onToggleSaveTrade,
  onSaveJournalEntry,
  onDeleteJournalEntry,
  onOpenAuth,
  onOpenOwnerStudio,
  onCopyTradeSetup,
  onToggleLikeTrade,
}) => {
  const [filter, setFilter] = useState<TradeFilterTab>('ALL');
  const [sideFilter, setSideFilter] = useState<'ALL' | OrderSide>('ALL');
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedClosedIds, setExpandedClosedIds] = useState<Set<string>>(new Set());
  const [expandAllClosed, setExpandAllClosed] = useState(false);
  const canAccessVipTimeline =
    isAdmin ||
    (vipStatus === 'APPROVED' &&
      (!vipExpiresAtMs ||
        vipExpiresAtMs === 0 ||
        (nowMs ?? Date.now()) < vipExpiresAtMs));

  // Per-card calculator state (persisted locally)
  const [openCalcId, setOpenCalcId] = useState<string | null>(null);
  const [accountBalance, setAccountBalance] = useState(() =>
    loadStoredCalcValue(CALC_BALANCE_KEY, '10000')
  );
  const [riskPercent, setRiskPercent] = useState(() =>
    loadStoredCalcValue(CALC_RISK_KEY, '1.0')
  );

  // Personal journal inline drawer state
  const [openJournalId, setOpenJournalId] = useState<string | null>(null);
  const [journalTaken, setJournalTaken] = useState(true);
  const [journalOutcome, setJournalOutcome] = useState<JournalOutcome>('OPEN');
  const [journalPips, setJournalPips] = useState('');
  const [journalLotSize, setJournalLotSize] = useState('');
  const [journalNote, setJournalNote] = useState('');
  const [savingJournal, setSavingJournal] = useState(false);

  // Inline VIP invite code state
  const [inviteOpenId, setInviteOpenId] = useState<string | null>(null);
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [redeemingInvite, setRedeemingInvite] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [shareModalTradeId, setShareModalTradeId] = useState<string | null>(null);
  const { shareModalTrade, shareModalLiveMetrics } = useMemo(() => {
    if (!shareModalTradeId) {
      return { shareModalTrade: null, shareModalLiveMetrics: null };
    }
    const found = trades.find((t) => t.id === shareModalTradeId) ?? null;
    if (!found) {
      return { shareModalTrade: null, shareModalLiveMetrics: null };
    }
    const quote =
      liveQuotes[found.symbol.trim().toUpperCase()] ?? liveQuotes[found.symbol];
    return {
      shareModalTrade: found,
      shareModalLiveMetrics: calculateLiveTradeMetrics(found, quote?.price),
    };
  }, [shareModalTradeId, trades, liveQuotes]);

  // Expandable per-card Trade Lifecycle Timeline state
  const [openTimelineId, setOpenTimelineId] = useState<string | null>(null);

  // Before / After chart lightbox state
  const [chartModalTrade, setChartModalTrade] = useState<SharedTrade | null>(
    null
  );
  const [chartCompareMode, setChartCompareMode] = useState<'slider' | 'split'>(
    'slider'
  );
  const [requestingVip, setRequestingVip] = useState(false);

  const activeTimelineTradeId = chartModalTrade?.id ?? openTimelineId;
  useEffect(() => {
    if (!activeTimelineTradeId || !onSubscribeTimeline) return;
    const target = trades.find((t) => t.id === activeTimelineTradeId);
    if (!target || (target.isVip && !canAccessVipTimeline)) return;
    return onSubscribeTimeline(activeTimelineTradeId);
  }, [
    activeTimelineTradeId,
    canAccessVipTimeline,
    onSubscribeTimeline,
    trades,
  ]);

  useEffect(() => {
    if (externalFilterTab) {
      setFilter(externalFilterTab);
    }
  }, [externalFilterTab]);

  const handleViewVipSetups = () => {
    setFilter('VIP');
    window.requestAnimationFrame(() => {
      document.getElementById('trade-setup-results')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    });
  };

  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && accountBalance.trim()) {
        window.localStorage.setItem(CALC_BALANCE_KEY, accountBalance.trim());
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [accountBalance]);

  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && riskPercent.trim()) {
        window.localStorage.setItem(CALC_RISK_KEY, riskPercent.trim());
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [riskPercent]);

  const currentTimeMs = nowMs ?? Date.now();
  const isVipExpired = Boolean(
    vipStatus === 'EXPIRED' ||
      (vipStatus === 'APPROVED' &&
        vipExpiresAtMs &&
        vipExpiresAtMs > 0 &&
        currentTimeMs >= vipExpiresAtMs)
  );
  const isVipActive = vipStatus === 'APPROVED' && !isVipExpired;
  const vipDaysRemaining =
    isVipActive && vipExpiresAtMs && vipExpiresAtMs > 0
      ? Math.max(1, Math.ceil((vipExpiresAtMs - currentTimeMs) / 86_400_000))
      : null;

  const savedCount = useMemo(
    () =>
      trades.filter((t) => {
        const entry = journalEntries[t.id];
        return Boolean(entry && (entry.bookmarked || entry.taken));
      }).length,
    [trades, journalEntries]
  );

  const journalSummary = useMemo(() => {
    const entries = Object.values(journalEntries);
    const takenEntries = entries.filter((e) => e.taken);
    const closedTaken = takenEntries.filter(
      (e) => e.outcome === 'WIN' || e.outcome === 'LOSS'
    );
    const wins = closedTaken.filter((e) => e.outcome === 'WIN').length;
    const closedWithPips = closedTaken.filter(
      (entry) =>
        typeof entry.personalPips === 'number' &&
        Number.isFinite(entry.personalPips)
    );
    const winningPips = closedWithPips
      .filter((entry) => entry.outcome === 'WIN')
      .map((entry) => entry.personalPips ?? 0);
    const losingPips = closedWithPips
      .filter((entry) => entry.outcome === 'LOSS')
      .map((entry) => entry.personalPips ?? 0);
    const grossProfit = winningPips.reduce(
      (sum, pips) => sum + Math.max(0, pips),
      0
    );
    const grossLoss = losingPips.reduce(
      (sum, pips) => sum + Math.abs(pips),
      0
    );
    const netPips = takenEntries.reduce(
      (sum, e) => sum + (typeof e.personalPips === 'number' ? e.personalPips : 0),
      0
    );
    return {
      savedCount: entries.length,
      takenCount: takenEntries.length,
      winRate: closedTaken.length > 0 ? (wins / closedTaken.length) * 100 : null,
      netPips,
      averageWinPips:
        winningPips.length > 0
          ? winningPips.reduce((sum, pips) => sum + pips, 0) /
            winningPips.length
          : null,
      averageLossPips:
        losingPips.length > 0
          ? Math.abs(
              losingPips.reduce((sum, pips) => sum + pips, 0) /
                losingPips.length
            )
          : null,
      expectancyPips:
        closedWithPips.length > 0
          ? closedWithPips.reduce(
              (sum, entry) => sum + (entry.personalPips ?? 0),
              0
            ) / closedWithPips.length
          : null,
      profitFactor:
        grossLoss > 0
          ? grossProfit / grossLoss
          : grossProfit > 0
            ? Number.POSITIVE_INFINITY
            : null,
    };
  }, [journalEntries]);

  const handleExportJournal = () => {
    const entries = Object.values(journalEntries ?? {});
    if (!entries.some((entry) => entry.taken || entry.bookmarked)) return;
    const blob = new Blob([buildTraderJournalCsv(entries)], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fbm-forex-journal-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const classifiedTrades = useMemo(
    () => trades.filter((trade) => hasExplicitTradeClassification(trade.isVip)),
    [trades]
  );

  const filteredTrades = useMemo(() => {
    const q = query.trim().toLowerCase();
    return classifiedTrades.filter((t) => {
      const entry = journalEntries[t.id];
      const matchesStatus =
        filter === 'ALL'
          ? true
          : filter === 'ACTIVE'
          ? t.status === 'ACTIVE' ||
            t.status === 'IN_PROFIT' ||
            t.status === 'TP1_HIT'
          : filter === 'CLOSED'
          ? t.status === 'CLOSED_WIN' || t.status === 'CLOSED_LOSS'
          : filter === 'VIP'
          ? Boolean(t.isVip)
          : Boolean(entry && (entry.bookmarked || entry.taken));
      const matchesSide = sideFilter === 'ALL' || t.side === sideFilter;
      const matchesQuery =
        !q ||
        t.symbol.toLowerCase().includes(q) ||
        t.notes.toLowerCase().includes(q) ||
        t.authorName.toLowerCase().includes(q) ||
        (entry?.note?.toLowerCase().includes(q) ?? false) ||
        (t.setupType !== 'Off' && t.setupType.toLowerCase().includes(q)) ||
        (t.orderType === 'LIMIT' && 'limit order'.includes(q));
      return matchesStatus && matchesSide && matchesQuery;
    });
  }, [classifiedTrades, journalEntries, filter, sideFilter, query]);

  const activeCount = classifiedTrades.filter(
    (t) =>
      t.status === 'ACTIVE' ||
      t.status === 'IN_PROFIT' ||
      t.status === 'TP1_HIT'
  ).length;
  const closedCount = classifiedTrades.filter(
    (t) => t.status === 'CLOSED_WIN' || t.status === 'CLOSED_LOSS'
  ).length;
  const shouldCollapseClosedByDefault = closedCount >= 4;
  const filteredClosedCount = filteredTrades.filter(
    (t) => t.status === 'CLOSED_WIN' || t.status === 'CLOSED_LOSS'
  ).length;
  const vipCount = classifiedTrades.filter((t) => t.isVip).length;

  const formatStatus = (
    status: TradeStatus,
    timelineEvents: TradeTimelineEvent[]
  ) => {
    switch (status) {
      case 'ACTIVE':
        return { label: 'Active Setup', cls: 'text-[#3B82F6]' };
      case 'IN_PROFIT':
        return { label: 'Running in Profit', cls: 'text-[#10B981]' };
      case 'TP1_HIT':
        return { label: 'TP1 Secured', cls: 'text-[#10B981]' };
      case 'CLOSED_WIN':
        const outcome = getClosedOutcomeLabel(timelineEvents);
        if (outcome === 'FULL_TP_HIT') {
          return { label: 'Full TP Hit', cls: 'text-[#10B981]' };
        }
        if (outcome === 'TP2_HIT') {
          return { label: 'TP2 Hit / Full TP', cls: 'text-[#10B981]' };
        }
        return { label: 'Closed Win', cls: 'text-[#10B981]' };
      case 'CLOSED_LOSS':
        return { label: 'Stopped Out', cls: 'text-[#EF4444]' };
    }
  };

  const handleCopy = (trade: SharedTrade, customLotNote?: string) => {
    onCopyTradeSetup(trade, customLotNote);
    setCopiedId(trade.id);
    setTimeout(
      () => setCopiedId((prev) => (prev === trade.id ? null : prev)),
      2000
    );
  };

  const computeRR = (trade: SharedTrade) => {
    const entry = parseFloat(trade.entryPrice);
    const sl = parseFloat(trade.stopLoss);
    const tp = parseFloat(trade.tp1 || trade.tp2 || '');
    if (isNaN(entry) || isNaN(sl) || isNaN(tp)) return null;
    const risk = Math.abs(entry - sl);
    if (risk <= 0) return null;
    return Math.abs(tp - entry) / risk;
  };

  const handleVipAction = async () => {
    if (!isSignedIn) {
      onOpenAuth('signup');
      return;
    }
    setRequestingVip(true);
    try {
      await onRequestVipAccess();
    } finally {
      setRequestingVip(false);
    }
  };

  const openJournalEditor = (
    trade: SharedTrade,
    suggestedLots?: string
  ) => {
    if (!isSignedIn) {
      onOpenAuth('login');
      return;
    }
    if (openJournalId === trade.id) {
      setOpenJournalId(null);
      return;
    }
    const existing = journalEntries[trade.id];
    setOpenJournalId(trade.id);
    setJournalTaken(existing ? existing.taken : true);
    setJournalOutcome(existing?.outcome ?? 'OPEN');
    setJournalPips(
      existing?.personalPips !== undefined ? String(existing.personalPips) : ''
    );
    setJournalLotSize(existing?.lotSize ?? suggestedLots ?? '');
    setJournalNote(existing?.note ?? '');
  };

  const handleJournalSave = async (trade: SharedTrade) => {
    if (!onSaveJournalEntry) return;
    const existing = journalEntries[trade.id];
    const trimmedPips = journalPips.trim();
    const parsedPips = trimmedPips ? parseFloat(trimmedPips) : NaN;
    const finalPips = Number.isFinite(parsedPips)
      ? journalOutcome === 'LOSS'
        ? -Math.abs(parsedPips)
        : journalOutcome === 'WIN'
        ? Math.abs(parsedPips)
        : parsedPips
      : undefined;

    setSavingJournal(true);
    try {
      await onSaveJournalEntry(trade, {
        bookmarked: existing?.bookmarked ?? true,
        taken: journalTaken,
        outcome: journalOutcome,
        ...(finalPips !== undefined ? { personalPips: finalPips } : {}),
        ...(journalLotSize.trim()
          ? { lotSize: journalLotSize.trim().slice(0, 24) }
          : {}),
        ...(journalNote.trim()
          ? { note: journalNote.trim().slice(0, 500) }
          : {}),
      });
      setOpenJournalId(null);
    } finally {
      setSavingJournal(false);
    }
  };

  const handleRedeemInlineCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onRedeemVipCode) return;
    if (!isSignedIn) {
      onOpenAuth('signup');
      return;
    }
    const clean = inviteCodeInput.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{4,32}$/.test(clean)) {
      setInviteError('Code must be 4–32 uppercase letters or numbers.');
      return;
    }
    setInviteError(null);
    setRedeemingInvite(true);
    try {
      await onRedeemVipCode(clean);
      setInviteCodeInput('');
      setInviteOpenId(null);
    } catch (err) {
      setInviteError(
        err instanceof Error ? err.message : 'Invalid or already used code.'
      );
    } finally {
      setRedeemingInvite(false);
    }
  };

  return (
    <section
      id="trades"
      className="fbm-home-trades scroll-mt-16 border-b border-[#1E2532] bg-[#090C11]"
    >
      <div className="max-w-[1200px] mx-auto px-6 py-16 lg:py-20 space-y-7">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Shared Trade Setups
            </h2>
            <p className="mt-1.5 text-sm text-[#A8B4C4]">
              Copy exact entry, stop-loss, and target levels, size positions with saved lot settings, and log your personal executions.
            </p>
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={onOpenOwnerStudio}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#131924] hover:bg-[#1B2434] border border-[#2C3A52] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto"
            >
              <LayoutDashboard
                className="w-4 h-4 text-[#3B82F6]"
                aria-hidden="true"
              />
              Manage in Owner Studio
            </button>
          )}
        </div>

        {vipCount > 0 && (
          <aside className="fbm-vip-feature">
            <div className="fbm-vip-feature-copy">
              <span className="fbm-vip-feature-kicker">PRIVATE MEMBERSHIP</span>
              <h3>Access the private signal desk</h3>
              <p>
                Member setups include full trade levels and website access.
                VIP membership is approved by the owner; locked setups show
                your available account actions.
              </p>
            </div>
            <button
              type="button"
              onClick={handleViewVipSetups}
              className="fbm-vip-feature-action"
            >
              View VIP Setups
              <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </aside>
        )}

        {trades.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2532] pb-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1 bg-[#10141C] p-1 rounded-md border border-[#1E2532]">
                {(
                  [
                    { id: 'ALL', label: `All (${trades.length})` },
                    { id: 'ACTIVE', label: `Active (${activeCount})` },
                    {
                      id: 'CLOSED',
                      label: `Closed (${trades.length - activeCount})`,
                    },
                    { id: 'VIP', label: `VIP (${vipCount})` },
                    { id: 'SAVED', label: `Saved / Journal (${savedCount})` },
                  ] as { id: TradeFilterTab; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      filter === tab.id
                        ? 'bg-[#1A2332] text-white'
                        : 'text-[#8B97A8] hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 bg-[#10141C] p-1 rounded-md border border-[#1E2532]">
                {(['ALL', 'BUY', 'SELL'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSideFilter(s)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                      sideFilter === s
                        ? 'bg-[#1A2332] text-white'
                        : 'text-[#8B97A8] hover:text-white'
                    }`}
                  >
                    {s === 'ALL' ? 'All Sides' : s}
                  </button>
                ))}
              </div>

              {shouldCollapseClosedByDefault && filteredClosedCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (expandAllClosed) {
                      setExpandAllClosed(false);
                      setExpandedClosedIds(new Set());
                    } else {
                      setExpandAllClosed(true);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#10141C] hover:bg-[#1A2332] border border-[#1E2532] text-[#C5D0DF] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  {expandAllClosed ? (
                    <>
                      <ChevronUp className="w-3.5 h-3.5 text-[#8B97A8]" aria-hidden="true" />
                      Collapse Closed ({filteredClosedCount})
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-3.5 h-3.5 text-[#3B82F6]" aria-hidden="true" />
                      Expand Closed ({filteredClosedCount})
                    </>
                  )}
                </button>
              )}
            </div>

            <div className="relative w-full sm:w-64">
              <Search
                className="w-3.5 h-3.5 text-[#6E7B8F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search pair, setup, notes..."
                aria-label="Search shared trades"
                className="w-full bg-[#10141C] border border-[#1E2532] focus:border-[#3B82F6] rounded-md pl-8 pr-3 py-1.5 text-xs text-white placeholder-[#6E7B8F] outline-none"
              />
            </div>
          </div>
        )}

        {/* VIP Welcome / Telegram Channel Join Banner or Expiration Notice */}
        {isSignedIn && !isAdmin && isVipActive && (
          <div className="border border-[#10B981]/35 bg-[#0C1615] rounded-lg px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <ShieldCheck
                className="w-5 h-5 text-[#10B981] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-white">
                    VIP Membership Active
                  </span>
                  <span className="text-[11px] font-mono font-semibold text-[#10B981]">
                    {vipExpiresAtMs && vipExpiresAtMs > 0
                      ? `${vipDaysRemaining} day${
                          vipDaysRemaining === 1 ? '' : 's'
                        } left · Expires ${new Date(
                          vipExpiresAtMs
                        ).toLocaleDateString()}`
                      : 'Lifetime Access'}
                  </span>
                </div>
                <p className="text-xs text-[#A8B4C4]">
                  {vipInviteLink
                    ? `All VIP setups are unlocked on the website. Tap the button to join our private VIP Telegram channel${
                        vipTelegramUsername ? ` (${vipTelegramUsername})` : ''
                      }.`
                    : 'All VIP setups, exact entries, stop-loss levels, and take-profit targets are unlocked for your account.'}
                </p>
              </div>
            </div>
            {vipInviteLink && (
              <a
                href={vipInviteLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold bg-[#10B981] hover:bg-[#059669] text-[#04130D] rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                Join VIP Telegram Channel
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        )}

        {isSignedIn && !isAdmin && isVipExpired && (
          <div className="border border-[#F59E0B]/35 bg-[#15120C] rounded-lg px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-[#F59E0B]">
                VIP Subscription Expired
              </div>
              <p className="text-xs text-[#C5D0DF]">
                Your VIP period has ended and access to VIP setups and the VIP Telegram channel has been removed. Redeem a new invite code or contact the owner to renew.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="px-3.5 py-1.5 text-xs font-semibold bg-[#F59E0B] hover:bg-[#D97706] text-[#090C11] rounded-md transition-colors whitespace-nowrap cursor-pointer self-start sm:self-auto"
            >
              Redeem Invite Code
            </button>
          </div>
        )}

        {/* Personal Journal Summary Banner on Saved Tab */}
        {filter === 'SAVED' && isSignedIn && journalSummary.savedCount > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3 border border-[#1E2532] bg-[#0D1118] rounded-lg px-4 py-3">
              <div>
                <h3 className="text-xs font-semibold text-white">
                  Personal journal analytics
                </h3>
                <p className="mt-1 text-[11px] text-[#8B97A8]">
                  Based on the outcomes and pips you recorded.
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportJournal}
                aria-label="Export personal trading journal as CSV"
                className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold border border-[#243044] hover:border-[#3B82F6] text-[#C5D0DF] hover:text-white rounded-md"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Export CSV
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#1E2532] bg-[#0D1118] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[#1E2532]">
              <div className="p-4">
                <div className="text-[11px] text-[#8B97A8]">Saved / Logged</div>
                <div className="mt-1 text-lg font-mono font-bold tabular-nums text-white">
                  {journalSummary.savedCount}
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11px] text-[#8B97A8]">Trades Taken</div>
                <div className="mt-1 text-lg font-mono font-bold tabular-nums text-white">
                  {journalSummary.takenCount}
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11px] text-[#8B97A8]">Personal Win Rate</div>
                <div className="mt-1 text-lg font-mono font-bold tabular-nums text-[#10B981]">
                  {journalSummary.winRate !== null
                    ? `${journalSummary.winRate.toFixed(0)}%`
                    : '—'}
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11px] text-[#8B97A8]">Personal Net Pips</div>
                <div
                  className={`mt-1 text-lg font-mono font-bold tabular-nums ${
                    journalSummary.netPips >= 0
                      ? 'text-[#10B981]'
                      : 'text-[#EF4444]'
                  }`}
                >
                  {journalSummary.netPips > 0 ? '+' : ''}
                  {journalSummary.netPips.toFixed(1)}
                </div>
              </div>
            </div>

            {journalSummary.takenCount > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#1E2532] bg-[#0D1118] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[#1E2532]">
                <div className="p-3.5">
                  <div className="text-[11px] text-[#8B97A8]">Avg. win</div>
                  <div className="mt-1 text-sm font-mono font-semibold text-[#10B981]">
                    {journalSummary.averageWinPips === null
                      ? '—'
                      : `+${journalSummary.averageWinPips.toFixed(1)} pips`}
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] text-[#8B97A8]">Avg. loss</div>
                  <div className="mt-1 text-sm font-mono font-semibold text-[#EF4444]">
                    {journalSummary.averageLossPips === null
                      ? '—'
                      : `-${journalSummary.averageLossPips.toFixed(1)} pips`}
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] text-[#8B97A8]">Expectancy</div>
                  <div className="mt-1 text-sm font-mono font-semibold text-white">
                    {journalSummary.expectancyPips === null
                      ? '—'
                      : `${journalSummary.expectancyPips > 0 ? '+' : ''}${journalSummary.expectancyPips.toFixed(1)} pips`}
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] text-[#8B97A8]">Profit factor</div>
                  <div className="mt-1 text-sm font-mono font-semibold text-white">
                    {journalSummary.profitFactor === null
                      ? '—'
                      : Number.isFinite(journalSummary.profitFactor)
                        ? journalSummary.profitFactor.toFixed(2)
                        : '∞'}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {filteredTrades.length === 0 ? (
          <div
            id="trade-setup-results"
            key={`empty-${filter}-${sideFilter}`}
            className="fbm-fade-in scroll-mt-24 border border-[#1E2532] bg-[#0D1118] rounded-lg py-14 px-6 text-center space-y-3"
          >
            <p className="text-sm text-[#8B97A8]">
              {filter === 'SAVED' && !isSignedIn
                ? 'Sign in with your trader account to bookmark setups and keep a personal trading journal.'
                : filter === 'SAVED'
                ? 'No saved or logged trades yet. Click Bookmark or Log Trade on any setup to track it here.'
                : trades.length === 0
                ? 'No live trade setups published yet. New setups appear here in real time and push directly to Telegram.'
                : 'No shared trades match your current filter.'}
            </p>
            {filter === 'SAVED' && !isSignedIn && (
              <button
                type="button"
                onClick={() => onOpenAuth('signup')}
                className="px-4 py-2 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded-md transition-colors cursor-pointer"
              >
                Sign In to Use Journal
              </button>
            )}
            {filter !== 'SAVED' && isAdmin && (
              <button
                type="button"
                onClick={onOpenOwnerStudio}
                className="px-4 py-2 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded-md transition-colors cursor-pointer"
              >
                Publish Trade in Owner Studio
              </button>
            )}
          </div>
        ) : (
          <div
            id="trade-setup-results"
            key={`grid-${filter}-${sideFilter}`}
            className="fbm-fade-in scroll-mt-24 grid grid-cols-1 lg:grid-cols-2 gap-5"
          >
            {filteredTrades.map((trade) => {
              const liveQuote =
                liveQuotes[trade.symbol.trim().toUpperCase()] ??
                liveQuotes[trade.symbol];
              const liveMetrics = calculateLiveTradeMetrics(
                trade,
                liveQuote?.price
              );
              const isRunningInProfit = isTradeRunningInProfit(trade, liveMetrics);
              const effectiveStatus = getDisplayTradeStatus(trade, liveMetrics);
              const canViewTimeline =
                !trade.isVip || canAccessVipTimeline;
              const timelineEvents = canViewTimeline
                ? tradeTimelines[trade.id] ?? []
                : [];
              const st = formatStatus(effectiveStatus, timelineEvents);
              const isLockedVip = Boolean(trade.isVip && !trade.isUnlocked);
              const rr = isLockedVip ? null : computeRR(trade);
              const isCopied = copiedId === trade.id;
              const isCalcOpen = openCalcId === trade.id && !isLockedVip;
              const isJournalOpen = openJournalId === trade.id && !isLockedVip;
              const isTimelineOpen =
                openTimelineId === trade.id && canViewTimeline;
              const isInviteOpen = inviteOpenId === trade.id && isLockedVip;
              const journalEntry = journalEntries[trade.id];

              const defaultSignalImg = getDefaultSignalImage(
                trade.side,
                trade.symbol,
                trade.orderType
              );
              const safeCustomSnap =
                !isLockedVip &&
                isSafeTradeImageUrl(trade.snapshotUrl) &&
                !isDefaultSignalImageUrl(trade.snapshotUrl)
                  ? trade.snapshotUrl!.trim()
                  : null;
              const safeOutcomeImg =
                !isLockedVip && isSafeTradeImageUrl(trade.outcomeImageUrl)
                  ? trade.outcomeImageUrl!.trim()
                  : null;
              const cardBannerUrl = safeCustomSnap ?? defaultSignalImg;
              const hasCharts =
                !isLockedVip &&
                Boolean(
                  safeCustomSnap ||
                    safeOutcomeImg ||
                    isSafeTradeImageUrl(trade.snapshotUrl)
                );

              const primaryTp = trade.tp1 || trade.tp2 || '';
              const sizing = isCalcOpen
                ? calculatePositionSizing(
                    trade.symbol,
                    trade.entryPrice,
                    trade.stopLoss,
                    primaryTp,
                    parseFloat(accountBalance),
                    parseFloat(riskPercent)
                  )
                : null;

              const mins = Math.max(
                1,
                Math.floor((currentTimeMs - trade.createdAt) / 60000)
              );
              const timeStr =
                mins < 60
                  ? `${mins}m ago`
                  : mins < 1440
                  ? `${Math.floor(mins / 60)}h ago`
                  : `${Math.floor(mins / 1440)}d ago`;

              const hasLiveRunningPips = Boolean(
                isRunningInProfit && liveMetrics && !liveMetrics.isLimitPending
              );
              const totalPips = hasLiveRunningPips
                ? liveMetrics!.floatingPips
                : (trade.partialPips ?? 0) + (trade.resultPips ?? 0);
              const pipsUnit = hasLiveRunningPips
                ? liveMetrics!.unitSuffix
                : 'pips';
              const hasDisplayablePips =
                hasLiveRunningPips ||
                ((trade.resultPips !== undefined ||
                  trade.partialPips !== undefined) &&
                  (trade.status !== 'IN_PROFIT' ||
                    (isRunningInProfit && totalPips > 0)));

              const isClosedTrade =
                trade.status === 'CLOSED_WIN' || trade.status === 'CLOSED_LOSS';
              const isClosedExpanded =
                !isClosedTrade ||
                !shouldCollapseClosedByDefault ||
                expandAllClosed ||
                expandedClosedIds.has(trade.id);

              const toggleClosedExpand = () => {
                if (expandAllClosed) {
                  const next = new Set(
                    filteredTrades
                      .filter(
                        (t) =>
                          (t.status === 'CLOSED_WIN' || t.status === 'CLOSED_LOSS') &&
                          t.id !== trade.id
                      )
                      .map((t) => t.id)
                  );
                  setExpandAllClosed(false);
                  setExpandedClosedIds(next);
                  return;
                }
                setExpandedClosedIds((prev) => {
                  const next = new Set(prev);
                  if (next.has(trade.id)) next.delete(trade.id);
                  else next.add(trade.id);
                  return next;
                });
              };

              if (!isClosedExpanded) {
                return (
                  <article
                    key={trade.id}
                    className="border border-[#1E2532] bg-[#0D1118] rounded-lg px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 self-start"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-white">
                          {trade.symbol}
                        </h3>
                        <span
                          className={`text-xs font-semibold ${
                            trade.side === 'BUY' ? 'text-[#10B981]' : 'text-[#EF4444]'
                          }`}
                        >
                          {trade.side}
                        </span>
                        <span className="text-xs font-mono text-[#6E7B8F]">
                          {trade.timeframe}
                        </span>
                        {trade.isVip && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#F59E0B]">
                            <Lock className="w-3 h-3" aria-hidden="true" />
                            VIP
                          </span>
                        )}
                        <span className={`text-xs font-semibold ${st.cls}`}>
                          · {st.label}
                        </span>
                        {hasDisplayablePips && (
                          <span
                            className={`text-xs font-mono font-semibold tabular-nums ${
                              totalPips >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
                            }`}
                          >
                            ({totalPips >= 0 ? '+' : ''}
                            {totalPips.toFixed(1)}p)
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#8B97A8]">
                        <span>{timeStr}</span>
                        <span
                          className="inline-flex items-center gap-1 text-[#10B981]"
                          title={`Published ${new Date(trade.createdAt).toLocaleString()}`}
                        >
                          <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                          Published
                        </span>
                        {trade.likes > 0 && (
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                            <Heart className="w-3 h-3 text-[#8B97A8]" aria-hidden="true" />
                            {trade.likes}
                          </span>
                        )}
                        {(trade.telegramReactionCount ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-1 text-[#C5D0DF]">
                            <Send className="w-3 h-3 text-[#38BDF8]" aria-hidden="true" />
                            {trade.telegramReactionSummary || trade.telegramReactionCount}
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={toggleClosedExpand}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-white rounded-md transition-colors cursor-pointer shrink-0"
                    >
                      <ChevronDown className="w-3.5 h-3.5 text-[#3B82F6]" aria-hidden="true" />
                      Expand
                    </button>
                  </article>
                );
              }

              return (
                <article
                  key={trade.id}
                  className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-5 flex flex-col justify-between gap-5"
                >
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2.5">
                          <h3 className="text-base font-bold text-white">
                            {trade.symbol}
                          </h3>
                          <span
                            className={`text-xs font-semibold ${
                              trade.side === 'BUY'
                                ? 'text-[#10B981]'
                                : 'text-[#EF4444]'
                            }`}
                          >
                            {trade.side}
                            {trade.orderType === 'LIMIT'
                              ? ' LIMIT'
                              : trade.orderType === 'MARKET'
                              ? ' · Market'
                              : ''}
                          </span>
                          <span className="text-xs font-mono text-[#6E7B8F]">
                            {trade.timeframe}
                          </span>
                          {trade.isVip && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#F59E0B]">
                              <Lock className="w-3 h-3" aria-hidden="true" />
                              VIP
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#8B97A8]">
                          <span className="text-[#C5D0DF]">
                            @{trade.authorName}
                          </span>
                          {trade.setupType !== 'Off' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{trade.setupType}</span>
                            </>
                          )}
                          {trade.riskPct &&
                            trade.riskPct.toLowerCase() !== 'off' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Risk {trade.riskPct}</span>
                              </>
                            )}
                          <span aria-hidden="true">·</span>
                          <span>{timeStr}</span>
                          <span
                            className="inline-flex items-center gap-1 text-[#10B981]"
                            title={`Published ${new Date(trade.createdAt).toLocaleString()}`}
                          >
                            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                            Verified publish
                          </span>
                        </div>
                      </div>

                      <div className="text-right shrink-0 flex flex-col items-end gap-1">
                        <div className={`text-xs font-semibold ${st.cls}`}>
                          {st.label}
                        </div>
                        {hasDisplayablePips && (
                          <div
                            className={`text-xs font-mono tabular-nums ${
                              totalPips >= 0
                                ? 'text-[#10B981]'
                                : 'text-[#EF4444]'
                            }`}
                          >
                            {totalPips >= 0 ? '+' : ''}
                            {totalPips.toFixed(1)} {pipsUnit}
                            {isRunningInProfit ? ' running' : ''}
                          </div>
                        )}
                        {trade.partialPips !== undefined &&
                          trade.partialPips > 0 &&
                          trade.resultPips !== undefined && (
                            <div className="text-[10px] font-mono tabular-nums text-[#8B97A8]">
                              (+{trade.partialPips.toFixed(1)}p partial)
                            </div>
                          )}
                        {isClosedTrade && shouldCollapseClosedByDefault && (
                          <button
                            type="button"
                            onClick={toggleClosedExpand}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8B97A8] hover:text-white cursor-pointer"
                          >
                            <ChevronUp className="w-3 h-3" aria-hidden="true" />
                            Collapse
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-3 py-3 border-y border-[#18202C] text-xs">
                      <div>
                        <div className="text-[11px] text-[#6E7B8F]">
                          {trade.orderType === 'LIMIT' ? 'Limit Entry' : 'Entry'}
                        </div>
                        <div
                          className={`mt-0.5 font-mono font-semibold tabular-nums ${
                            isLockedVip ? 'text-[#F59E0B]' : 'text-white'
                          }`}
                        >
                          {isLockedVip ? 'Locked' : trade.entryPrice}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#6E7B8F]">
                          Stop Loss
                        </div>
                        <div
                          className={`mt-0.5 font-mono font-semibold tabular-nums ${
                            isLockedVip ? 'text-[#F59E0B]' : 'text-[#EF4444]'
                          }`}
                        >
                          {isLockedVip ? 'Locked' : trade.stopLoss}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#6E7B8F]">
                          {isLockedVip
                            ? 'Take Profit'
                            : trade.tp1 && trade.tp2
                            ? 'TP1 / TP2'
                            : trade.tp1
                            ? 'Take Profit 1'
                            : 'Take Profit 2'}
                        </div>
                        {isLockedVip ? (
                          <div className="mt-0.5 font-mono font-semibold tabular-nums text-[#F59E0B]">
                            Locked
                          </div>
                        ) : trade.tp1 && trade.tp2 ? (
                          <>
                            <div className="mt-0.5 font-mono font-semibold tabular-nums text-[#10B981]">
                              {trade.tp1}
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-[#6E7B8F]">
                              {trade.tp2}
                            </div>
                          </>
                        ) : (
                          <div className="mt-0.5 font-mono font-semibold tabular-nums text-[#10B981]">
                            {trade.tp1 || trade.tp2 || '—'}
                          </div>
                        )}
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] text-[#6E7B8F]">
                          {trade.tp1
                            ? 'R:R (TP1)'
                            : trade.tp2
                            ? 'R:R (TP2)'
                            : 'R:R'}
                        </div>
                        <div className="mt-0.5 font-mono font-semibold tabular-nums text-[#E6EDF5]">
                          {rr ? `1 : ${rr.toFixed(2)}` : '—'}
                        </div>
                      </div>
                    </div>

                    {liveMetrics && (
                      <div className="px-3 py-2.5 bg-[#10151F] border border-[#1B2433] rounded-md space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <Activity
                              className="w-3.5 h-3.5 text-[#3B82F6]"
                              aria-hidden="true"
                            />
                            <span className="text-[#8B97A8]">Live Market</span>
                            <span className="font-mono font-semibold tabular-nums text-white">
                              {liveMetrics.formattedPrice}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 font-mono tabular-nums">
                            {liveMetrics.isLimitPending ? (
                              <span className="text-[#F59E0B]">
                                {liveMetrics.distanceToEntryPips.toFixed(1)}{' '}
                                {liveMetrics.unitSuffix} to Limit
                              </span>
                            ) : (
                              <span
                                className={
                                  liveMetrics.floatingPips >= 0
                                    ? 'text-[#10B981] font-semibold'
                                    : 'text-[#EF4444] font-semibold'
                                }
                              >
                                {liveMetrics.floatingPips >= 0 ? '+' : ''}
                                {liveMetrics.floatingPips.toFixed(1)}{' '}
                                {liveMetrics.unitSuffix} floating
                              </span>
                            )}
                            {liveMetrics.trigger === 'TP2_HIT' && (
                            <span className="text-[#10B981]">
                              · {typeof trade.tp2 === 'string' &&
                              Number.isFinite(Number(trade.tp2.replace(/,/g, '').trim())) &&
                              Number(trade.tp2.replace(/,/g, '').trim()) > 0
                                ? 'TP2 Zone Reached'
                                : 'Full Target Reached'}
                            </span>
                            )}
                            {liveMetrics.trigger === 'TP1_HIT' && (
                              <span className="text-[#10B981]">· TP1 Zone Reached</span>
                            )}
                            {liveMetrics.trigger === 'SL_HIT' && (
                              <span className="text-[#EF4444]">· SL Zone Touched</span>
                            )}
                            {liveMetrics.trigger === 'LIMIT_FILLED' && (
                              <span className="text-[#3B82F6]">· Limit Entry Reached</span>
                            )}
                          </div>
                        </div>

                        <div
                          className="relative h-1.5 bg-[#090C11] border border-[#1E2532] rounded-full overflow-hidden"
                          aria-hidden="true"
                        >
                          <div
                            className={`h-full transition-all duration-300 ${
                              liveMetrics.floatingPips >= 0
                                ? 'bg-[#10B981]'
                                : 'bg-[#EF4444]'
                            }`}
                            style={{ width: `${liveMetrics.progressPct}%` }}
                          />
                          <div
                            className="absolute inset-y-0 w-0.5 bg-white/80"
                            style={{ left: `${liveMetrics.entryMarkerPct}%` }}
                          />
                        </div>
                      </div>
                    )}

                    <div
                      className={`grid gap-2 ${
                        safeOutcomeImg
                          ? 'grid-cols-1 sm:grid-cols-2'
                          : 'grid-cols-1'
                      }`}
                    >
                      <div
                        data-keep-dark="true"
                        className="border border-[#1E2532] bg-[#090C11] rounded-md overflow-hidden"
                      >
                        {!isLockedVip ? (
                          <button
                            type="button"
                            onClick={() => setChartModalTrade(trade)}
                            className="block w-full cursor-pointer group focus:outline-none"
                            aria-label={`Inspect ${trade.symbol} ${trade.side} signal image`}
                          >
                            <img
                              src={cardBannerUrl}
                              alt={`${trade.symbol} ${trade.side} signal setup`}
                              referrerPolicy="no-referrer"
                              className="w-full max-h-44 object-contain bg-[#090C11] transition-transform duration-200 group-hover:scale-[1.01]"
                            />
                          </button>
                        ) : (
                          <img
                            src={cardBannerUrl}
                            alt={`${trade.symbol} ${trade.side} VIP signal`}
                            className="w-full max-h-44 object-contain bg-[#090C11]"
                          />
                        )}
                      </div>

                      {safeOutcomeImg && (
                        <div
                          data-keep-dark="true"
                          className="border border-[#10B981]/30 bg-[#090C11] rounded-md overflow-hidden flex flex-col justify-between"
                        >
                          <button
                            type="button"
                            onClick={() => setChartModalTrade(trade)}
                            className="block w-full cursor-pointer group focus:outline-none"
                            aria-label={`Inspect ${trade.symbol} ${
                              isRunningInProfit
                                ? 'profits running chart'
                                : 'outcome recap chart'
                            }`}
                          >
                            <img
                              src={safeOutcomeImg}
                              alt={`${trade.symbol} ${
                                isRunningInProfit
                                  ? 'profits running chart'
                                  : 'outcome recap chart'
                              }`}
                              referrerPolicy="no-referrer"
                              className="w-full max-h-36 object-contain bg-[#090C11] transition-transform duration-200 group-hover:scale-[1.01]"
                            />
                            <div className="px-2.5 py-1 text-[11px] font-semibold text-[#10B981] bg-[#0D131D] border-t border-[#1E2532] text-left">
                              {isRunningInProfit
                                ? 'Profits Running Chart'
                                : 'Outcome Recap Chart'}
                            </div>
                          </button>
                        </div>
                      )}
                    </div>

                    <p className="text-xs leading-relaxed text-[#A8B4C4]">
                      {trade.notes}
                    </p>

                    {/* Personal Journal Summary Line if logged */}
                    {journalEntry && journalEntry.taken && !isLockedVip && (
                      <div className="px-3 py-2 bg-[#101622] border border-[#1E2B3E] rounded-md flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#3B82F6]">
                            My Log · {journalEntry.outcome}
                          </span>
                          {journalEntry.lotSize && (
                            <span className="font-mono text-[#C5D0DF]">
                              · {journalEntry.lotSize} lots
                            </span>
                          )}
                          {journalEntry.personalPips !== undefined && (
                            <span
                              className={`font-mono font-semibold tabular-nums ${
                                journalEntry.personalPips >= 0
                                  ? 'text-[#10B981]'
                                  : 'text-[#EF4444]'
                              }`}
                            >
                              · {journalEntry.personalPips >= 0 ? '+' : ''}
                              {journalEntry.personalPips}p
                            </span>
                          )}
                        </div>
                        {journalEntry.note && (
                          <span className="text-[#8B97A8] truncate max-w-full">
                            {journalEntry.note}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Before & After Chart Markups */}
                    {hasCharts && (
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setChartCompareMode(
                              safeOutcomeImg ? 'slider' : 'split'
                            );
                            setChartModalTrade(trade);
                          }}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#3B82F6] hover:text-white transition-colors cursor-pointer"
                        >
                          <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                          {safeOutcomeImg
                            ? isRunningInProfit
                              ? 'Compare Entry & Profits Running Slider'
                              : 'Compare Before / After Slider'
                            : 'Inspect Entry Setup Chart'}
                        </button>
                      </div>
                    )}

                    {/* Expandable Trade Lifecycle Timeline */}
                    {isTimelineOpen && (
                      <div className="p-3.5 bg-[#101622] border border-[#1E293B] rounded-md space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-white">
                            Trade Lifecycle Timeline
                          </span>
                          <button
                            type="button"
                            onClick={() => setOpenTimelineId(null)}
                            className="text-[11px] text-[#8B97A8] hover:text-white cursor-pointer"
                          >
                            Close
                          </button>
                        </div>
                        <TradeTimelineList
                          events={timelineEvents}
                          onInspectImage={() => {
                            setChartCompareMode(
                              safeOutcomeImg ? 'slider' : 'split'
                            );
                            setChartModalTrade(trade);
                          }}
                          emptyLabel={
                            trade.notes
                              ? `Published setup: ${trade.notes}`
                              : 'Initial setup published on the desk.'
                          }
                        />
                      </div>
                    )}

                    {/* Inline VIP Invite Code Redemption Drawer */}
                    {isInviteOpen && onRedeemVipCode && (
                      <form
                        onSubmit={handleRedeemInlineCode}
                        className="p-3 bg-[#111621] border border-[#253042] rounded-md space-y-2"
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-white flex items-center gap-1.5">
                            <KeyRound
                              className="w-3.5 h-3.5 text-[#F59E0B]"
                              aria-hidden="true"
                            />
                            Redeem VIP Invite Code
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setInviteOpenId(null);
                              setInviteError(null);
                            }}
                            className="text-[#8B97A8] hover:text-white cursor-pointer"
                          >
                            Close
                          </button>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            maxLength={32}
                            value={inviteCodeInput}
                            onChange={(e) =>
                              setInviteCodeInput(e.target.value.toUpperCase())
                            }
                            placeholder="FBM-VIP-XXXX"
                            className="flex-1 bg-[#090C11] border border-[#1E2532] focus:border-[#3B82F6] rounded px-2.5 py-1.5 text-xs font-mono text-white placeholder-[#6E7B8F] outline-none uppercase"
                          />
                          <button
                            type="submit"
                            disabled={redeemingInvite || !inviteCodeInput.trim()}
                            className="px-3 py-1.5 text-xs font-semibold bg-[#F59E0B] hover:bg-[#D97706] disabled:opacity-50 text-[#090C11] rounded cursor-pointer whitespace-nowrap"
                          >
                            {redeemingInvite ? 'Unlocking...' : 'Unlock'}
                          </button>
                        </div>
                        {inviteError && (
                          <p className="text-[11px] text-[#EF4444]">
                            {inviteError}
                          </p>
                        )}
                      </form>
                    )}

                    {/* Per-Trade Lot Size Calculator */}
                    {isCalcOpen && (
                      <div className="p-3.5 bg-[#111621] border border-[#222D40] rounded-md space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-white">
                            Position Size &amp; Risk Calculator
                          </span>
                          <button
                            type="button"
                            onClick={() => setOpenCalcId(null)}
                            className="text-[11px] text-[#8B97A8] hover:text-white cursor-pointer"
                          >
                            Close
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] text-[#8B97A8] mb-1">
                              Account Balance ($)
                            </label>
                            <input
                              type="number"
                              min="10"
                              step="100"
                              value={accountBalance}
                              onChange={(e) =>
                                setAccountBalance(e.target.value)
                              }
                              className="w-full bg-[#090C11] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[#8B97A8] mb-1">
                              Risk %
                            </label>
                            <input
                              type="number"
                              min="0.1"
                              max="20"
                              step="0.25"
                              value={riskPercent}
                              onChange={(e) => setRiskPercent(e.target.value)}
                              className="w-full bg-[#090C11] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                            />
                          </div>
                        </div>

                        {sizing ? (
                          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#1C2433] text-xs">
                            <div>
                              <div className="text-[11px] text-[#6E7B8F]">
                                Recommended Size
                              </div>
                              <div className="font-mono font-bold tabular-nums text-[#3B82F6]">
                                {sizing.recommendedLots.toFixed(2)}{' '}
                                {sizing.unitLabel}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-[#6E7B8F]">
                                Risk ({sizing.stopDistanceLabel})
                              </div>
                              <div className="font-mono font-semibold tabular-nums text-[#EF4444]">
                                -${sizing.riskAmount.toFixed(2)}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-[11px] text-[#6E7B8F]">
                                {trade.tp1
                                  ? 'Est. TP1 Profit'
                                  : 'Est. TP2 Profit'}
                              </div>
                              <div className="font-mono font-semibold tabular-nums text-[#10B981]">
                                {sizing.projectedTp1Profit !== null
                                  ? `+$${sizing.projectedTp1Profit.toFixed(2)}`
                                  : '—'}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <p className="text-[11px] text-[#8B97A8]">
                            Enter a valid balance and risk percentage to size this setup.
                          </p>
                        )}
                      </div>
                    )}

                    {/* Per-Trade Personal Journal Drawer */}
                    {isJournalOpen && onSaveJournalEntry && (
                      <div className="p-3.5 bg-[#101622] border border-[#223044] rounded-md space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-white">
                            Personal Trade Journal
                          </span>
                          <div className="flex items-center gap-2.5">
                            {journalEntry && onDeleteJournalEntry && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await onDeleteJournalEntry(trade.id);
                                  setOpenJournalId(null);
                                }}
                                className="inline-flex items-center gap-1 text-[11px] text-[#EF4444] hover:underline cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" aria-hidden="true" />
                                Remove
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setOpenJournalId(null)}
                              className="text-[11px] text-[#8B97A8] hover:text-white cursor-pointer"
                            >
                              Close
                            </button>
                          </div>
                        </div>

                        <label className="flex items-center gap-2 text-xs text-white cursor-pointer">
                          <input
                            type="checkbox"
                            checked={journalTaken}
                            onChange={(e) => setJournalTaken(e.target.checked)}
                            className="accent-[#3B82F6]"
                          />
                          <span>I took this trade setup</span>
                        </label>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div>
                            <label className="block text-[11px] text-[#8B97A8] mb-1">
                              My Outcome
                            </label>
                            <select
                              value={journalOutcome}
                              onChange={(e) =>
                                setJournalOutcome(
                                  e.target.value as JournalOutcome
                                )
                              }
                              className="w-full bg-[#090C11] border border-[#1E2532] rounded px-2 py-1.5 text-xs text-white outline-none"
                            >
                              <option value="OPEN">Open</option>
                              <option value="WIN">Win</option>
                              <option value="LOSS">Loss</option>
                              <option value="BREAKEVEN">Breakeven</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] text-[#8B97A8] mb-1">
                              My Pips
                            </label>
                            <input
                              type="number"
                              step="0.1"
                              value={journalPips}
                              onChange={(e) => setJournalPips(e.target.value)}
                              placeholder="e.g. 32.5"
                              className="w-full bg-[#090C11] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[#8B97A8] mb-1">
                              Lot Size
                            </label>
                            <input
                              type="text"
                              maxLength={24}
                              value={journalLotSize}
                              onChange={(e) =>
                                setJournalLotSize(e.target.value)
                              }
                              placeholder="0.50"
                              className="w-full bg-[#090C11] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                            />
                          </div>
                        </div>

                        <input
                          type="text"
                          maxLength={500}
                          value={journalNote}
                          onChange={(e) => setJournalNote(e.target.value)}
                          placeholder="Personal execution note (entry fill, psychology, partial taken)..."
                          className="w-full bg-[#090C11] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs text-white placeholder-[#6E7B8F] outline-none"
                        />

                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={savingJournal}
                            onClick={() => handleJournalSave(trade)}
                            className="px-3.5 py-1.5 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white rounded cursor-pointer"
                          >
                            {savingJournal ? 'Saving...' : 'Save Journal Entry'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex flex-wrap items-center gap-3.5">
                      <button
                        type="button"
                        onClick={() => onToggleLikeTrade(trade)}
                        className={`inline-flex items-center gap-1.5 text-xs transition-colors cursor-pointer ${
                          trade.liked
                            ? 'text-[#EF4444]'
                            : 'text-[#8B97A8] hover:text-white'
                        }`}
                      >
                        <Heart
                          className={`w-3.5 h-3.5 ${
                            trade.liked ? 'fill-current' : ''
                          }`}
                          aria-hidden="true"
                        />
                        <span className="font-mono tabular-nums">
                          {trade.likes}
                        </span>
                      </button>

                      {(trade.telegramReactionCount ?? 0) > 0 && (
                        <span
                          title={`Telegram channel reactions (${trade.telegramReactionCount})`}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#101826] border border-[#1E2B3E] text-[11px] font-medium text-[#C5D0DF]"
                        >
                          <Send className="w-3 h-3 text-[#38BDF8]" aria-hidden="true" />
                          <span>
                            {trade.telegramReactionSummary || trade.telegramReactionCount}
                          </span>
                        </span>
                      )}

                      <span className="text-xs font-mono tabular-nums text-[#6E7B8F]">
                        {trade.copiedCount} copies
                      </span>

                      {onToggleSaveTrade && (
                        <button
                          type="button"
                          onClick={() => onToggleSaveTrade(trade)}
                          aria-label={
                            journalEntry?.bookmarked
                              ? 'Remove bookmark'
                              : 'Bookmark trade setup'
                          }
                          className={`inline-flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer ${
                            journalEntry?.bookmarked
                              ? 'text-[#3B82F6]'
                              : 'text-[#8B97A8] hover:text-white'
                          }`}
                        >
                          <Bookmark
                            className={`w-3.5 h-3.5 ${
                              journalEntry?.bookmarked ? 'fill-current' : ''
                            }`}
                            aria-hidden="true"
                          />
                          <span>
                            {journalEntry?.bookmarked ? 'Saved' : 'Save'}
                          </span>
                        </button>
                      )}

                      {!isLockedVip && (
                        <button
                          type="button"
                          onClick={() => setOpenCalcId(isCalcOpen ? null : trade.id)}
                          className={`inline-flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer ${
                            isCalcOpen
                              ? 'text-[#3B82F6]'
                              : 'text-[#8B97A8] hover:text-white'
                          }`}
                        >
                          <Calculator className="w-3.5 h-3.5" aria-hidden="true" />
                          Lot Calc
                        </button>
                      )}

                      {canViewTimeline && (
                        <button
                          type="button"
                          onClick={() =>
                            setOpenTimelineId(isTimelineOpen ? null : trade.id)
                          }
                          className={`inline-flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer ${
                            isTimelineOpen
                              ? 'text-[#3B82F6]'
                              : 'text-[#8B97A8] hover:text-white'
                          }`}
                        >
                          <History className="w-3.5 h-3.5" aria-hidden="true" />
                          Timeline
                          {(trade.timelineCount ?? timelineEvents.length) > 0
                            ? ` (${trade.timelineCount ?? timelineEvents.length})`
                            : ''}
                        </button>
                      )}

                      {!isLockedVip && onSaveJournalEntry && (
                        <button
                          type="button"
                          onClick={() =>
                            openJournalEditor(
                              trade,
                              sizing
                                ? sizing.recommendedLots.toFixed(2)
                                : undefined
                            )
                          }
                          className={`inline-flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer ${
                            journalEntry?.taken || isJournalOpen
                              ? 'text-[#10B981]'
                              : 'text-[#8B97A8] hover:text-white'
                          }`}
                        >
                          <NotebookPen
                            className="w-3.5 h-3.5"
                            aria-hidden="true"
                          />
                          {journalEntry?.taken ? 'Logged' : 'Log Trade'}
                        </button>
                      )}
                    </div>

                    {isLockedVip ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {onRedeemVipCode && (
                          <button
                            type="button"
                            onClick={() => {
                              setInviteError(null);
                              setInviteOpenId(isInviteOpen ? null : trade.id);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#C5D0DF] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <KeyRound
                              className="w-3.5 h-3.5 text-[#F59E0B]"
                              aria-hidden="true"
                            />
                            Invite Code
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={
                            requestingVip ||
                            (vipStatus === 'PENDING' && !isVipExpired)
                          }
                          onClick={handleVipAction}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                            vipStatus === 'PENDING' && !isVipExpired
                              ? 'bg-[#151D2B] border border-[#2C3A52] text-[#F59E0B] cursor-default'
                              : 'bg-[#F59E0B] hover:bg-[#D97706] text-[#090C11] cursor-pointer'
                          }`}
                        >
                          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                          {!isSignedIn
                            ? 'Sign In for VIP'
                            : requestingVip
                            ? 'Submitting...'
                            : isVipExpired
                            ? 'VIP Expired · Request Renewal'
                            : vipStatus === 'PENDING'
                            ? 'VIP Pending'
                            : vipStatus === 'REVOKED'
                            ? 'VIP Revoked · Request Renewal'
                            : 'Request VIP'}
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleCopy(
                              trade,
                              sizing
                                ? `Size: ${sizing.recommendedLots.toFixed(2)} ${sizing.unitLabel} ($${sizing.riskAmount.toFixed(2)} risk)`
                                : undefined
                            )
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                            isCopied
                              ? 'bg-[#10B981]/15 border border-[#10B981] text-[#10B981]'
                              : 'bg-[#131924] hover:bg-[#1C2533] border border-[#1E2532] text-white'
                          }`}
                        >
                          {isCopied ? (
                            <>
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              Copy Levels
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShareModalTradeId(trade.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                          Generate Card
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Before & After Chart Comparison Modal + Trade Lifecycle Timeline */}
      {chartModalTrade && (
        <div
          className="fbm-backdrop fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Before and After Chart Markup"
        >
          <div className="fbm-modal-panel w-full max-w-4xl bg-[#0D1118] border border-[#253042] rounded-lg overflow-hidden max-h-[90vh] flex flex-col shadow-2xl">
            <div className="px-5 py-4 border-b border-[#1E2532] flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-bold text-white">
                {chartModalTrade.symbol} ({chartModalTrade.side} ·{' '}
                {chartModalTrade.timeframe}) — Charts &amp; Lifecycle
              </div>
              <div className="flex items-center gap-3">
                {isSafeTradeImageUrl(chartModalTrade.outcomeImageUrl) && (
                  <div className="flex items-center gap-1 bg-[#10141C] p-0.5 rounded border border-[#1E2532]">
                    <button
                      type="button"
                      onClick={() => setChartCompareMode('slider')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer ${
                        chartCompareMode === 'slider'
                          ? 'bg-[#1A2332] text-white'
                          : 'text-[#8B97A8] hover:text-white'
                      }`}
                    >
                      <MoveHorizontal className="w-3 h-3" aria-hidden="true" />
                      Slider
                    </button>
                    <button
                      type="button"
                      onClick={() => setChartCompareMode('split')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer ${
                        chartCompareMode === 'split'
                          ? 'bg-[#1A2332] text-white'
                          : 'text-[#8B97A8] hover:text-white'
                      }`}
                    >
                      <Columns2 className="w-3 h-3" aria-hidden="true" />
                      Side by Side
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setChartModalTrade(null)}
                  aria-label="Close chart comparison"
                  className="text-[#8B97A8] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 space-y-6 overflow-y-auto">
              {(() => {
                const modalSnapUrl =
                  isSafeTradeImageUrl(chartModalTrade.snapshotUrl) &&
                  !isDefaultSignalImageUrl(chartModalTrade.snapshotUrl)
                    ? chartModalTrade.snapshotUrl!.trim()
                    : getDefaultSignalImage(
                        chartModalTrade.side,
                        chartModalTrade.symbol,
                        chartModalTrade.orderType
                      );
                const hasAfter = isSafeTradeImageUrl(
                  chartModalTrade.outcomeImageUrl
                );
                const chartModalQuote =
                  liveQuotes[chartModalTrade.symbol.trim().toUpperCase()] ??
                  liveQuotes[chartModalTrade.symbol];
                const chartModalLiveMetrics = calculateLiveTradeMetrics(
                  chartModalTrade,
                  chartModalQuote?.price
                );
                const chartModalRunningInProfit = isTradeRunningInProfit(
                  chartModalTrade,
                  chartModalLiveMetrics
                );
                const afterLabel = chartModalRunningInProfit
                  ? 'After · Profits Running'
                  : 'After · Outcome Recap';

                if (hasAfter && chartCompareMode === 'slider') {
                  return (
                    <BeforeAfterChartSlider
                      beforeUrl={modalSnapUrl}
                      afterUrl={chartModalTrade.outcomeImageUrl!.trim()}
                      beforeLabel="Before · Entry Setup"
                      afterLabel={afterLabel}
                      symbol={chartModalTrade.symbol}
                    />
                  );
                }

                return (
                  <div
                    className={`grid grid-cols-1 ${
                      hasAfter ? 'md:grid-cols-2' : ''
                    } gap-5`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-white">
                          Before: Entry Setup Chart
                        </span>
                        <a
                          href={modalSnapUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#3B82F6] hover:text-white"
                        >
                          Open Source
                          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </a>
                      </div>
                      <div className="border border-[#1E2532] bg-[#090C11] rounded-md overflow-hidden aspect-video flex items-center justify-center">
                        <img
                          src={modalSnapUrl}
                          alt={`${chartModalTrade.symbol} entry setup chart`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain"
                        />
                      </div>
                    </div>

                    {hasAfter && (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#10B981]">
                            {chartModalRunningInProfit
                              ? 'Profits Running Chart'
                              : 'After: Outcome Recap Chart'}
                          </span>
                          <a
                            href={chartModalTrade.outcomeImageUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#3B82F6] hover:text-white"
                          >
                            Open Source
                            <ArrowUpRight
                              className="w-3.5 h-3.5"
                              aria-hidden="true"
                            />
                          </a>
                        </div>
                        <div className="border border-[#1E2532] bg-[#090C11] rounded-md overflow-hidden aspect-video flex items-center justify-center">
                          <img
                            src={chartModalTrade.outcomeImageUrl}
                            alt={
                              chartModalRunningInProfit
                                ? `${chartModalTrade.symbol} profits running chart`
                                : `${chartModalTrade.symbol} outcome recap chart`
                            }
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="pt-4 border-t border-[#1E2532] space-y-3">
                <div className="text-xs font-semibold text-white">
                  Trade Lifecycle Timeline
                </div>
                <TradeTimelineList
                  events={tradeTimelines[chartModalTrade.id] ?? []}
                  emptyLabel={
                    chartModalTrade.notes
                      ? `Initial setup: ${chartModalTrade.notes}`
                      : 'No timeline updates recorded yet.'
                  }
                />
              </div>
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        <ShareCardModal
          isOpen={Boolean(shareModalTrade)}
          onClose={() => setShareModalTradeId(null)}
          trade={shareModalTrade}
          liveMetrics={shareModalLiveMetrics}
          closedOutcomeHint={
            shareModalTrade?.status === 'CLOSED_WIN'
              ? getClosedOutcomeLabel(
                  tradeTimelines[shareModalTrade.id] ?? []
                ) ?? undefined
              : undefined
          }
        />
      </Suspense>
    </section>
  );
};
