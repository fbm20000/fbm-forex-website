import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Check,
  Code2,
  Copy,
  Edit3,
  Eye,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CampaignCategory,
  CampaignExecutionMode,
  CampaignFrequency,
  ScheduledCampaign,
  ScheduledCampaignMessage,
} from '../types/trading';
import {
  CloudinaryUploadPurpose,
  isSafeHttpsImageUrl,
} from '../utils/forexMath';
import {
  buildFormattedCampaignAlert,
  buildGoogleAppsScriptCode,
  CAMPAIGN_CATEGORY_META,
  DAY_OF_WEEK_OPTIONS,
  formatScheduledTime,
  TIMEZONE_OPTIONS,
} from '../utils/scheduleMath';

interface ScheduledCampaignsPanelProps {
  campaigns: ScheduledCampaign[];
  campaignMessages: Record<string, ScheduledCampaignMessage[]>;
  telegramConfigured: boolean;
  cloudinaryConfigured?: boolean;
  onUploadOwnerImage: (
    file: File,
    purpose: CloudinaryUploadPurpose
  ) => Promise<string>;
  onCreateCampaign: (input: {
    name: string;
    category: CampaignCategory;
    executionMode: CampaignExecutionMode;
    frequency: CampaignFrequency;
    intervalDays: number;
    dayOfWeek: number;
    timeOfDay: string;
    timezone: string;
    starterMessages?: Array<{
      title: string;
      body: string;
      ctaLabel?: string;
      ctaUrl?: string;
      imageUrl?: string;
    }>;
  }) => Promise<void>;
  onUpdateCampaign: (
    campaign: ScheduledCampaign,
    updates: {
      name?: string;
      category?: CampaignCategory;
      enabled?: boolean;
      executionMode?: CampaignExecutionMode;
      frequency?: CampaignFrequency;
      intervalDays?: number;
      dayOfWeek?: number;
      timeOfDay?: string;
      timezone?: string;
      nextIndex?: number;
    }
  ) => Promise<void>;
  onDeleteCampaign: (campaignId: string) => Promise<void>;
  onSaveCampaignMessage: (
    campaignId: string,
    input: {
      title: string;
      body: string;
      ctaLabel?: string;
      ctaUrl?: string;
      imageUrl?: string;
      active?: boolean;
    },
    existingMsg?: ScheduledCampaignMessage
  ) => Promise<void>;
  onDeleteCampaignMessage: (campaignId: string, msgId: string) => Promise<void>;
  onReorderCampaignMessage: (
    campaignId: string,
    msgId: string,
    direction: 'up' | 'down'
  ) => Promise<void>;
  onDispatchCampaignNext: (campaign: ScheduledCampaign) => Promise<boolean>;
}

const EXNESS_REFERRAL_URL = 'https://one.exnessonelink.com/a/swx16of88w';

interface StarterCampaignMessage {
  title: string;
  body: string;
  ctaLabel?: string;
  ctaUrl?: string;
}

const STARTER_BROKER_MESSAGES: StarterCampaignMessage[] = [
  {
    title: 'Exness Instant Withdrawals — Access Profits in Seconds',
    body: 'No waiting days for payouts. With Exness, automated 24/7 withdrawals process in seconds across cards, crypto, and local payment methods—keeping your trading capital liquid whenever you need it.',
    ctaLabel: 'Open Exness Account',
    ctaUrl: EXNESS_REFERRAL_URL,
  },
  {
    title: 'Ultra-Tight Spreads from 0.0 Pips on Gold & Majors',
    body: 'Precision entries protect your R:R on every fbm forex setup. Trade XAUUSD, EURUSD, and GBPUSD on Exness Raw Spread, Zero, or Standard accounts with tight, stable pricing and transparent execution.',
    ctaLabel: 'Start Trading with Exness',
    ctaUrl: EXNESS_REFERRAL_URL,
  },
  {
    title: 'Fast Execution & Swap-Free Trading During Key Sessions',
    body: 'Execute London & New York setups cleanly with deep liquidity, fast order execution, negative balance protection, and swap-free status on Gold, major pairs, and indices.',
    ctaLabel: 'Register on Exness',
    ctaUrl: EXNESS_REFERRAL_URL,
  },
  {
    title: 'Exness Accounts for Every Stage — Cent to Raw ECN',
    body: 'Whether you are compounding a smaller balance on Standard Cent or scaling full lots on Raw Spread & Pro, Exness offers flexible leverage, 24/7 support, and multi-regulated security.',
    ctaLabel: 'Claim Your Exness Account',
    ctaUrl: EXNESS_REFERRAL_URL,
  },
];

const STARTER_MOTIVATION_MESSAGES: StarterCampaignMessage[] = [
  {
    title: 'Protect Capital First, Profits Follow Discipline',
    body: 'One A+ setup with strict 1% risk beats ten forced trades. Stay patient, wait for confirmation on your timeframe, and let edge play out across the week.',
  },
  {
    title: 'Wait for Your Level — Never Chase Candle Wicks',
    body: 'Professional execution means letting price come to your predefined entry zone. If a move leaves without a clean retest, protect your mindset and wait for the next London or New York setup.',
  },
  {
    title: 'Losses Are Business Expenses When Risk Is Fixed',
    body: 'A controlled stop-loss never hurts a funded mindset—overleveraging does. Keep position sizing identical on every setup so one winning R:R trade covers multiple planned stops.',
  },
  {
    title: 'Secure Partials at TP1 & Manage Stress-Free',
    body: 'Paying yourself at TP1 and moving stops to breakeven turns emotional trades into calm runner management. Protect realized gains first, then let runners capture expanded session moves.',
  },
  {
    title: 'Review Your Journal Before Taking New Exposure',
    body: 'Consistency comes from tracking pairs, sessions, and execution notes—not chasing every alert. Audit your open risk first and keep leverage aligned with account equity.',
  },
];

const STARTER_WEEKLY_RECAP_MESSAGES: StarterCampaignMessage[] = [
  {
    title: 'fbm forex Weekly Desk Wrap & Performance Audit',
    body: 'Another structured week in the markets. Below is our verified desk summary across XAUUSD, EURUSD, and BTCUSD setups—stay disciplined with risk sizing heading into Monday London open.',
    ctaLabel: 'Trade with Tight Spreads on Exness',
    ctaUrl: EXNESS_REFERRAL_URL,
  },
  {
    title: 'Weekend Desk Check — Execution & Consistency Recap',
    body: 'Markets reward patience and strict stop-loss discipline. Review this week’s verified desk outcomes below, mark clean key levels ahead of Sunday open, and avoid over-sizing on Monday gaps.',
    ctaLabel: 'Open Exness Partner Account',
    ctaUrl: EXNESS_REFERRAL_URL,
  },
];

export const ScheduledCampaignsPanel: React.FC<ScheduledCampaignsPanelProps> = ({
  campaigns,
  campaignMessages,
  telegramConfigured,
  cloudinaryConfigured,
  onUploadOwnerImage,
  onCreateCampaign,
  onUpdateCampaign,
  onDeleteCampaign,
  onSaveCampaignMessage,
  onDeleteCampaignMessage,
  onReorderCampaignMessage,
  onDispatchCampaignNext,
}) => {
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(
    null
  );
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('Weekly Broker Recommendation');
  const [newCategory, setNewCategory] = useState<CampaignCategory>(
    'BROKER_RECOMMENDATION'
  );
  const [newMode, setNewMode] =
    useState<CampaignExecutionMode>('EXTERNAL_24_7');
  const [newFrequency, setNewFrequency] = useState<CampaignFrequency>('WEEKLY');
  const [newIntervalDays, setNewIntervalDays] = useState('7');
  const [newDayOfWeek, setNewDayOfWeek] = useState(0);
  const [newTimeOfDay, setNewTimeOfDay] = useState('18:00');
  const [newTimezone, setNewTimezone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  });

  const activeCampaign = useMemo(() => {
    if (campaigns.length === 0) return null;
    return (
      campaigns.find((c) => c.id === selectedCampaignId) ?? campaigns[0]
    );
  }, [campaigns, selectedCampaignId]);

  // Schedule editor local state synced when switching campaign
  const [editingScheduleForId, setEditingScheduleForId] = useState<
    string | null
  >(null);
  const [schedForm, setSchedForm] = useState({
    name: '',
    category: 'BROKER_RECOMMENDATION' as CampaignCategory,
    executionMode: 'EXTERNAL_24_7' as CampaignExecutionMode,
    frequency: 'WEEKLY' as CampaignFrequency,
    intervalDays: '7',
    dayOfWeek: 0,
    timeOfDay: '18:00',
    timezone: 'UTC',
  });
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [sendingNext, setSendingNext] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showTelegramPreview, setShowTelegramPreview] = useState(false);
  const [showScriptModal, setShowScriptModal] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  // Message composer state
  const [msgComposerOpen, setMsgComposerOpen] = useState(false);
  const [editingMsg, setEditingMsg] =
    useState<ScheduledCampaignMessage | null>(null);
  const [msgTitle, setMsgTitle] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [msgCtaLabel, setMsgCtaLabel] = useState('');
  const [msgCtaUrl, setMsgCtaUrl] = useState('');
  const [msgImageUrl, setMsgImageUrl] = useState('');
  const [msgUploadBusy, setMsgUploadBusy] = useState(false);
  const [msgError, setMsgError] = useState<string | null>(null);
  const [savingMsg, setSavingMsg] = useState(false);

  const openScheduleEditor = (c: ScheduledCampaign) => {
    setEditingScheduleForId(c.id);
    setSchedForm({
      name: c.name,
      category: c.category,
      executionMode: c.executionMode,
      frequency: c.frequency,
      intervalDays: String(c.intervalDays || 7),
      dayOfWeek: c.dayOfWeek,
      timeOfDay: c.timeOfDay,
      timezone: c.timezone,
    });
  };

  const [loadingPreset, setLoadingPreset] = useState(false);

  const openNewMsgComposer = () => {
    setEditingMsg(null);
    setMsgTitle('');
    setMsgBody('');
    setMsgCtaLabel(
      activeCampaign?.category === 'MOTIVATION'
        ? ''
        : 'Open Exness Account'
    );
    setMsgCtaUrl(
      activeCampaign?.category === 'BROKER_RECOMMENDATION' ||
        activeCampaign?.category === 'WEEKLY_RECAP'
        ? EXNESS_REFERRAL_URL
        : ''
    );
    setMsgImageUrl('');
    setMsgError(null);
    setMsgComposerOpen(true);
  };

  const handleLoadCategoryPreset = async (category: CampaignCategory) => {
    if (!activeCampaign) return;
    const templates =
      category === 'MOTIVATION'
        ? STARTER_MOTIVATION_MESSAGES
        : category === 'WEEKLY_RECAP'
        ? STARTER_WEEKLY_RECAP_MESSAGES
        : STARTER_BROKER_MESSAGES;
    setLoadingPreset(true);
    try {
      const existingTitles = new Set(
        currentMessages.map((m) => m.title.trim().toLowerCase())
      );
      for (const tpl of templates) {
        if (!existingTitles.has(tpl.title.trim().toLowerCase())) {
          await onSaveCampaignMessage(activeCampaign.id, {
            title: tpl.title,
            body: tpl.body,
            ctaLabel: tpl.ctaLabel,
            ctaUrl: tpl.ctaUrl,
            active: true,
          });
        }
      }
    } finally {
      setLoadingPreset(false);
    }
  };

  const openEditMsgComposer = (m: ScheduledCampaignMessage) => {
    setEditingMsg(m);
    setMsgTitle(m.title);
    setMsgBody(m.body);
    setMsgCtaLabel(m.ctaLabel || '');
    setMsgCtaUrl(m.ctaUrl || '');
    setMsgImageUrl(m.imageUrl || '');
    setMsgError(null);
    setMsgComposerOpen(true);
  };

  const handleUploadMsgImage = async (file: File) => {
    setMsgError(null);
    setMsgUploadBusy(true);
    try {
      const url = await onUploadOwnerImage(file, 'desk-post');
      setMsgImageUrl(url);
    } catch (err) {
      setMsgError(
        err instanceof Error ? err.message : 'Unable to upload image.'
      );
    } finally {
      setMsgUploadBusy(false);
    }
  };

  const handleSaveMsgSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCampaign) return;
    if (msgTitle.trim().length < 2 || msgBody.trim().length < 5) {
      setMsgError('Enter a headline (2+ chars) and message body (5+ chars).');
      return;
    }
    if (msgCtaUrl.trim() && !/^https:\/\/[^\s]+$/i.test(msgCtaUrl.trim())) {
      setMsgError('Referral / CTA link must start with https://');
      return;
    }
    if (msgImageUrl.trim() && !isSafeHttpsImageUrl(msgImageUrl.trim())) {
      setMsgError('Image URL must start with https://');
      return;
    }

    setSavingMsg(true);
    setMsgError(null);
    try {
      await onSaveCampaignMessage(
        activeCampaign.id,
        {
          title: msgTitle,
          body: msgBody,
          ctaLabel: msgCtaLabel,
          ctaUrl: msgCtaUrl,
          imageUrl: msgImageUrl,
        },
        editingMsg ?? undefined
      );
      setMsgComposerOpen(false);
      setEditingMsg(null);
    } finally {
      setSavingMsg(false);
    }
  };

  const handleQuickCreateBrokerRotation = async () => {
    setCreating(true);
    try {
      await onCreateCampaign({
        name: 'Weekly Broker Recommendation',
        category: 'BROKER_RECOMMENDATION',
        executionMode: 'EXTERNAL_24_7',
        frequency: 'WEEKLY',
        intervalDays: 7,
        dayOfWeek: 0,
        timeOfDay: '18:00',
        timezone: newTimezone,
        starterMessages: STARTER_BROKER_MESSAGES,
      });
    } finally {
      setCreating(false);
    }
  };

  const handleQuickCreateMotivationRotation = async () => {
    setCreating(true);
    try {
      await onCreateCampaign({
        name: 'Trader Mindset & Discipline Rotation',
        category: 'MOTIVATION',
        executionMode: 'EXTERNAL_24_7',
        frequency: 'EVERY_N_DAYS',
        intervalDays: 3,
        dayOfWeek: 1,
        timeOfDay: '08:00',
        timezone: newTimezone,
        starterMessages: STARTER_MOTIVATION_MESSAGES,
      });
    } finally {
      setCreating(false);
    }
  };

  const handleQuickCreateWeeklyRecap = async () => {
    setCreating(true);
    try {
      await onCreateCampaign({
        name: 'Weekly Desk Performance Recap',
        category: 'WEEKLY_RECAP',
        executionMode: 'APP_AUTO',
        frequency: 'WEEKLY',
        intervalDays: 7,
        dayOfWeek: 5,
        timeOfDay: '19:00',
        timezone: newTimezone,
        starterMessages: STARTER_WEEKLY_RECAP_MESSAGES,
      });
    } finally {
      setCreating(false);
    }
  };

  const handleCreateCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newName.trim().length < 2) return;
    setCreating(true);
    try {
      await onCreateCampaign({
        name: newName,
        category: newCategory,
        executionMode: newMode,
        frequency: newFrequency,
        intervalDays: Math.min(90, Math.max(1, parseInt(newIntervalDays, 10) || 7)),
        dayOfWeek: newDayOfWeek,
        timeOfDay: newTimeOfDay,
        timezone: newTimezone,
        starterMessages:
          newCategory === 'BROKER_RECOMMENDATION'
            ? STARTER_BROKER_MESSAGES
            : newCategory === 'MOTIVATION'
            ? STARTER_MOTIVATION_MESSAGES
            : newCategory === 'WEEKLY_RECAP'
            ? STARTER_WEEKLY_RECAP_MESSAGES
            : [
                {
                  title: 'Weekly Desk Reminder — Stick to Your Risk Plan',
                  body: 'Review upcoming high-impact macro news on the website before entering positions this week.',
                },
              ],
      });
      setShowCreateForm(false);
    } finally {
      setCreating(false);
    }
  };

  const currentMessages = useMemo(() => {
    if (!activeCampaign) return [];
    return [...(campaignMessages[activeCampaign.id] ?? [])].sort(
      (a, b) => a.sortOrder - b.sortOrder
    );
  }, [activeCampaign, campaignMessages]);

  const activePool = useMemo(() => {
    const enabled = currentMessages.filter((m) => m.active);
    return enabled.length > 0 ? enabled : currentMessages;
  }, [currentMessages]);

  const nextUpMessage =
    activeCampaign && activePool.length > 0
      ? activePool[activeCampaign.nextIndex % activePool.length]
      : null;

  const gasCode = useMemo(() => {
    if (!activeCampaign) return '';
    return buildGoogleAppsScriptCode(activeCampaign, currentMessages);
  }, [activeCampaign, currentMessages]);

  const handleCopyScript = async () => {
    if (!gasCode) return;
    try {
      await navigator.clipboard.writeText(gasCode);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2500);
    } catch {
      // Fallback handled by manual select
    }
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">
            Automated Rotating Telegram Campaigns
          </h2>
          <p className="text-xs text-[#8B97A8] mt-0.5">
            Schedule recurring broker recommendations (and future motivations) that automatically rotate through your message pool on your custom day, time, and timezone.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!campaigns.some((c) => c.category === 'BROKER_RECOMMENDATION') && (
            <button
              type="button"
              disabled={creating}
              onClick={handleQuickCreateBrokerRotation}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-white rounded-md cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              {creating ? 'Creating...' : 'Quick-Start Broker Rotation'}
            </button>
          )}
          {!campaigns.some((c) => c.category === 'MOTIVATION') && (
            <button
              type="button"
              disabled={creating}
              onClick={handleQuickCreateMotivationRotation}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#131924] hover:bg-[#1B2434] border border-[#243044] disabled:opacity-50 text-[#C5D0DF] rounded-md cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              {creating ? 'Creating...' : 'Quick-Start Motivation (5)'}
            </button>
          )}
          {!campaigns.some((c) => c.category === 'WEEKLY_RECAP') && (
            <button
              type="button"
              disabled={creating}
              onClick={handleQuickCreateWeeklyRecap}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#131924] hover:bg-[#1B2434] border border-[#243044] disabled:opacity-50 text-[#C5D0DF] rounded-md cursor-pointer whitespace-nowrap"
            >
              <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
              {creating ? 'Creating...' : 'Quick-Start Weekly Recap'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded-md cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            New Campaign
          </button>
        </div>
      </div>

      {showCreateForm && (
        <form
          onSubmit={handleCreateCustomSubmit}
          className="p-5 border border-[#253042] bg-[#0D1118] rounded-lg space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">
              Create Rotating Broadcast Campaign
            </h3>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="text-[#8B97A8] hover:text-white cursor-pointer"
              aria-label="Close new campaign form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-[#8B97A8]">Campaign Name</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Weekly Broker Recommendation"
                className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[#8B97A8]">Category</span>
              <select
                value={newCategory}
                onChange={(e) =>
                  setNewCategory(e.target.value as CampaignCategory)
                }
                className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
              >
                <option value="BROKER_RECOMMENDATION">
                  Broker Recommendation
                </option>
                <option value="MOTIVATION">Motivation &amp; Mindset</option>
                <option value="WEEKLY_RECAP">
                  Weekly Performance Recap (Auto-Stats)
                </option>
                <option value="MARKET_NOTE">Market Note / Desk Promo</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[#8B97A8]">Automation Engine</span>
              <select
                value={newMode}
                onChange={(e) =>
                  setNewMode(e.target.value as CampaignExecutionMode)
                }
                className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
              >
                <option value="EXTERNAL_24_7">
                  24/7 Free Runner (Google Apps Script)
                </option>
                <option value="APP_AUTO">
                  Built-in App Auto-Send (Owner Tab)
                </option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[#8B97A8]">Frequency</span>
              <select
                value={newFrequency}
                onChange={(e) =>
                  setNewFrequency(e.target.value as CampaignFrequency)
                }
                className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
              >
                <option value="WEEKLY">Every Week</option>
                <option value="DAILY">Every Day</option>
                <option value="EVERY_N_DAYS">Every N Days</option>
              </select>
            </label>

            {newFrequency === 'WEEKLY' && (
              <label className="space-y-1">
                <span className="text-[#8B97A8]">Day of Week</span>
                <select
                  value={newDayOfWeek}
                  onChange={(e) => setNewDayOfWeek(Number(e.target.value))}
                  className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
                >
                  {DAY_OF_WEEK_OPTIONS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {newFrequency === 'EVERY_N_DAYS' && (
              <label className="space-y-1">
                <span className="text-[#8B97A8]">Repeat Every (Days)</span>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={newIntervalDays}
                  onChange={(e) => setNewIntervalDays(e.target.value)}
                  className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
                />
              </label>
            )}

            <label className="space-y-1">
              <span className="text-[#8B97A8]">Send Time (24h)</span>
              <input
                type="time"
                required
                value={newTimeOfDay}
                onChange={(e) => setNewTimeOfDay(e.target.value)}
                className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
              />
            </label>

            <label className="space-y-1 sm:col-span-2 lg:col-span-1">
              <span className="text-[#8B97A8]">Timezone</span>
              <select
                value={newTimezone}
                onChange={(e) => setNewTimezone(e.target.value)}
                className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
              >
                {!TIMEZONE_OPTIONS.some((t) => t.value === newTimezone) && (
                  <option value={newTimezone}>{newTimezone}</option>
                )}
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz.value} value={tz.value}>
                    {tz.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-3 py-1.5 text-xs text-[#8B97A8] hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-1.5 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white rounded cursor-pointer"
            >
              {creating ? 'Creating...' : 'Create Campaign'}
            </button>
          </div>
        </form>
      )}

      {campaigns.length === 0 ? (
        <div className="p-10 border border-[#1E2532] bg-[#0D1118] rounded-lg text-center space-y-3">
          <CalendarClock
            className="w-8 h-8 text-[#3B82F6] mx-auto"
            aria-hidden="true"
          />
          <div className="text-sm font-semibold text-white">
            No Scheduled Rotation Campaigns Yet
          </div>
          <p className="text-xs text-[#8B97A8] max-w-lg mx-auto leading-relaxed">
            Use the quick-start buttons above to launch an automated Exness Broker Rotation (4 messages), a Trader Motivation pool (5 messages), or a Weekly Performance Recap that pulls live verified desk metrics.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Campaign Switcher Strip */}
          <div className="flex flex-wrap items-center gap-2">
            {campaigns.map((c) => {
              const isSelected = activeCampaign?.id === c.id;
              const catMeta = CAMPAIGN_CATEGORY_META[c.category];
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedCampaignId(c.id);
                    setEditingScheduleForId(null);
                    setMsgComposerOpen(false);
                    setConfirmDeleteId(null);
                  }}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'bg-[#1A2332] border-[#3B82F6] text-white'
                      : 'bg-[#0D1118] border-[#1E2532] text-[#8B97A8] hover:text-white'
                  }`}
                >
                  <span>{catMeta?.label ?? c.category}</span>
                  <span className="text-[#6E7B8F]">·</span>
                  <span>{c.name}</span>
                  <span
                    className={`text-[10px] font-mono ${
                      c.enabled ? 'text-[#10B981]' : 'text-[#F59E0B]'
                    }`}
                  >
                    {c.enabled ? 'ACTIVE' : 'PAUSED'}
                  </span>
                </button>
              );
            })}
          </div>

          {activeCampaign && (
            <>
              {/* Active Campaign Overview & Schedule */}
              <div className="p-5 border border-[#1E2532] bg-[#0D1118] rounded-lg space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-[#3B82F6]">
                        {CAMPAIGN_CATEGORY_META[activeCampaign.category]?.label}
                      </span>
                      <span className="text-[#6E7B8F]">·</span>
                      <span
                        className={`font-mono font-semibold ${
                          activeCampaign.enabled
                            ? 'text-[#10B981]'
                            : 'text-[#F59E0B]'
                        }`}
                      >
                        {activeCampaign.enabled ? 'ACTIVE' : 'PAUSED'}
                      </span>
                      <span className="text-[#6E7B8F]">·</span>
                      <span className="text-[#8B97A8]">
                        {activeCampaign.executionMode === 'EXTERNAL_24_7'
                          ? '24/7 Free Script Runner'
                          : 'Built-in App Auto-Send'}
                      </span>
                    </div>
                    <h3 className="text-lg font-bold text-white">
                      {activeCampaign.name}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateCampaign(activeCampaign, {
                          enabled: !activeCampaign.enabled,
                        })
                      }
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border cursor-pointer whitespace-nowrap ${
                        activeCampaign.enabled
                          ? 'bg-[#131924] border-[#F59E0B]/40 text-[#F59E0B] hover:bg-[#1E1A12]'
                          : 'bg-[#131924] border-[#10B981]/40 text-[#10B981] hover:bg-[#0E241E]'
                      }`}
                    >
                      {activeCampaign.enabled ? (
                        <>
                          <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          Pause
                        </>
                      ) : (
                        <>
                          <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          Resume
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        editingScheduleForId === activeCampaign.id
                          ? setEditingScheduleForId(null)
                          : openScheduleEditor(activeCampaign)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-white rounded cursor-pointer whitespace-nowrap"
                    >
                      <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                      Edit Schedule
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowScriptModal(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#131924] hover:bg-[#1B2434] border border-[#3B82F6]/50 text-[#3B82F6] rounded cursor-pointer whitespace-nowrap"
                    >
                      <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
                      24/7 Free Script Setup
                    </button>

                    <button
                      type="button"
                      disabled={sendingNext || currentMessages.length === 0}
                      onClick={async () => {
                        setSendingNext(true);
                        try {
                          await onDispatchCampaignNext(activeCampaign);
                        } finally {
                          setSendingNext(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-white rounded cursor-pointer whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      {sendingNext ? 'Sending...' : 'Send Next Now'}
                    </button>
                  </div>
                </div>

                {/* Schedule Metrics Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#1E2532] bg-[#090C11] rounded-md divide-y lg:divide-y-0 lg:divide-x divide-[#1E2532] text-xs">
                  <div className="p-3.5">
                    <div className="text-[#8B97A8]">Schedule Cadence</div>
                    <div className="mt-1 font-mono font-semibold text-white">
                      {activeCampaign.frequency === 'WEEKLY'
                        ? `Every ${
                            DAY_OF_WEEK_OPTIONS.find(
                              (d) => d.value === activeCampaign.dayOfWeek
                            )?.label ?? 'Week'
                          } · ${activeCampaign.timeOfDay}`
                        : activeCampaign.frequency === 'DAILY'
                        ? `Daily · ${activeCampaign.timeOfDay}`
                        : `Every ${activeCampaign.intervalDays}d · ${activeCampaign.timeOfDay}`}
                    </div>
                  </div>
                  <div className="p-3.5">
                    <div className="text-[#8B97A8]">
                      Next Scheduled ({activeCampaign.timezone})
                    </div>
                    <div className="mt-1 font-mono tabular-nums font-semibold text-[#3B82F6]">
                      {formatScheduledTime(
                        activeCampaign.nextRunAtMs,
                        activeCampaign.timezone
                      )}
                    </div>
                  </div>
                  <div className="p-3.5">
                    <div className="text-[#8B97A8]">Rotation Position</div>
                    <div className="mt-1 font-mono tabular-nums font-semibold text-white">
                      {activePool.length > 0
                        ? `#${(activeCampaign.nextIndex % activePool.length) + 1} of ${activePool.length} active`
                        : '0 messages'}
                    </div>
                  </div>
                  <div className="p-3.5">
                    <div className="text-[#8B97A8]">Sent History</div>
                    <div className="mt-1 font-mono tabular-nums font-semibold text-[#C5D0DF]">
                      {activeCampaign.totalSentCount} sent
                      {activeCampaign.lastSentAtMs
                        ? ` · ${new Date(
                            activeCampaign.lastSentAtMs
                          ).toLocaleDateString()}`
                        : ''}
                    </div>
                  </div>
                </div>

                {/* Explanation banner for 24/7 Free Mode vs App Auto */}
                <div className="p-3.5 border border-[#1E2532] bg-[#090C11] rounded-md flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="text-[#A8B4C4]">
                    {activeCampaign.executionMode === 'EXTERNAL_24_7' ? (
                      <>
                        <strong className="text-white">
                          24/7 Free Script Mode Active:
                        </strong>{' '}
                        Google Apps Script runs on your Google account even when this site sleeps, so browser auto-send is paused to prevent duplicates. Click{' '}
                        <button
                          type="button"
                          onClick={() => setShowScriptModal(true)}
                          className="text-[#3B82F6] hover:underline font-semibold cursor-pointer"
                        >
                          24/7 Free Script Setup
                        </button>{' '}
                        after editing messages to copy the updated script.
                      </>
                    ) : (
                      <>
                        <strong className="text-white">
                          Built-in App Auto-Send Active:
                        </strong>{' '}
                        Automatically sends and rotates whenever Owner Studio is open and the scheduled time arrives
                        {!telegramConfigured
                          ? ' (Configure TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID in Secrets first).'
                          : '.'}
                      </>
                    )}
                  </div>

                  {confirmDeleteId === activeCampaign.id ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[#EF4444]">Delete campaign?</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteCampaign(activeCampaign.id);
                          setConfirmDeleteId(null);
                        }}
                        className="px-2.5 py-1 bg-[#EF4444] text-white font-semibold rounded cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 text-[#8B97A8] hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(activeCampaign.id)}
                      className="inline-flex items-center gap-1 text-[#8B97A8] hover:text-[#EF4444] cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Delete Campaign
                    </button>
                  )}
                </div>

                {/* Inline Schedule Editor */}
                {editingScheduleForId === activeCampaign.id && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setSavingSchedule(true);
                      try {
                        await onUpdateCampaign(activeCampaign, {
                          name: schedForm.name,
                          category: schedForm.category,
                          executionMode: schedForm.executionMode,
                          frequency: schedForm.frequency,
                          intervalDays:
                            parseInt(schedForm.intervalDays, 10) || 7,
                          dayOfWeek: schedForm.dayOfWeek,
                          timeOfDay: schedForm.timeOfDay,
                          timezone: schedForm.timezone,
                        });
                        setEditingScheduleForId(null);
                      } finally {
                        setSavingSchedule(false);
                      }
                    }}
                    className="p-4 border border-[#253042] bg-[#090C11] rounded-md space-y-4"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                      <label className="space-y-1">
                        <span className="text-[#8B97A8]">Campaign Name</span>
                        <input
                          type="text"
                          required
                          minLength={2}
                          maxLength={80}
                          value={schedForm.name}
                          onChange={(e) =>
                            setSchedForm((p) => ({ ...p, name: e.target.value }))
                          }
                          className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
                        />
                      </label>

                      <label className="space-y-1">
                        <span className="text-[#8B97A8]">Category</span>
                        <select
                          value={schedForm.category}
                          onChange={(e) =>
                            setSchedForm((p) => ({
                              ...p,
                              category: e.target.value as CampaignCategory,
                            }))
                          }
                          className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
                        >
                          <option value="BROKER_RECOMMENDATION">
                            Broker Recommendation
                          </option>
                          <option value="MOTIVATION">
                            Motivation &amp; Mindset
                          </option>
                          <option value="WEEKLY_RECAP">
                            Weekly Performance Recap (Auto-Stats)
                          </option>
                          <option value="MARKET_NOTE">Market Note</option>
                        </select>
                      </label>

                      <label className="space-y-1">
                        <span className="text-[#8B97A8]">Execution Mode</span>
                        <select
                          value={schedForm.executionMode}
                          onChange={(e) =>
                            setSchedForm((p) => ({
                              ...p,
                              executionMode: e.target
                                .value as CampaignExecutionMode,
                            }))
                          }
                          className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
                        >
                          <option value="EXTERNAL_24_7">
                            24/7 Free Runner (Google Apps Script)
                          </option>
                          <option value="APP_AUTO">
                            Built-in App Auto-Send (Owner Tab)
                          </option>
                        </select>
                      </label>

                      <label className="space-y-1">
                        <span className="text-[#8B97A8]">Frequency</span>
                        <select
                          value={schedForm.frequency}
                          onChange={(e) =>
                            setSchedForm((p) => ({
                              ...p,
                              frequency: e.target.value as CampaignFrequency,
                            }))
                          }
                          className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
                        >
                          <option value="WEEKLY">Every Week</option>
                          <option value="DAILY">Every Day</option>
                          <option value="EVERY_N_DAYS">Every N Days</option>
                        </select>
                      </label>

                      {schedForm.frequency === 'WEEKLY' && (
                        <label className="space-y-1">
                          <span className="text-[#8B97A8]">Day of Week</span>
                          <select
                            value={schedForm.dayOfWeek}
                            onChange={(e) =>
                              setSchedForm((p) => ({
                                ...p,
                                dayOfWeek: Number(e.target.value),
                              }))
                            }
                            className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
                          >
                            {DAY_OF_WEEK_OPTIONS.map((d) => (
                              <option key={d.value} value={d.value}>
                                {d.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}

                      {schedForm.frequency === 'EVERY_N_DAYS' && (
                        <label className="space-y-1">
                          <span className="text-[#8B97A8]">Every N Days</span>
                          <input
                            type="number"
                            min={1}
                            max={90}
                            value={schedForm.intervalDays}
                            onChange={(e) =>
                              setSchedForm((p) => ({
                                ...p,
                                intervalDays: e.target.value,
                              }))
                            }
                            className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
                          />
                        </label>
                      )}

                      <label className="space-y-1">
                        <span className="text-[#8B97A8]">Send Time (24h)</span>
                        <input
                          type="time"
                          required
                          value={schedForm.timeOfDay}
                          onChange={(e) =>
                            setSchedForm((p) => ({
                              ...p,
                              timeOfDay: e.target.value,
                            }))
                          }
                          className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
                        />
                      </label>

                      <label className="space-y-1">
                        <span className="text-[#8B97A8]">Timezone</span>
                        <select
                          value={schedForm.timezone}
                          onChange={(e) =>
                            setSchedForm((p) => ({
                              ...p,
                              timezone: e.target.value,
                            }))
                          }
                          className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
                        >
                          {!TIMEZONE_OPTIONS.some(
                            (t) => t.value === schedForm.timezone
                          ) && (
                            <option value={schedForm.timezone}>
                              {schedForm.timezone}
                            </option>
                          )}
                          {TIMEZONE_OPTIONS.map((tz) => (
                            <option key={tz.value} value={tz.value}>
                              {tz.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingScheduleForId(null)}
                        className="px-3 py-1.5 text-xs text-[#8B97A8] hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingSchedule}
                        className="px-4 py-1.5 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white rounded cursor-pointer"
                      >
                        {savingSchedule ? 'Saving...' : 'Save Schedule'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Live Telegram Preview Toggle for Next Up */}
                {nextUpMessage && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => setShowTelegramPreview((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#3B82F6] hover:text-white cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      {showTelegramPreview
                        ? 'Hide Telegram Preview'
                        : `Preview Next Up (${nextUpMessage.title.slice(0, 38)}${
                            nextUpMessage.title.length > 38 ? '…' : ''
                          })`}
                    </button>
                    {showTelegramPreview && (
                      <pre className="p-3.5 bg-[#090C11] border border-[#1E2532] rounded-md text-[11px] font-mono text-[#C5D0DF] whitespace-pre-wrap leading-relaxed">
                        {
                          buildFormattedCampaignAlert({
                            category: activeCampaign.category,
                            title: nextUpMessage.title,
                            body: nextUpMessage.body,
                            ctaLabel: nextUpMessage.ctaLabel,
                            ctaUrl: nextUpMessage.ctaUrl,
                          }).plainText
                        }
                      </pre>
                    )}
                  </div>
                )}
              </div>

              {/* Rotation Message Pool */}
              <div className="p-5 border border-[#1E2532] bg-[#0D1118] rounded-lg space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Rotation Message Pool ({currentMessages.length})
                    </h3>
                    <p className="text-xs text-[#8B97A8] mt-0.5">
                      Each scheduled send automatically picks the message marked{' '}
                      <strong className="text-[#10B981]">NEXT UP</strong> and advances to the next one in order.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(activeCampaign.category === 'BROKER_RECOMMENDATION' ||
                      activeCampaign.category === 'MOTIVATION' ||
                      activeCampaign.category === 'WEEKLY_RECAP') && (
                      <button
                        type="button"
                        disabled={loadingPreset}
                        onClick={() =>
                          handleLoadCategoryPreset(activeCampaign.category)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[#10B981]/40 text-[#34D399] disabled:opacity-50 rounded cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                        {loadingPreset
                          ? 'Adding Pool...'
                          : activeCampaign.category === 'MOTIVATION'
                          ? 'Add Motivation Pool (5)'
                          : activeCampaign.category === 'WEEKLY_RECAP'
                          ? 'Add Recap Pool (2)'
                          : 'Add Exness Pool (4)'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={openNewMsgComposer}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      Add Rotation Message
                    </button>
                  </div>
                </div>

                {msgComposerOpen && (
                  <form
                    onSubmit={handleSaveMsgSubmit}
                    className="p-4 border border-[#253042] bg-[#090C11] rounded-md space-y-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white">
                        {editingMsg
                          ? 'Edit Rotation Message'
                          : 'Add New Rotation Message'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setMsgComposerOpen(false);
                          setEditingMsg(null);
                        }}
                        className="text-[#8B97A8] hover:text-white cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-[#8B97A8]">Headline / Title</span>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={140}
                        value={msgTitle}
                        onChange={(e) => setMsgTitle(e.target.value)}
                        placeholder="e.g. Raw Spread ECN Account — Tight Execution"
                        className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[#8B97A8]">Message Body</span>
                      <textarea
                        rows={3}
                        required
                        minLength={5}
                        maxLength={1500}
                        value={msgBody}
                        onChange={(e) => setMsgBody(e.target.value)}
                        placeholder="Write the recommendation details or trading motivation..."
                        className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none resize-none"
                      />
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="space-y-1">
                        <span className="text-[#8B97A8]">
                          Button Label (Optional)
                        </span>
                        <input
                          type="text"
                          maxLength={48}
                          value={msgCtaLabel}
                          onChange={(e) => setMsgCtaLabel(e.target.value)}
                          placeholder="Open Broker Account"
                          className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[#8B97A8]">
                          Referral / CTA URL (Optional, https://)
                        </span>
                        <input
                          type="url"
                          maxLength={500}
                          value={msgCtaUrl}
                          onChange={(e) => setMsgCtaUrl(e.target.value)}
                          placeholder="https://your-broker-link.com/ref"
                          className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
                        />
                      </label>
                    </div>

                    <div className="space-y-1">
                      <span className="text-[#8B97A8] block">
                        Optional Banner Image URL (https://)
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="url"
                          maxLength={500}
                          value={msgImageUrl}
                          onChange={(e) => setMsgImageUrl(e.target.value)}
                          placeholder="https://..."
                          className="flex-1 min-w-[200px] bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-white outline-none"
                        />
                        {cloudinaryConfigured && (
                          <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#C5D0DF] rounded cursor-pointer whitespace-nowrap">
                            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                            {msgUploadBusy ? 'Uploading...' : 'Upload Banner'}
                            <input
                              type="file"
                              accept="image/*"
                              disabled={msgUploadBusy}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) void handleUploadMsgImage(file);
                                e.target.value = '';
                              }}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>
                    </div>

                    {msgError && (
                      <p className="text-xs text-[#EF4444]" role="alert">
                        {msgError}
                      </p>
                    )}

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setMsgComposerOpen(false);
                          setEditingMsg(null);
                        }}
                        className="px-3 py-1.5 text-xs text-[#8B97A8] hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingMsg || msgUploadBusy}
                        className="px-4 py-1.5 text-xs font-semibold bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-white rounded cursor-pointer"
                      >
                        {savingMsg
                          ? 'Saving...'
                          : editingMsg
                          ? 'Save Message'
                          : 'Add to Rotation'}
                      </button>
                    </div>
                  </form>
                )}

                {currentMessages.length === 0 ? (
                  <p className="text-xs text-[#8B97A8] py-4 text-center">
                    No messages in this rotation pool yet. Click Add Rotation Message above.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {currentMessages.map((m, idx) => {
                      const isNextUp = nextUpMessage?.id === m.id;
                      return (
                        <div
                          key={m.id}
                          className={`p-4 border rounded-md space-y-2 ${
                            isNextUp
                              ? 'bg-[#0C1615] border-[#10B981]/50'
                              : m.active
                              ? 'bg-[#090C11] border-[#1E2532]'
                              : 'bg-[#090C11] border-[#1E2532] opacity-60'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                                <span className="text-[#8B97A8]">
                                  #{idx + 1}
                                </span>
                                {isNextUp && (
                                  <span className="text-[#10B981] font-bold">
                                    · NEXT UP IN ROTATION
                                  </span>
                                )}
                                {!m.active && (
                                  <span className="text-[#F59E0B] font-semibold">
                                    · SKIPPED
                                  </span>
                                )}
                                {m.ctaUrl && (
                                  <span className="text-[#3B82F6]">
                                    · CTA Link Attached
                                  </span>
                                )}
                                {m.imageUrl && (
                                  <span className="text-[#C5D0DF]">
                                    · Banner Attached
                                  </span>
                                )}
                              </div>
                              <div className="text-sm font-semibold text-white">
                                {m.title}
                              </div>
                              <p className="text-xs text-[#A8B4C4] whitespace-pre-wrap leading-relaxed">
                                {m.body}
                              </p>
                              {m.ctaUrl && (
                                <div className="text-[11px] font-mono text-[#3B82F6] truncate">
                                  Button: {m.ctaLabel || 'Open Link'} →{' '}
                                  {m.ctaUrl}
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() =>
                                  onReorderCampaignMessage(
                                    activeCampaign.id,
                                    m.id,
                                    'up'
                                  )
                                }
                                aria-label="Move up"
                                className="p-1.5 bg-[#131924] hover:bg-[#1B2434] disabled:opacity-30 border border-[#243044] text-[#C5D0DF] rounded cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === currentMessages.length - 1}
                                onClick={() =>
                                  onReorderCampaignMessage(
                                    activeCampaign.id,
                                    m.id,
                                    'down'
                                  )
                                }
                                aria-label="Move down"
                                className="p-1.5 bg-[#131924] hover:bg-[#1B2434] disabled:opacity-30 border border-[#243044] text-[#C5D0DF] rounded cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onSaveCampaignMessage(
                                    activeCampaign.id,
                                    {
                                      title: m.title,
                                      body: m.body,
                                      ctaLabel: m.ctaLabel,
                                      ctaUrl: m.ctaUrl,
                                      imageUrl: m.imageUrl,
                                      active: !m.active,
                                    },
                                    m
                                  )
                                }
                                className="px-2.5 py-1.5 text-[11px] font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#C5D0DF] rounded cursor-pointer whitespace-nowrap"
                              >
                                {m.active ? 'Skip' : 'Activate'}
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditMsgComposer(m)}
                                className="px-2.5 py-1.5 text-[11px] font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-white rounded cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onDeleteCampaignMessage(
                                    activeCampaign.id,
                                    m.id
                                  )
                                }
                                aria-label="Delete message"
                                className="p-1.5 bg-[#131924] hover:bg-[#2A151A] border border-[#243044] text-[#EF4444] rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* 24/7 Free Google Apps Script Setup Modal */}
      {showScriptModal && activeCampaign && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="24/7 Free Google Apps Script Setup"
          onClick={() => setShowScriptModal(false)}
          className="fbm-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="fbm-modal-panel w-full max-w-3xl bg-[#0D1118] border border-[#253042] rounded-xl p-6 space-y-4 shadow-2xl max-h-[90vh] flex flex-col"
          >
            <div className="flex items-center justify-between border-b border-[#1E2532] pb-3">
              <div>
                <h3 className="text-base font-bold text-white">
                  24/7 Free Automatic Runner (Google Apps Script)
                </h3>
                <p className="text-xs text-[#8B97A8] mt-0.5">
                  Runs directly on your free Google account even when your browser is closed and this site sleeps.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowScriptModal(false)}
                aria-label="Close modal"
                className="p-2 text-[#8B97A8] hover:text-white bg-[#131924] border border-[#1E2532] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 bg-[#090C11] border border-[#1E2532] rounded-md text-xs text-[#C5D0DF] space-y-1.5">
              <div>
                <strong className="text-white">Step 1:</strong> Go to{' '}
                <span className="font-mono text-[#3B82F6]">
                  script.google.com
                </span>{' '}
                (signed into your Google account) and click{' '}
                <strong>New project</strong>.
              </div>
              <div>
                <strong className="text-white">Step 2:</strong> Replace the empty editor code with the script below and paste your{' '}
                <span className="font-mono text-white">BOT_TOKEN</span> and{' '}
                <span className="font-mono text-white">CHAT_ID</span>.
              </div>
              <div>
                <strong className="text-white">Step 3:</strong> Save, pick{' '}
                <span className="font-mono text-[#10B981]">
                  installScheduleTrigger
                </span>{' '}
                in the top function dropdown, and click <strong>Run</strong> once to authorize. Google will fire it automatically on your schedule (within ~15 min of your target time) and rotate through all {activePool.length} messages!
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs font-mono text-[#8B97A8]">
                Pre-loaded with {activePool.length} message(s) ·{' '}
                {activeCampaign.frequency} · {activeCampaign.timeOfDay}{' '}
                {activeCampaign.timezone}
              </span>
              <button
                type="button"
                onClick={handleCopyScript}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded cursor-pointer whitespace-nowrap"
              >
                {copiedScript ? (
                  <>
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    Copied Script!
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Copy 24/7 Script
                  </>
                )}
              </button>
            </div>

            <pre className="flex-1 overflow-auto p-4 bg-[#090C11] border border-[#1E2532] rounded-md text-[11px] font-mono text-[#E2E8F0] leading-relaxed select-all">
              {gasCode}
            </pre>
          </div>
        </div>
      )}
    </section>
  );
};
