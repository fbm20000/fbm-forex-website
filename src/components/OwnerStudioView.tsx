import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BellRing,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  History,
  Image as ImageIcon,
  ImagePlus,
  KeyRound,
  Lock,
  Mail,
  MessageSquare,
  Plus,
  Radio,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Upload,
  Users,
  Volume2,
  VolumeX,
  X,
  XOctagon,
  Zap,
} from 'lucide-react';
import { PRESET_SYMBOLS } from '../data/marketSeed';
import {
  formatGhanaMacroTime,
  parseGhanaDateTimeInput,
} from '../utils/economicCalendar';
import {
  AlertDispatch,
  AlertSubscriber,
  CampaignCategory,
  CampaignExecutionMode,
  CampaignFrequency,
  CommunityPost,
  EconomicEvent,
  EventCurrency,
  LiveChatMessage,
  LiveChatSession,
  LiveMarketQuote,
  MacroAlertAdminStatus,
  MacroAlertDestination,
  MacroAlertSettings,
  OrderSide,
  OrderType,
  OutlookTimeframe,
  OwnerDraft,
  ScheduledCampaign,
  ScheduledCampaignMessage,
  SetupType,
  SharedTrade,
  SocialChannel,
  SocialPlatform,
  TelegramAlertConfigStatus,
  TelegramTargetChannel,
  Timeframe,
  TradeStatus,
  TradeTimelineEvent,
  VipInvite,
  VipMember,
  VipStatus,
} from '../types/trading';
import {
  calculateLiveTradeMetrics,
  calculateTradePipsSummary,
  CloudinaryUploadPurpose,
  computePriceAtPipOffset,
  getDefaultSignalImage,
  isDefaultSignalImageUrl,
  isSafeHttpsImageUrl,
  isSafeTradeImageUrl,
  LiveTradeMetrics,
  uploadChartImageToStorage,
} from '../utils/forexMath';
import {
  getClosedOutcomeLabel,
  getDisplayTradeStatus,
  isTradeRunningInProfit,
} from '../utils/tradeStatus';
import {
  buildFormattedRecapAlert,
  buildFormattedTradeAlert,
  type TradeAlertOutcomeHint,
} from '../utils/telegramPreview';
import { formatRemainingCountdown } from '../utils/time';
import { getLiveQuoteAgeMs, isLiveQuoteFresh } from '../utils/quoteFreshness';
import { ShareCardModal } from './ShareCardModal';
import { ScheduledCampaignsPanel } from './ScheduledCampaignsPanel';
import { ShareRecapCardData } from '../utils/shareCardCanvas';
import { TradeTimelineList } from './TradeTimelineList';

interface OwnerStudioViewProps {
  ownerEmail: string;
  liveTrades: SharedTrade[];
  drafts: OwnerDraft[];
  livePosts: CommunityPost[];
  channels: SocialChannel[];
  hasFirestoreChannels: boolean;
  subscribers: AlertSubscriber[];
  vipMembers: VipMember[];
  vipInvites: VipInvite[];
  economicEvents: EconomicEvent[];
  manualEventIds?: string[];
  calendarSyncMeta?: {
    syncedAt: number;
    provider: string;
    loading: boolean;
  };
  onRefreshCalendar?: () => void;
  onToggleEventPause?: (
    event: EconomicEvent,
    notifyTelegram?: boolean
  ) => Promise<void>;
  macroAlertAdminStatus: MacroAlertAdminStatus | null;
  macroAlertAdminLoading: boolean;
  onRefreshMacroAlertAdmin: () => Promise<void>;
  onSaveMacroAlertSettings: (settings: MacroAlertSettings) => Promise<void>;
  onRetryMacroAlertDelivery: (
    eventId: string,
    destination: MacroAlertDestination
  ) => Promise<void>;
  onSendMacroAlertNow: (eventId: string) => Promise<void>;
  alertDispatches: AlertDispatch[];
  alertConfigStatus: TelegramAlertConfigStatus | null;
  registeredUserCount: number | null;
  registeredUserCountLoading: boolean;
  onRefreshRegisteredUserCount: () => Promise<void>;
  liveQuotes?: Record<string, LiveMarketQuote>;
  tradeTimelines?: Record<string, TradeTimelineEvent[]>;
  soundAlertsEnabled?: boolean;
  browserAlertsEnabled?: boolean;
  onToggleSoundAlerts?: () => void;
  onRequestBrowserAlerts?: () => void;
  onToggleAutoTrigger?: (trade: SharedTrade) => Promise<void>;
  onSubscribeTimeline?: (tradeId: string) => () => void;
  onUploadOwnerImage: (
    file: File,
    purpose: CloudinaryUploadPurpose
  ) => Promise<string>;
  onSwitchToPublic: () => void;
  onOpenPublishModal: () => void;
  onUpdateTradeDetails: (
    trade: SharedTrade,
    updates: {
      orderType: OrderType;
      setupType: SetupType;
      entryPrice: string;
      stopLoss: string;
      tp1?: string;
      tp2?: string;
      riskPct: string;
      notes: string;
      snapshotUrl?: string;
      outcomeImageUrl?: string;
      isVip: boolean;
      telegramTarget?: TelegramTargetChannel;
      autoTriggerAlerts?: boolean;
      autoProfitAlertEnabled?: boolean;
      autoProfitPips?: number;
      autoProfitMoveSlBe?: boolean;
      autoTp1MoveSlBe?: boolean;
      autoNearTp1Enabled?: boolean;
      autoNearTp2Enabled?: boolean;
      autoNearTpBufferPips?: number;
      notifyTelegram?: boolean;
      includeLinks?: boolean;
      resetToActive?: boolean;
      editExistingTelegram?: boolean;
    }
  ) => Promise<void>;
  onUpdateTradeStatus: (
    trade: SharedTrade,
    status: TradeStatus,
    resultPips?: number,
    notifyTelegram?: boolean,
    options?: {
      includeLinks?: boolean;
      notes?: string;
      moveSlToBreakeven?: boolean;
      outcomeImageUrl?: string | null;
      partialPips?: number;
      orderType?: OrderType;
      preserveTriggerLocks?: boolean;
      outcomeHint?: TradeAlertOutcomeHint;
      dispatchEventKind?: 'NEAR_TP1' | 'NEAR_TP2';
      floatingPips?: number;
      nearTpRemainingPips?: number;
    }
  ) => Promise<unknown>;
  onDeleteTrade: (trade: SharedTrade) => Promise<void>;
  onBroadcastTradeAlert: (
    trade: SharedTrade,
    includeLinks?: boolean,
    targetChannelOverride?: TelegramTargetChannel
  ) => Promise<string | null>;
  onBroadcastRecap: (input: {
    periodLabel: string;
    totalClosed: number;
    wins: number;
    losses: number;
    winRatePct: number;
    netPips: number;
    topPair?: string;
    topPairPips?: number;
    deskNote?: string;
    includeLinks?: boolean;
  }) => Promise<string | null>;
  onSendTestAlert: (
    targetChannel?: TelegramTargetChannel
  ) => Promise<{
    telegramStatus: AlertDispatch['telegramStatus'];
    vipTelegramStatus?: AlertDispatch['telegramStatus'];
    emailStatus: AlertDispatch['emailStatus'];
    telegramError?: string;
    vipTelegramError?: string;
    emailError?: string;
  } | null>;
  onRefreshAlertStatus: () => Promise<void>;
  onSetupTelegramWebhook?: (
    action: 'SET_WEBHOOK' | 'DELETE_WEBHOOK'
  ) => Promise<void>;
  telegramReactionSyncMeta?: {
    configured: boolean;
    mode: string;
    lastPolledAt: number;
    error: string | null;
  } | null;

  onSaveDraft: (draft: {
    id?: string;
    symbol: string;
    side: OrderSide;
    orderType: OrderType;
    timeframe: Timeframe;
    setupType: SetupType;
    entryPrice?: string;
    stopLoss?: string;
    tp1?: string;
    tp2?: string;
    riskPct?: string;
    notes: string;
    privateNote?: string;
    snapshotUrl?: string;
    outcomeImageUrl?: string;
    isVip: boolean;
    telegramTarget?: TelegramTargetChannel;
  }) => Promise<void>;
  onPublishDraft: (
    draft: OwnerDraft,
    notifyTelegram?: boolean,
    includeLinks?: boolean,
    targetChannelOverride?: TelegramTargetChannel
  ) => Promise<void>;
  onDeleteDraft: (draftId: string) => Promise<void>;
  onCreateDeskPost: (post: {
    channelPlatform: SocialPlatform;
    symbol: string;
    timeframe: OutlookTimeframe;
    bias?: 'Bullish' | 'Bearish' | 'Neutral';
    headline?: string;
    body: string;
    imageUrl?: string;
    scheduledPublishAt?: number;
    isScheduled?: boolean;
    notifyTelegram?: boolean;
    telegramTarget?: TelegramTargetChannel;
  }) => Promise<void>;
  onUpdateDeskPost: (
    postId: string,
    updates: {
      channelPlatform: SocialPlatform;
      symbol: string;
      timeframe: OutlookTimeframe;
      bias?: 'Bullish' | 'Bearish' | 'Neutral';
      headline?: string;
      body: string;
      imageUrl?: string;
      scheduledPublishAt?: number;
      isScheduled?: boolean;
    }
  ) => Promise<void>;
  onPublishScheduledDeskPost?: (post: CommunityPost) => Promise<void>;
  onDeleteDeskPost: (postId: string) => Promise<void>;
  onUpdateVipStatus: (
    uid: string,
    status: VipStatus,
    durationDays?: number,
    telegramUsernameOverride?: string
  ) => Promise<void>;
  onUpdateVipTelegramInfo?: (
    uid: string,
    telegramUsername: string
  ) => Promise<void>;
  onRefreshVipInviteLink?: (uid: string) => Promise<void>;
  onDeleteVipMember: (uid: string) => Promise<void>;
  onCreateVipInvite: (durationDays: number, customCode?: string) => Promise<void>;
  onDeleteVipInvite: (code: string) => Promise<void>;
  onSaveEconomicEvent: (event: {
    currency: EventCurrency;
    impact: 'HIGH' | 'MEDIUM';
    title: string;
    scheduledAt: string;
    forecast?: string;
    previous?: string;
    pauseTrading: boolean;
    notifyTelegram?: boolean;
    includeWebsiteLink?: boolean;
  }) => Promise<void>;
  onDeleteEconomicEvent: (eventId: string) => Promise<void>;
  onUpdateChannel: (
    channelId: string,
    updates: {
      handle: string;
      url: string;
      description: string;
      followers: number;
      cadence: string;
    }
  ) => Promise<void>;
  onSyncDefaultChannels: () => Promise<void>;
  onDeleteSubscriber: (subId: string) => Promise<void>;
  activeTab: StudioTab;
  onChangeTab: (tab: StudioTab) => void;
  chatSessions: LiveChatSession[];
  selectedChatSessionId: string | null;
  chatMessages: LiveChatMessage[];
  nowMs: number;
  onSelectChatSession: (sessionId: string) => void;
  onCreateChatSession: (input: {
    title: string;
    topic: string;
    durationMinutes: number;
    notifyTelegram?: boolean;
  }) => Promise<void>;
  onExtendChatSession: (
    session: LiveChatSession,
    extraMinutes: number
  ) => Promise<void>;
  onEndChatSession: (session: LiveChatSession) => Promise<void>;
  onDeleteChatSession: (sessionId: string) => Promise<void>;
  onSendChatMessage: (
    session: LiveChatSession,
    body: string,
    replyTarget?: LiveChatMessage | null,
    imageUrl?: string
  ) => Promise<void>;
  onDeleteChatMessage: (sessionId: string, messageId: string) => Promise<void>;
  scheduledCampaigns: ScheduledCampaign[];
  campaignMessages: Record<string, ScheduledCampaignMessage[]>;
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

export type StudioTab =
  | 'trades'
  | 'livechat'
  | 'drafts'
  | 'vip'
  | 'calendar'
  | 'posts'
  | 'socials'
  | 'campaigns';

const STUDIO_TAB_ORDER: StudioTab[] = [
  'trades',
  'livechat',
  'drafts',
  'vip',
  'calendar',
  'posts',
  'campaigns',
  'socials',
];

const PLATFORMS: SocialPlatform[] = [
  'Telegram',
  'X',
  'TradingView',
  'YouTube',
  'Instagram',
  'Discord',
];

const CURRENCIES: EventCurrency[] = [
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'AUD',
  'CAD',
  'CHF',
  'ALL',
];

const OUTLOOK_TIMEFRAMES: OutlookTimeframe[] = [
  '5m',
  '15m',
  '30m',
  '1H',
  '4H',
  '1D',
  '1W',
];

export const OwnerStudioView: React.FC<OwnerStudioViewProps> = ({
  ownerEmail,
  liveTrades,
  drafts,
  livePosts,
  channels,
  hasFirestoreChannels,
  subscribers,
  vipMembers,
  vipInvites,
  economicEvents,
  manualEventIds = [],
  calendarSyncMeta,
  onRefreshCalendar,
  onToggleEventPause,
  macroAlertAdminStatus,
  macroAlertAdminLoading,
  onRefreshMacroAlertAdmin,
  onSaveMacroAlertSettings,
  onRetryMacroAlertDelivery,
  onSendMacroAlertNow,
  alertDispatches,
  alertConfigStatus,
  registeredUserCount,
  registeredUserCountLoading,
  onRefreshRegisteredUserCount,
  liveQuotes = {},
  tradeTimelines = {},
  soundAlertsEnabled = true,
  browserAlertsEnabled = false,
  onToggleSoundAlerts,
  onRequestBrowserAlerts,
  onToggleAutoTrigger,
  onSubscribeTimeline,
  onUploadOwnerImage,
  onSwitchToPublic,
  onOpenPublishModal,
  onUpdateTradeDetails,
  onUpdateTradeStatus,
  onDeleteTrade,
  onBroadcastTradeAlert,
  onBroadcastRecap,
  onSendTestAlert,
  onRefreshAlertStatus,
  onSetupTelegramWebhook,
  telegramReactionSyncMeta = null,

  onSaveDraft,
  onPublishDraft,
  onDeleteDraft,
  onCreateDeskPost,
  onUpdateDeskPost,
  onPublishScheduledDeskPost,
  onDeleteDeskPost,
  onUpdateVipStatus,
  onUpdateVipTelegramInfo,
  onRefreshVipInviteLink,
  onDeleteVipMember,
  onCreateVipInvite,
  onDeleteVipInvite,
  onSaveEconomicEvent,
  onDeleteEconomicEvent,
  onUpdateChannel,
  onSyncDefaultChannels,
  onDeleteSubscriber,
  activeTab,
  onChangeTab,
  chatSessions,
  selectedChatSessionId,
  chatMessages,
  nowMs,
  onSelectChatSession,
  onCreateChatSession,
  onExtendChatSession,
  onEndChatSession,
  onDeleteChatSession,
  onSendChatMessage,
  onDeleteChatMessage,
  scheduledCampaigns,
  campaignMessages,
  onCreateCampaign,
  onUpdateCampaign,
  onDeleteCampaign,
  onSaveCampaignMessage,
  onDeleteCampaignMessage,
  onReorderCampaignMessage,
  onDispatchCampaignNext,
}) => {

  const [expandedClosedOwnerIds, setExpandedClosedOwnerIds] = useState<Set<string>>(
    new Set()
  );
  const [expandAllClosedOwner, setExpandAllClosedOwner] = useState(false);

  const [dismissedTriggers, setDismissedTriggers] = useState<Record<string, string>>({});

  const prevTabRef = useRef<StudioTab>(activeTab);
  const [tabAnimDir, setTabAnimDir] = useState<'forward' | 'back'>('forward');

  useEffect(() => {
    const prevIdx = STUDIO_TAB_ORDER.indexOf(prevTabRef.current);
    const nextIdx = STUDIO_TAB_ORDER.indexOf(activeTab);
    if (prevIdx !== -1 && nextIdx !== -1 && prevIdx !== nextIdx) {
      setTabAnimDir(nextIdx > prevIdx ? 'forward' : 'back');
    }
    prevTabRef.current = activeTab;
  }, [activeTab]);

  // Trade editing / outcome / delete / broadcast states
  const [editingTradeId, setEditingTradeId] = useState<string | null>(null);
  const [tradeForm, setTradeForm] = useState({
    orderType: 'OFF' as OrderType,
    setupType: 'High Conviction' as SetupType,
    entryPrice: '',
    stopLoss: '',
    tp1: '',
    tp2: '',
    riskPct: '',
    notes: '',
    snapshotUrl: '',
    outcomeImageUrl: '',
    isVip: false,
    telegramTarget: 'AUTO' as TelegramTargetChannel,
    autoTriggerAlerts: false,
    autoProfitAlertEnabled: false,
    autoProfitPips: '100',
    autoProfitMoveSlBe: false,
    autoTp1MoveSlBe: true,
    autoNearTp1Enabled: false,
    autoNearTp2Enabled: false,
    autoNearTpBufferPips: '8',
    notifyTelegram: true,
    includeLinks: false,
    editExistingTelegram: true,
    resetToActive: false,
  });
  const [tradeUploadBusy, setTradeUploadBusy] = useState<'before' | 'after' | null>(
    null
  );
  const [tradeUploadErr, setTradeUploadErr] = useState<string | null>(null);
  const [outcomeTradeId, setOutcomeTradeId] = useState<string | null>(null);
  const [pipsInput, setPipsInput] = useState('');
  const [partialPipsInput, setPartialPipsInput] = useState('');
  const [outcomeNoteInput, setOutcomeNoteInput] = useState('');
  const [outcomeImageInput, setOutcomeImageInput] = useState('');
  const [outcomeUploadBusy, setOutcomeUploadBusy] = useState(false);
  const [outcomeUploadErr, setOutcomeUploadErr] = useState<string | null>(null);
  const [moveSlToBreakeven, setMoveSlToBreakeven] = useState(false);
  const [outcomeNotifyTelegram, setOutcomeNotifyTelegram] = useState(true);
  const [outcomeIncludeLinks, setOutcomeIncludeLinks] = useState(false);
  const [showOutcomePreview, setShowOutcomePreview] = useState(false);
  const [showEditPreview, setShowEditPreview] = useState(false);
  const [openOwnerTimelineId, setOpenOwnerTimelineId] = useState<string | null>(null);
  const [desktopAlertNote, setDesktopAlertNote] = useState<'iframe' | 'denied' | null>(null);
  const [broadcastIncludeLinks, setBroadcastIncludeLinks] = useState(false);
  const [recapOpen, setRecapOpen] = useState(false);
  const [recapRange, setRecapRange] = useState<'weekly' | 'monthly'>('weekly');
  const [recapNote, setRecapNote] = useState('');
  const [recapIncludeLinks, setRecapIncludeLinks] = useState(false);
  const [recapShowPreview, setRecapShowPreview] = useState(false);
  const [recapSending, setRecapSending] = useState(false);
  const [shareCardPayload, setShareCardPayload] = useState<{
    tradeId?: string;
    recapData?: ShareRecapCardData;
  } | null>(null);
  const { shareCardTrade, shareCardLiveMetrics } = useMemo(() => {
    if (!shareCardPayload?.tradeId) {
      return { shareCardTrade: null, shareCardLiveMetrics: null };
    }
    const found =
      liveTrades.find((t) => t.id === shareCardPayload.tradeId) ?? null;
    if (!found) {
      return { shareCardTrade: null, shareCardLiveMetrics: null };
    }
    const q =
      liveQuotes[found.symbol.trim().toUpperCase()] ?? liveQuotes[found.symbol];
    return {
      shareCardTrade: found,
      shareCardLiveMetrics: calculateLiveTradeMetrics(found, q?.price),
    };
  }, [shareCardPayload?.tradeId, liveTrades, liveQuotes]);
  const [vipApprovalDuration, setVipApprovalDuration] = useState<
    Record<string, number>
  >({});
  const [vipTgUserInputs, setVipTgUserInputs] = useState<Record<string, string>>(
    {}
  );
  const [editingVipTgUid, setEditingVipTgUid] = useState<string | null>(null);
  const [savingVipTgUid, setSavingVipTgUid] = useState<string | null>(null);
  const [refreshingVipLinkUid, setRefreshingVipLinkUid] = useState<string | null>(null);
  const [processingVipRevocationUid, setProcessingVipRevocationUid] = useState<string | null>(null);
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [inviteDurationDays, setInviteDurationDays] = useState<number>(30);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [inviteErr, setInviteErr] = useState<string | null>(null);
  const [copiedInviteCode, setCopiedInviteCode] = useState<string | null>(null);
  const [draftPublishNotifyTelegram, setDraftPublishNotifyTelegram] = useState(true);
  const [draftPublishIncludeLinks, setDraftPublishIncludeLinks] = useState(false);
  const [confirmDeleteTradeId, setConfirmDeleteTradeId] = useState<string | null>(
    null
  );
  const [lastBroadcastPreview, setLastBroadcastPreview] = useState<string | null>(
    null
  );
  const [testingAlert, setTestingAlert] = useState(false);
  const [testingVipAlert, setTestingVipAlert] = useState(false);
  const [refreshingAlertStatus, setRefreshingAlertStatus] = useState(false);
  const [settingWebhook, setSettingWebhook] = useState(false);
  const [lastTestResult, setLastTestResult] = useState<{
    telegramStatus: AlertDispatch['telegramStatus'];
    vipTelegramStatus?: AlertDispatch['telegramStatus'];
    emailStatus: AlertDispatch['emailStatus'];
    telegramError?: string;
    vipTelegramError?: string;
    emailError?: string;
  } | null>(null);
  const tradeTriggerScheduler = alertConfigStatus?.tradeTriggerScheduler;
  const tradeTriggerWatchdog = alertConfigStatus?.tradeTriggerWatchdog;

  // Draft composer / editor state
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [draftSymbol, setDraftSymbol] = useState('XAU/USD');
  const [draftSide, setDraftSide] = useState<OrderSide>('BUY');
  const [draftOrderType, setDraftOrderType] = useState<OrderType>('OFF');
  const [draftTimeframe, setDraftTimeframe] = useState<Timeframe>('1H');
  const [draftSetupType, setDraftSetupType] =
    useState<SetupType>('High Conviction');
  const [draftEntry, setDraftEntry] = useState('');
  const [draftSl, setDraftSl] = useState('');
  const [draftTp1, setDraftTp1] = useState('');
  const [draftTp2, setDraftTp2] = useState('');
  const [draftRisk, setDraftRisk] = useState('1.0%');
  const [draftNotes, setDraftNotes] = useState('Manage Your Risk');
  const [draftPrivateNote, setDraftPrivateNote] = useState('');
  const [draftSnapshot, setDraftSnapshot] = useState('');
  const [draftOutcomeImg, setDraftOutcomeImg] = useState('');
  const [draftIsVip, setDraftIsVip] = useState(false);
  const [draftTelegramTarget, setDraftTelegramTarget] =
    useState<TelegramTargetChannel>('AUTO');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [draftSaving, setDraftSaving] = useState(false);

  // Economic calendar composer state
  const [evtCurrency, setEvtCurrency] = useState<EventCurrency>('USD');
  const [evtImpact, setEvtImpact] = useState<'HIGH' | 'MEDIUM'>('HIGH');
  const [evtTitle, setEvtTitle] = useState('');
  const [evtTime, setEvtTime] = useState(() => {
    const d = new Date(Date.now() + 3600 * 1000 * 4);
    return d.toISOString().slice(0, 16);
  });
  const [evtForecast, setEvtForecast] = useState('');
  const [evtPrevious, setEvtPrevious] = useState('');
  const [evtPause, setEvtPause] = useState(true);
  const [evtNotifyTelegram, setEvtNotifyTelegram] = useState(true);
  const [evtIncludeWebsiteLink, setEvtIncludeWebsiteLink] = useState(false);
  const [evtError, setEvtError] = useState<string | null>(null);
  const [evtSaving, setEvtSaving] = useState(false);
  const [calendarFilterCcy, setCalendarFilterCcy] =
    useState<EventCurrency>('ALL');
  const [calendarHighOnly, setCalendarHighOnly] = useState(false);
  const [flagNotifyTelegram, setFlagNotifyTelegram] = useState(false);
  const [togglingEventId, setTogglingEventId] = useState<string | null>(null);
  const [macroSettingsDraft, setMacroSettingsDraft] =
    useState<MacroAlertSettings>({
      enabled: false,
      destinations: { PUBLIC: true, VIP_1: true },
    });
  const [macroSettingsDirty, setMacroSettingsDirty] = useState(false);
  const [macroSettingsSaving, setMacroSettingsSaving] = useState(false);
  const [macroSettingsError, setMacroSettingsError] = useState<string | null>(
    null
  );
  const [macroRetryingDelivery, setMacroRetryingDelivery] = useState<
    string | null
  >(null);
  const [macroManualSendingEventId, setMacroManualSendingEventId] = useState<
    string | null
  >(null);

  useEffect(() => {
    if (macroAlertAdminStatus && !macroSettingsDirty) {
      setMacroSettingsDraft(macroAlertAdminStatus.settings);
    }
  }, [macroAlertAdminStatus, macroSettingsDirty]);

  // Market Outlook composer / editor state
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [postPlatform, setPostPlatform] = useState<SocialPlatform>('Telegram');
  const [postSymbol, setPostSymbol] = useState('XAU/USD');
  const [postTimeframe, setPostTimeframe] = useState<OutlookTimeframe>('4H');
  const [postBody, setPostBody] = useState('');
  const [postImageUrl, setPostImageUrl] = useState('');
  const [postScheduledAt, setPostScheduledAt] = useState('');
  const [postUploadingImg, setPostUploadingImg] = useState(false);
  const [postNotifyTelegram, setPostNotifyTelegram] = useState(true);
  const [postTelegramTarget, setPostTelegramTarget] =
    useState<TelegramTargetChannel>('FREE_ONLY');
  const [postError, setPostError] = useState<string | null>(null);
  const [postSaving, setPostSaving] = useState(false);

  // Social channel editing state
  const [editingChannelId, setEditingChannelId] = useState<string | null>(null);
  const [channelForm, setChannelForm] = useState({
    handle: '',
    url: '',
    description: '',
    followers: '0',
    cadence: '',
  });
  const [channelSaving, setChannelSaving] = useState(false);

  // Timed Live Q&A Chat state
  const [chatTitle, setChatTitle] = useState('London / NY Session Live Q&A');
  const [chatTopic, setChatTopic] = useState(
    'Live desk Q&A on active forex setups, XAU/USD key levels, and position sizing.'
  );
  const [chatDuration, setChatDuration] = useState('20');
  const [chatNotifyTelegram, setChatNotifyTelegram] = useState(true);
  const [chatCreating, setChatCreating] = useState(false);
  const [chatFormError, setChatFormError] = useState<string | null>(null);
  const [ownerReplyBody, setOwnerReplyBody] = useState('');
  const [ownerChatImageUrl, setOwnerChatImageUrl] = useState<string | null>(null);
  const [ownerChatUploading, setOwnerChatUploading] = useState(false);
  const [ownerChatUploadErr, setOwnerChatUploadErr] = useState<string | null>(
    null
  );
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);
  const [ownerReplyTarget, setOwnerReplyTarget] = useState<LiveChatMessage | null>(
    null
  );
  const [ownerSendingMsg, setOwnerSendingMsg] = useState(false);

  const selectedChatSession = useMemo(() => {
    if (chatSessions.length === 0) return null;
    return (
      chatSessions.find((s) => s.id === selectedChatSessionId) ??
      chatSessions.find((s) => s.status === 'LIVE') ??
      chatSessions[0]
    );
  }, [chatSessions, selectedChatSessionId]);

  const liveChatCount = chatSessions.filter((s) => s.status === 'LIVE').length;
  const pendingVipCount = vipMembers.filter((m) => m.status === 'PENDING').length;

  const recapSummary = useMemo(() => {
    const days = recapRange === 'weekly' ? 7 : 30;
    const periodLabel = recapRange === 'weekly' ? 'Weekly' : 'Monthly';
    const cutoffMs = nowMs - days * 86_400_000;
    const settled = liveTrades.filter(
      (t) =>
        (t.status === 'TP1_HIT' ||
          t.status === 'CLOSED_WIN' ||
          t.status === 'CLOSED_LOSS') &&
        t.updatedAt >= cutoffMs
    );
    const wins = settled.filter((t) => t.status === 'CLOSED_WIN').length;
    const losses = settled.filter((t) => t.status === 'CLOSED_LOSS').length;
    const netPips = settled.reduce(
      (sum, t) => sum + (t.partialPips ?? 0) + (t.resultPips ?? 0),
      0
    );
    const byPair: Record<string, number> = {};
    settled.forEach((t) => {
      const pips = (t.partialPips ?? 0) + (t.resultPips ?? 0);
      byPair[t.symbol] = (byPair[t.symbol] ?? 0) + pips;
    });
    const sortedPairs = Object.entries(byPair).sort((a, b) => b[1] - a[1]);
    return {
      periodLabel,
      totalClosed: settled.length,
      wins,
      losses,
      winRatePct: settled.length > 0 ? (wins / settled.length) * 100 : 0,
      netPips,
      topPair: sortedPairs[0]?.[0],
      topPairPips: sortedPairs[0]?.[1],
    };
  }, [liveTrades, recapRange, nowMs]);

  useEffect(() => {
    if (!openOwnerTimelineId || !onSubscribeTimeline) return;
    const target = liveTrades.find((t) => t.id === openOwnerTimelineId);
    if (!target) return;
    return onSubscribeTimeline(openOwnerTimelineId);
  }, [openOwnerTimelineId, liveTrades, onSubscribeTimeline]);

  const liveTriggerAlerts = useMemo(() => {
    const alerts: { trade: SharedTrade; metrics: LiveTradeMetrics }[] = [];
    liveTrades.forEach((trade) => {
      const q =
        liveQuotes[trade.symbol.trim().toUpperCase()] ?? liveQuotes[trade.symbol];
      const metrics = calculateLiveTradeMetrics(trade, q?.price);
      if (!metrics?.trigger) return;
      const trigKey = `${trade.id}:${metrics.trigger}`;
      let alreadyTriggered = false;
      try {
        alreadyTriggered =
          window.localStorage.getItem(`fbm_trig_${trade.id}_${metrics.trigger}`) === '1';
      } catch {
        alreadyTriggered = false;
      }
      if (!dismissedTriggers[trigKey] && !alreadyTriggered) {
        alerts.push({ trade, metrics });
      }
    });
    return alerts;
  }, [liveTrades, liveQuotes, dismissedTriggers]);

  const handleQuickTriggerAction = async (
    trade: SharedTrade,
    metrics: LiveTradeMetrics
  ) => {
    const trigger = metrics.trigger;
    setDismissedTriggers((prev) => ({
      ...prev,
      [`${trade.id}:${trigger}`]: 'true',
    }));
    if (trigger) {
      try {
        window.localStorage.setItem(`fbm_trig_${trade.id}_${trigger}`, '1');
      } catch {
        // Ignore storage error
      }
    }

    let targetStatus: TradeStatus = 'IN_PROFIT';
    let pipsVal: number | undefined = undefined;
    let partialVal: number | undefined =
      typeof trade.partialPips === 'number' && Number.isFinite(trade.partialPips)
        ? Math.abs(trade.partialPips)
        : undefined;
    let note = '';
    let moveBe = false;
    let outcomeHint: TradeAlertOutcomeHint | undefined = undefined;
    let dispatchEventKind: 'NEAR_TP1' | 'NEAR_TP2' | undefined = undefined;
    let floatingPipsVal: number | undefined = undefined;
    let nearTpRemainingPipsVal: number | undefined = undefined;

    if (trigger === 'SL_HIT') {
      const entryNum = parseFloat(trade.entryPrice.replace(/,/g, ''));
      const slNum = parseFloat(trade.stopLoss.replace(/,/g, ''));
      const isBreakevenAfterTp1 =
        trade.status === 'TP1_HIT' &&
        Number.isFinite(entryNum) &&
        Number.isFinite(slNum) &&
        Math.abs(entryNum - slNum) <=
          Math.max(1e-6, Math.abs(entryNum) * 1e-5);
      if (isBreakevenAfterTp1) {
        targetStatus = 'CLOSED_WIN';
        pipsVal = 0;
        outcomeHint = 'BREAKEVEN';
        note = `Remaining position closed at breakeven near ${metrics.formattedPrice} after TP1.`;
      } else {
        targetStatus = 'CLOSED_LOSS';
        pipsVal = -Math.abs(Number(metrics.floatingPips.toFixed(1)));
        note = `Stop Loss hit near ${metrics.formattedPrice}.`;
      }
    } else if (trigger === 'TP2_HIT') {
      targetStatus = 'CLOSED_WIN';
      const totalPips = Number(Math.max(0, metrics.floatingPips).toFixed(1));
      const banked = partialVal;
      pipsVal =
        banked !== undefined
          ? Math.max(0, Number((totalPips - banked).toFixed(1)))
          : totalPips;
      const hasValidTp2 =
        typeof trade.tp2 === 'string' &&
        trade.tp2.trim() &&
        Number.isFinite(Number(trade.tp2.replace(/,/g, '').trim())) &&
        Number(trade.tp2.replace(/,/g, '').trim()) > 0;
      outcomeHint = hasValidTp2 ? 'TP2_HIT' : 'FULL_TP_HIT';
      note = hasValidTp2
        ? `TP2 hit near ${metrics.formattedPrice}.`
        : `Full target hit near ${metrics.formattedPrice}.`;
    } else if (trigger === 'TP1_HIT') {
      targetStatus = 'TP1_HIT';
      partialVal = Number(Math.max(0, metrics.floatingPips).toFixed(1));
      moveBe = trade.autoTp1MoveSlBe !== false;
      note = `TP1 hit near ${metrics.formattedPrice} (+${partialVal} ${metrics.unitSuffix}).`;
    } else if (trigger === 'PROFIT_TARGET') {
      targetStatus = 'IN_PROFIT';
      pipsVal = Number(Math.max(0, metrics.floatingPips).toFixed(1));
      moveBe = Boolean(trade.autoProfitMoveSlBe);
      note = `Price reached ${metrics.formattedPrice} (+${pipsVal} ${metrics.unitSuffix}).`;
    } else if (trigger === 'NEAR_TP1' || trigger === 'NEAR_TP2') {
      targetStatus = trade.status === 'TP1_HIT' ? 'TP1_HIT' : 'IN_PROFIT';
      floatingPipsVal = Number(Math.max(0, metrics.floatingPips).toFixed(1));
      pipsVal = targetStatus === 'TP1_HIT' ? undefined : floatingPipsVal;
      dispatchEventKind = trigger;
      const rawRem =
        trigger === 'NEAR_TP1'
          ? metrics.distanceToTp1Pips
          : metrics.distanceToTp2Pips;
      nearTpRemainingPipsVal =
        rawRem !== null ? Number(Math.max(0, rawRem).toFixed(1)) : undefined;
      note = `Price is near ${metrics.formattedPrice}.`;
    } else if (trigger === 'LIMIT_FILLED') {
      targetStatus = 'ACTIVE';
      pipsVal = undefined;
      partialVal = undefined;
      note = `Limit entry filled near ${metrics.formattedPrice}.`;
    }

    try {
      await onUpdateTradeStatus(trade, targetStatus, pipsVal, true, {
        ...(partialVal !== undefined ? { partialPips: partialVal } : {}),
        notes: note,
        moveSlToBreakeven: moveBe,
        includeLinks: true,
        ...(outcomeHint ? { outcomeHint } : {}),
        ...(dispatchEventKind ? { dispatchEventKind } : {}),
        ...(floatingPipsVal !== undefined ? { floatingPips: floatingPipsVal } : {}),
        ...(nearTpRemainingPipsVal !== undefined
          ? { nearTpRemainingPips: nearTpRemainingPipsVal }
          : {}),
        ...(trigger === 'LIMIT_FILLED'
          ? { orderType: 'MARKET' as const, preserveTriggerLocks: true }
          : {}),
      });
    } catch (err) {
      console.error('Quick update error:', err);
    }
  };

  const handleCreateInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inviteCodeInput.trim().toUpperCase();
    if (cleaned && !/^[A-Z0-9_-]{4,32}$/.test(cleaned)) {
      setInviteErr(
        'Custom code must be 4–32 uppercase letters, numbers, dashes, or underscores.'
      );
      return;
    }
    setInviteErr(null);
    setCreatingInvite(true);
    try {
      await onCreateVipInvite(inviteDurationDays, cleaned || undefined);
      setInviteCodeInput('');
    } catch (err) {
      setInviteErr(
        err instanceof Error ? err.message : 'Unable to create VIP invite code.'
      );
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleSendRecapSubmit = async () => {
    setRecapSending(true);
    try {
      const formatted = await onBroadcastRecap({
        ...recapSummary,
        deskNote: recapNote.trim() || undefined,
        includeLinks: recapIncludeLinks,
      });
      if (formatted) {
        setLastBroadcastPreview(formatted);
      }
      setRecapOpen(false);
    } finally {
      setRecapSending(false);
    }
  };

  const handleCreateChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = chatTitle.trim().slice(0, 100);
    const topic = chatTopic.trim().slice(0, 300);
    const mins = Math.round(Number(chatDuration));
    if (title.length < 3 || topic.length < 3) {
      setChatFormError('Session title and topic (3+ chars) are required.');
      return;
    }
    if (!Number.isFinite(mins) || mins < 1 || mins > 240) {
      setChatFormError('Duration must be between 1 and 240 minutes.');
      return;
    }
    setChatFormError(null);
    setChatCreating(true);
    try {
      await onCreateChatSession({
        title,
        topic,
        durationMinutes: mins,
        notifyTelegram: chatNotifyTelegram,
      });
    } finally {
      setChatCreating(false);
    }
  };

  const handleOwnerChatImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setOwnerChatUploadErr(null);
    setOwnerChatUploading(true);
    try {
      const url = await onUploadOwnerImage(file, 'chat');
      setOwnerChatImageUrl(url);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to upload image.';
      setOwnerChatUploadErr(
        msg === 'CLOUDINARY_NOT_CONFIGURED'
          ? 'Configure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY & CLOUDINARY_API_SECRET in Secrets.'
          : msg
      );
    } finally {
      setOwnerChatUploading(false);
    }
  };

  const handleOwnerChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChatSession || ownerChatUploading) return;
    const clean = ownerReplyBody.trim().slice(0, 600);
    if (!clean && !ownerChatImageUrl) return;
    setOwnerSendingMsg(true);
    setOwnerChatUploadErr(null);
    try {
      await onSendChatMessage(
        selectedChatSession,
        clean || 'Shared a chart screenshot',
        ownerReplyTarget,
        ownerChatImageUrl ?? undefined
      );
      setOwnerReplyBody('');
      setOwnerChatImageUrl(null);
      setOwnerReplyTarget(null);
    } finally {
      setOwnerSendingMsg(false);
    }
  };

  const startEditTrade = (trade: SharedTrade) => {
    setEditingTradeId(trade.id);
    setOutcomeTradeId(null);
    setShowEditPreview(false);
    setTradeUploadErr(null);
    setTradeForm({
      orderType: trade.orderType ?? 'OFF',
      setupType: trade.setupType,
      entryPrice: trade.entryPrice,
      stopLoss: trade.stopLoss,
      tp1: trade.tp1 ?? '',
      tp2: trade.tp2 ?? '',
      riskPct: trade.riskPct,
      notes: trade.notes,
      snapshotUrl: isDefaultSignalImageUrl(trade.snapshotUrl)
        ? getDefaultSignalImage(trade.side, trade.symbol, trade.orderType ?? 'OFF')
        : (trade.snapshotUrl ?? ''),
      outcomeImageUrl: trade.outcomeImageUrl ?? '',
      isVip: Boolean(trade.isVip),
      telegramTarget: trade.telegramTarget ?? 'AUTO',
      autoTriggerAlerts: Boolean(trade.autoTriggerAlerts),
      autoProfitAlertEnabled: Boolean(trade.autoProfitAlertEnabled),
      autoProfitPips:
        typeof trade.autoProfitPips === 'number' && trade.autoProfitPips > 0
          ? String(trade.autoProfitPips)
          : String(
              calculateTradePipsSummary(
                trade.symbol,
                trade.side,
                trade.entryPrice,
                trade.stopLoss,
                trade.tp1,
                trade.tp2
              ).suggestedProfitAlertPips
            ),
      autoProfitMoveSlBe: Boolean(trade.autoProfitMoveSlBe),
      autoTp1MoveSlBe: trade.autoTp1MoveSlBe !== false,
      autoNearTp1Enabled: Boolean(trade.autoNearTp1Enabled),
      autoNearTp2Enabled: Boolean(trade.autoNearTp2Enabled),
      autoNearTpBufferPips:
        typeof trade.autoNearTpBufferPips === 'number' &&
        trade.autoNearTpBufferPips > 0
          ? String(trade.autoNearTpBufferPips)
          : String(
              calculateTradePipsSummary(
                trade.symbol,
                trade.side,
                trade.entryPrice,
                trade.stopLoss,
                trade.tp1,
                trade.tp2
              ).suggestedNearTpBufferPips
            ),
      notifyTelegram: true,
      includeLinks: false,
      editExistingTelegram: Boolean(trade.telegramMessageRefs?.length),
      resetToActive: false,
    });
  };

  const handleTradeChartUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'before' | 'after'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setTradeUploadErr(null);
    setTradeUploadBusy(kind);
    try {
      const url = await onUploadOwnerImage(
        file,
        kind === 'before' ? 'trade-before' : 'trade-after'
      ).catch(async (err) => {
        if (err instanceof Error && err.message === 'CLOUDINARY_NOT_CONFIGURED') {
          return uploadChartImageToStorage(file, kind);
        }
        throw err;
      });
      setTradeForm((f) =>
        kind === 'before'
          ? { ...f, snapshotUrl: url }
          : { ...f, outcomeImageUrl: url }
      );
    } catch (err) {
      setTradeUploadErr(
        err instanceof Error ? err.message : 'Chart upload failed.'
      );
    } finally {
      setTradeUploadBusy(null);
    }
  };

  const submitTradeEdit = async (trade: SharedTrade) => {
    setTradeUploadErr(null);
    const cleanTp1 = tradeForm.tp1.trim().slice(0, 24);
    const cleanTp2 = tradeForm.tp2.trim().slice(0, 24);
    if (
      !tradeForm.entryPrice.trim() ||
      !tradeForm.stopLoss.trim() ||
      (!cleanTp1 && !cleanTp2) ||
      !tradeForm.notes.trim()
    ) {
      setTradeUploadErr('Entry, Stop Loss, Notes, and at least TP1 or TP2 are required.');
      return;
    }
    const cleanSnap = tradeForm.snapshotUrl.trim();
    const cleanOutcome = tradeForm.outcomeImageUrl.trim();
    if (cleanSnap && !isSafeTradeImageUrl(cleanSnap) && !/^http:\/\//i.test(cleanSnap)) {
      setTradeUploadErr('Before Chart must be an HTTPS URL or default signal image.');
      return;
    }
    if (cleanOutcome && !/^https?:\/\//i.test(cleanOutcome)) {
      setTradeUploadErr('After Chart URL must start with https:// or http://.');
      return;
    }
    const parsedProfit = parseFloat(tradeForm.autoProfitPips);
    const parsedBuffer = parseFloat(tradeForm.autoNearTpBufferPips);
    const cleanProfitPips =
      tradeForm.autoProfitAlertEnabled && Number.isFinite(parsedProfit) && parsedProfit > 0
        ? Number(parsedProfit.toFixed(1))
        : undefined;
    if (tradeForm.autoProfitAlertEnabled && cleanProfitPips === undefined) {
      setTradeUploadErr('Enter a positive pip value for the Running in Profit alert.');
      return;
    }
    const cleanNearBuffer =
      (tradeForm.autoNearTp1Enabled || tradeForm.autoNearTp2Enabled) &&
      Number.isFinite(parsedBuffer) &&
      parsedBuffer > 0
        ? Number(parsedBuffer.toFixed(1))
        : undefined;

    try {
      await onUpdateTradeDetails(trade, {
        orderType: tradeForm.orderType,
        setupType: tradeForm.setupType,
        entryPrice: tradeForm.entryPrice.trim().slice(0, 24),
        stopLoss: tradeForm.stopLoss.trim().slice(0, 24),
        ...(cleanTp1 ? { tp1: cleanTp1 } : {}),
        ...(cleanTp2 ? { tp2: cleanTp2 } : {}),
        riskPct: (tradeForm.riskPct.trim() || 'Off').slice(0, 16),
        notes: tradeForm.notes.trim().slice(0, 1000),
        snapshotUrl: (
          isDefaultSignalImageUrl(cleanSnap)
            ? getDefaultSignalImage(trade.side, trade.symbol, tradeForm.orderType)
            : cleanSnap
        ).slice(0, 500),
        outcomeImageUrl: cleanOutcome ? cleanOutcome.slice(0, 500) : undefined,
        isVip: tradeForm.isVip,
        telegramTarget: tradeForm.telegramTarget,
        autoTriggerAlerts: tradeForm.autoTriggerAlerts,
        autoProfitAlertEnabled: Boolean(cleanProfitPips),
        ...(cleanProfitPips !== undefined ? { autoProfitPips: cleanProfitPips } : {}),
        autoProfitMoveSlBe: Boolean(cleanProfitPips && tradeForm.autoProfitMoveSlBe),
        autoTp1MoveSlBe: tradeForm.autoTp1MoveSlBe,
        autoNearTp1Enabled: Boolean(cleanTp1 && tradeForm.autoNearTp1Enabled),
        autoNearTp2Enabled: Boolean(cleanTp2 && tradeForm.autoNearTp2Enabled),
        ...(cleanNearBuffer !== undefined
          ? { autoNearTpBufferPips: cleanNearBuffer }
          : {}),
        notifyTelegram: tradeForm.notifyTelegram,
        includeLinks: tradeForm.includeLinks,
        editExistingTelegram: tradeForm.editExistingTelegram,
        resetToActive: tradeForm.resetToActive,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unknown Firestore error';
      setTradeUploadErr(`Trade update failed. ${message.slice(0, 350)}`);
      return;
    }
    setEditingTradeId(null);
  };

  const handleOutcomeChartUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setOutcomeUploadErr(null);
    setOutcomeUploadBusy(true);
    try {
      const url = await onUploadOwnerImage(file, 'trade-after').catch(
        async (err) => {
          if (
            err instanceof Error &&
            err.message === 'CLOUDINARY_NOT_CONFIGURED'
          ) {
            return uploadChartImageToStorage(file, 'after');
          }
          throw err;
        }
      );
      setOutcomeImageInput(url);
    } catch (err) {
      setOutcomeUploadErr(
        err instanceof Error ? err.message : 'Chart upload failed.'
      );
    } finally {
      setOutcomeUploadBusy(false);
    }
  };

  const applyOutcome = async (trade: SharedTrade, status: TradeStatus) => {
    const cleanNote = outcomeNoteInput.trim().slice(0, 1000) || undefined;
    const cleanOutcomeImg = outcomeImageInput.trim().slice(0, 500);
    if (cleanOutcomeImg && !/^https?:\/\//i.test(cleanOutcomeImg)) {
      setOutcomeUploadErr('Chart image URL must start with https:// or http://.');
      return;
    }
    setOutcomeUploadErr(null);

    const trimmedPartial = partialPipsInput.trim();
    const parsedPartial = trimmedPartial ? parseFloat(trimmedPartial) : NaN;
    const partialVal = !isNaN(parsedPartial) ? Math.abs(parsedPartial) : undefined;

    if (status === 'ACTIVE') {
      await onUpdateTradeStatus(trade, 'ACTIVE', undefined, outcomeNotifyTelegram, {
        includeLinks: outcomeIncludeLinks,
        notes: cleanNote,
        outcomeImageUrl: cleanOutcomeImg || null,
        partialPips: undefined,
      });
      setOutcomeTradeId(null);
      setPipsInput('');
      setPartialPipsInput('');
      setOutcomeNoteInput('');
      setOutcomeImageInput('');
      setMoveSlToBreakeven(false);
      setShowOutcomePreview(false);
      return;
    }
    const trimmedPips = pipsInput.trim();
    const parsed = trimmedPips ? parseFloat(trimmedPips) : NaN;
    const pipsVal = isNaN(parsed)
      ? undefined
      : status === 'CLOSED_LOSS'
      ? -Math.abs(parsed)
      : Math.abs(parsed);
    await onUpdateTradeStatus(trade, status, pipsVal, outcomeNotifyTelegram, {
      includeLinks: outcomeIncludeLinks,
      notes: cleanNote,
      moveSlToBreakeven:
        (status === 'IN_PROFIT' || status === 'TP1_HIT') && moveSlToBreakeven,
      outcomeImageUrl: cleanOutcomeImg || null,
      partialPips: partialVal,
      ...(status === 'CLOSED_WIN'
        ? { outcomeHint: pipsVal === 0 ? 'BREAKEVEN' : 'MANUAL_CLOSE' }
        : {}),
    });
    setOutcomeTradeId(null);
    setPipsInput('');
    setPartialPipsInput('');
    setOutcomeNoteInput('');
    setOutcomeImageInput('');
    setMoveSlToBreakeven(false);
    setShowOutcomePreview(false);
  };

  const triggerBroadcast = async (trade: SharedTrade) => {
    const formatted = await onBroadcastTradeAlert(trade, broadcastIncludeLinks);
    if (formatted) {
      setLastBroadcastPreview(formatted);
    }
  };

  const resetDraftComposer = () => {
    setEditingDraftId(null);
    setDraftSymbol('XAU/USD');
    setDraftSide('BUY');
    setDraftOrderType('OFF');
    setDraftTimeframe('1H');
    setDraftSetupType('High Conviction');
    setDraftEntry('');
    setDraftSl('');
    setDraftTp1('');
    setDraftTp2('');
    setDraftRisk('1.0%');
    setDraftNotes('Manage Your Risk');
    setDraftPrivateNote('');
    setDraftSnapshot('');
    setDraftOutcomeImg('');
    setDraftIsVip(false);
    setDraftTelegramTarget('AUTO');
    setDraftError(null);
  };

  const loadDraftIntoComposer = (d: OwnerDraft) => {
    setEditingDraftId(d.id);
    setDraftSymbol(d.symbol);
    setDraftSide(d.side);
    setDraftOrderType(d.orderType ?? 'OFF');
    setDraftTimeframe(d.timeframe);
    setDraftSetupType(d.setupType);
    setDraftEntry(d.entryPrice ?? '');
    setDraftSl(d.stopLoss ?? '');
    setDraftTp1(d.tp1 ?? '');
    setDraftTp2(d.tp2 ?? '');
    setDraftRisk(d.riskPct ?? 'Off');
    setDraftNotes(d.notes);
    setDraftPrivateNote(d.privateNote ?? '');
    setDraftSnapshot(d.snapshotUrl ?? '');
    setDraftOutcomeImg(d.outcomeImageUrl ?? '');
    setDraftIsVip(Boolean(d.isVip));
    setDraftTelegramTarget(d.telegramTarget ?? 'AUTO');
    setDraftError(null);
  };

  const handleDraftSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sym = draftSymbol.trim().toUpperCase().slice(0, 20);
    const notes = (draftNotes.trim() || 'Manage Your Risk').slice(0, 1000);
    if (sym.length < 2) {
      setDraftError('Symbol is required to save a draft.');
      return;
    }
    const cleanSnap = draftSnapshot.trim();
    const cleanOut = draftOutcomeImg.trim();
    if (cleanSnap && !isSafeTradeImageUrl(cleanSnap) && !/^http:\/\//i.test(cleanSnap)) {
      setDraftError('Setup Chart URL must be an HTTPS URL or default signal image.');
      return;
    }
    if (cleanOut && !/^https?:\/\//i.test(cleanOut)) {
      setDraftError('Outcome Chart URL must begin with https:// or http://.');
      return;
    }

    setDraftError(null);
    setDraftSaving(true);
    try {
      await onSaveDraft({
        id: editingDraftId ?? undefined,
        symbol: sym,
        side: draftSide,
        orderType: draftOrderType,
        timeframe: draftTimeframe,
        setupType: draftSetupType,
        entryPrice: draftEntry.trim() ? draftEntry.trim().slice(0, 24) : undefined,
        stopLoss: draftSl.trim() ? draftSl.trim().slice(0, 24) : undefined,
        tp1: draftTp1.trim() ? draftTp1.trim().slice(0, 24) : undefined,
        tp2: draftTp2.trim() ? draftTp2.trim().slice(0, 24) : undefined,
        riskPct: draftRisk.trim() ? draftRisk.trim().slice(0, 16) : undefined,
        notes,
        privateNote: draftPrivateNote.trim()
          ? draftPrivateNote.trim().slice(0, 1000)
          : undefined,
        snapshotUrl: cleanSnap ? cleanSnap.slice(0, 500) : undefined,
        outcomeImageUrl: cleanOut ? cleanOut.slice(0, 500) : undefined,
        isVip: draftIsVip,
        telegramTarget: draftTelegramTarget,
      });
      resetDraftComposer();
    } finally {
      setDraftSaving(false);
    }
  };

  const handlePublishDraftClick = async (draft: OwnerDraft) => {
    if (
      !draft.entryPrice?.trim() ||
      !draft.stopLoss?.trim() ||
      (!draft.tp1?.trim() && !draft.tp2?.trim())
    ) {
      loadDraftIntoComposer(draft);
      setDraftError(
        'Fill in Entry, Stop Loss, and at least TP1 or TP2 before publishing this draft live.'
      );
      return;
    }
    await onPublishDraft(
      draft,
      draftPublishNotifyTelegram,
      draftPublishIncludeLinks
    );
    if (editingDraftId === draft.id) {
      resetDraftComposer();
    }
  };

  const handleEventSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = evtTitle.trim().slice(0, 120);
    if (title.length < 3 || !evtTime) {
      setEvtError('Event title (3+ chars) and scheduled time are required.');
      return;
    }
    const iso = parseGhanaDateTimeInput(evtTime);
    if (!iso) {
      setEvtError('Enter a valid release date and time in Ghana time (GMT).');
      return;
    }
    setEvtError(null);
    setEvtSaving(true);
    try {
      await onSaveEconomicEvent({
        currency: evtCurrency,
        impact: evtImpact,
        title,
        scheduledAt: iso,
        forecast: evtForecast.trim() ? evtForecast.trim().slice(0, 32) : undefined,
        previous: evtPrevious.trim() ? evtPrevious.trim().slice(0, 32) : undefined,
        pauseTrading: evtPause,
        notifyTelegram: evtNotifyTelegram,
        includeWebsiteLink: evtIncludeWebsiteLink,
      });
      setEvtTitle('');
      setEvtForecast('');
      setEvtPrevious('');
    } finally {
      setEvtSaving(false);
    }
  };

  const handleSaveMacroAlertSettings = async () => {
    setMacroSettingsSaving(true);
    setMacroSettingsError(null);
    try {
      await onSaveMacroAlertSettings(macroSettingsDraft);
      setMacroSettingsDirty(false);
    } catch (error) {
      setMacroSettingsError(
        error instanceof Error
          ? error.message
          : 'Unable to save macro alert settings.'
      );
    } finally {
      setMacroSettingsSaving(false);
    }
  };

  const handleRetryMacroDelivery = async (
    eventId: string,
    destination: MacroAlertDestination
  ) => {
    const key = `${eventId}:${destination}`;
    setMacroRetryingDelivery(key);
    setMacroSettingsError(null);
    try {
      await onRetryMacroAlertDelivery(eventId, destination);
    } catch (error) {
      setMacroSettingsError(
        error instanceof Error
          ? error.message
          : 'Unable to retry macro alert delivery.'
      );
    } finally {
      setMacroRetryingDelivery(null);
    }
  };

  const handleManualMacroSend = async (eventId: string) => {
    setMacroManualSendingEventId(eventId);
    setMacroSettingsError(null);
    try {
      await onSendMacroAlertNow(eventId);
    } catch (error) {
      setMacroSettingsError(
        error instanceof Error ? error.message : 'Unable to send this macro alert.'
      );
    } finally {
      setMacroManualSendingEventId(null);
    }
  };

  const resetPostComposer = () => {
    setEditingPostId(null);
    setPostPlatform('Telegram');
    setPostSymbol('XAU/USD');
    setPostTimeframe('4H');
    setPostBody('');
    setPostImageUrl('');
    setPostScheduledAt('');
    setPostError(null);
  };

  const loadPostIntoComposer = (p: CommunityPost) => {
    setEditingPostId(p.id);
    setPostPlatform(p.channelPlatform);
    setPostSymbol(p.symbol);
    setPostTimeframe(p.timeframe ?? '4H');
    setPostBody(p.body);
    setPostImageUrl(p.imageUrl ?? '');
    setPostScheduledAt(
      p.scheduledPublishAt
        ? new Date(p.scheduledPublishAt).toISOString().slice(0, 16)
        : ''
    );
    setPostError(null);
  };

  const handlePostImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPostError(null);
    setPostUploadingImg(true);
    try {
      const url = await onUploadOwnerImage(file, 'desk-post');
      setPostImageUrl(url);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to upload chart image.';
      setPostError(
        msg === 'CLOUDINARY_NOT_CONFIGURED'
          ? 'Configure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY & CLOUDINARY_API_SECRET in Secrets (or paste an HTTPS URL).'
          : msg
      );
    } finally {
      setPostUploadingImg(false);
    }
  };

  const handlePostSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sym = postSymbol.trim().toUpperCase().slice(0, 20);
    const body = postBody.trim().slice(0, 1000);
    const cleanImg = postImageUrl.trim();

    if (sym.length < 2 || body.length < 3) {
      setPostError(
        'Pair (e.g. XAU/USD) and outlook notes (3+ characters) are required.'
      );
      return;
    }
    if (cleanImg && !/^https:\/\//i.test(cleanImg)) {
      setPostError('Chart / Image URL must begin with https://.');
      return;
    }

    const scheduledPublishAt = postScheduledAt
      ? new Date(postScheduledAt).getTime()
      : undefined;
    const isScheduled = Boolean(
      scheduledPublishAt && scheduledPublishAt > Date.now()
    );

    setPostError(null);
    setPostSaving(true);
    try {
      if (editingPostId) {
        await onUpdateDeskPost(editingPostId, {
          channelPlatform: postPlatform,
          symbol: sym,
          timeframe: postTimeframe,
          body,
          imageUrl: cleanImg ? cleanImg.slice(0, 500) : undefined,
          scheduledPublishAt,
          isScheduled,
        });
      } else {
        await onCreateDeskPost({
          channelPlatform: postPlatform,
          symbol: sym,
          timeframe: postTimeframe,
          body,
          imageUrl: cleanImg ? cleanImg.slice(0, 500) : undefined,
          scheduledPublishAt,
          isScheduled,
          notifyTelegram: postNotifyTelegram,
          telegramTarget: postTelegramTarget,
        });
      }
      resetPostComposer();
    } finally {
      setPostSaving(false);
    }
  };

  const startEditChannel = (ch: SocialChannel) => {
    setEditingChannelId(ch.id);
    setChannelForm({
      handle: ch.handle,
      url: ch.url,
      description: ch.description,
      followers: String(ch.followers),
      cadence: ch.cadence,
    });
  };

  const saveChannelEdit = async (ch: SocialChannel) => {
    if (!channelForm.handle.trim() || !channelForm.url.trim()) return;
    setChannelSaving(true);
    try {
      const followersNum = Math.max(0, parseInt(channelForm.followers, 10) || 0);
      await onUpdateChannel(ch.id, {
        handle: channelForm.handle.trim().slice(0, 80),
        url: channelForm.url.trim().slice(0, 300),
        description: (channelForm.description.trim() || ch.description).slice(
          0,
          400
        ),
        followers: followersNum,
        cadence: (channelForm.cadence.trim() || ch.cadence).slice(0, 60),
      });
      setEditingChannelId(null);
    } finally {
      setChannelSaving(false);
    }
  };

  const handleExportSubscribers = () => {
    const csv = [
      'Email,Subscribed_At',
      ...subscribers.map(
        (s) => `${s.email},${new Date(s.createdAt).toISOString()}`
      ),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fbm-forex-alert-subscribers.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const statusText = (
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

  return (
    <main className="fbm-owner-studio min-h-[calc(100vh-4rem)] bg-[#090C11] text-[#E6EDF5]">
      <div className="max-w-[1200px] mx-auto px-6 py-10 space-y-8">
        {/* Studio Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 pb-6 border-b border-[#1E2532]">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-medium text-[#3B82F6]">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Owner Authority Workspace · {ownerEmail}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              fbm forex Owner Studio
            </h1>
            <p className="text-sm text-[#A8B4C4] max-w-2xl">
              Publish setups, manage VIP approvals, upload before-and-after chart markups,
              schedule macro news pauses, and dispatch alerts.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onSwitchToPublic}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#E6EDF5] rounded-md transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Preview Public Website
            </button>
            <button
              type="button"
              onClick={onOpenPublishModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded-md transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Publish Live Trade
            </button>
          </div>
        </div>

        {/* KPI Overview Strip */}
        <div className="fbm-owner-overview grid grid-cols-2 lg:grid-cols-5 border border-[#1E2532] bg-[#0D1118] rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-[#1E2532]">
          <div className="p-5">
            <div className="flex items-center justify-between text-xs text-[#8B97A8]">
              <span>Live Published Trades</span>
              <TrendingUp className="w-3.5 h-3.5 text-[#3B82F6]" aria-hidden="true" />
            </div>
            <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-white">
              {liveTrades.length}
            </div>
          </div>

          <div className="p-5">
            <div className="flex items-center justify-between text-xs text-[#8B97A8]">
              <span>Private Drafts</span>
              <EyeOff className="w-3.5 h-3.5 text-[#F59E0B]" aria-hidden="true" />
            </div>
            <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-white">
              {drafts.length}
            </div>
          </div>

          <div className="p-5">
            <div className="flex items-center justify-between text-xs text-[#8B97A8]">
              <span>VIP Members / Requests</span>
              <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]" aria-hidden="true" />
            </div>
            <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-white">
              {
                vipMembers.filter(
                  (m) =>
                    m.status === 'APPROVED' &&
                    (!m.expiresAtMs || m.expiresAtMs === 0 || nowMs < m.expiresAtMs)
                ).length
              }
              <span className="text-xs font-normal text-[#F59E0B] ml-2">
                {pendingVipCount > 0 ? `(${pendingVipCount} pending)` : ''}
              </span>
            </div>
          </div>

          <div className="p-5">
            <div className="flex items-center justify-between text-xs text-[#8B97A8]">
              <span>Telegram Alerts Sent</span>
              <Send className="w-3.5 h-3.5 text-[#3B82F6]" aria-hidden="true" />
            </div>
            <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-white">
              {alertDispatches.filter((d) => d.telegramStatus === 'sent').length}
            </div>
          </div>

          <div className="p-5">
            <div className="flex items-center justify-between text-xs text-[#8B97A8]">
              <span>Registered Users</span>
              <button
                type="button"
                onClick={() => void onRefreshRegisteredUserCount()}
                disabled={registeredUserCountLoading}
                aria-label="Refresh registered user count"
                title="Refresh count"
                className="rounded p-1 text-[#3B82F6] hover:bg-[#131924] disabled:cursor-wait disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    registeredUserCountLoading ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
            </div>
            <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-white">
              {registeredUserCount === null
                ? registeredUserCountLoading
                  ? '…'
                  : '—'
                : registeredUserCount.toLocaleString()}
            </div>
          </div>
        </div>

        {/* Studio Navigation Tabs */}
        <div
          role="group"
          aria-label="Owner Studio sections"
          className="fbm-owner-tabs flex flex-wrap items-center gap-2 border-b border-[#1E2532] pb-3"
        >
          {(
            [
              { id: 'trades', label: `Live Trades (${liveTrades.length})` },
              {
                id: 'livechat',
                label: `Live Q&A Chat (${
                  liveChatCount > 0 ? `${liveChatCount} Live` : chatSessions.length
                })`,
              },
              { id: 'drafts', label: `Private Drafts (${drafts.length})` },
              {
                id: 'vip',
                label: `VIP Members (${vipMembers.length}${
                  pendingVipCount > 0 ? ` · ${pendingVipCount} New` : ''
                })`,
              },
              { id: 'calendar', label: `Macro Calendar (${economicEvents.length})` },
              { id: 'posts', label: `Market Outlook (${livePosts.length})` },
              {
                id: 'campaigns',
                label: `Auto-Schedule (${scheduledCampaigns.length})`,
              },
              {
                id: 'socials',
                label: `Telegram & Socials (${
                  alertConfigStatus?.telegramConfigured ? 'Connected' : 'Setup'
                })`,
              },
            ] as { id: StudioTab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              aria-pressed={activeTab === tab.id}
              className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-[#1A2332] text-white border border-[#2C3A52]'
                  : 'text-[#8B97A8] hover:text-white border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div
          key={activeTab}
          className={
            `fbm-owner-tab-body ${
              tabAnimDir === 'forward' ? 'fbm-tab-forward' : 'fbm-tab-back'
            }`
          }
        >
        {/* TAB 1: LIVE PUBLISHED TRADES */}
        {activeTab === 'trades' && (
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Manage Live Shared Trades
                </h2>
                <p className="text-xs text-[#8B97A8] mt-0.5">
                  Update running positions in profit, log partial pips, preview Telegram messages, or broadcast weekly/monthly recaps.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {onToggleSoundAlerts && (
                  <button
                    type="button"
                    onClick={onToggleSoundAlerts}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                      soundAlertsEnabled
                        ? 'bg-[#131924] border-[#10B981]/40 text-[#10B981]'
                        : 'bg-[#131924] border-[#243044] text-[#8B97A8] hover:text-white'
                    }`}
                  >
                    {soundAlertsEnabled ? (
                      <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {soundAlertsEnabled ? 'Trigger Chime: On' : 'Trigger Chime: Off'}
                  </button>
                )}
                {onRequestBrowserAlerts && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onRequestBrowserAlerts();
                      const granted =
                        typeof Notification !== 'undefined' &&
                        Notification.permission === 'granted';
                      if (granted) {
                        setDesktopAlertNote(null);
                      } else {
                        const inIframe = (() => {
                          try {
                            return window.self !== window.top;
                          } catch {
                            return true;
                          }
                        })();
                        setDesktopAlertNote(inIframe ? 'iframe' : 'denied');
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                      browserAlertsEnabled
                        ? 'bg-[#131924] border-[#3B82F6]/50 text-[#3B82F6]'
                        : 'bg-[#131924] border-[#243044] text-[#C5D0DF] hover:text-white'
                    }`}
                  >
                    <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
                    {browserAlertsEnabled ? 'Desktop Alerts: On' : 'Enable Desktop Alerts'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setRecapOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#10B981] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
                  Weekly / Monthly Recap
                </button>
                {liveTrades.filter(
                  (t) => t.status === 'CLOSED_WIN' || t.status === 'CLOSED_LOSS'
                ).length >= 4 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (expandAllClosedOwner) {
                        setExpandAllClosedOwner(false);
                        setExpandedClosedOwnerIds(new Set());
                      } else {
                        setExpandAllClosedOwner(true);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#C5D0DF] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {expandAllClosedOwner ? (
                      <>
                        <ChevronUp className="w-3.5 h-3.5 text-[#8B97A8]" aria-hidden="true" />
                        Collapse Closed (
                        {
                          liveTrades.filter(
                            (t) =>
                              t.status === 'CLOSED_WIN' ||
                              t.status === 'CLOSED_LOSS'
                          ).length
                        }
                        )
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-3.5 h-3.5 text-[#3B82F6]" aria-hidden="true" />
                        Expand Closed (
                        {
                          liveTrades.filter(
                            (t) =>
                              t.status === 'CLOSED_WIN' ||
                              t.status === 'CLOSED_LOSS'
                          ).length
                        }
                        )
                      </>
                    )}
                  </button>
                )}
                {liveTrades.length > 0 && (
                  <label className="inline-flex items-center gap-2 text-xs text-[#C5D0DF] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={broadcastIncludeLinks}
                      onChange={(e) => setBroadcastIncludeLinks(e.target.checked)}
                      className="accent-[#3B82F6]"
                    />
                    <span>Include website links on Broadcast Alert</span>
                  </label>
                )}
              </div>
            </div>

            {desktopAlertNote && !browserAlertsEnabled && (
              <div className="p-3.5 border border-[#253042] bg-[#101622] rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5 text-[#C5D0DF]">
                  <p className="font-semibold text-white">
                    {desktopAlertNote === 'iframe'
                      ? 'Desktop notifications cannot be prompted inside the AI Studio preview frame'
                      : 'Desktop notifications are currently blocked by your browser'}
                  </p>
                  <p className="text-[11px] text-[#8B97A8]">
                    {desktopAlertNote === 'iframe'
                      ? 'Open the app directly in its own browser tab to enable OS desktop alerts. Trigger Chime & browser tab flashing already work here.'
                      : 'Click the site settings / lock icon next to the browser address bar, set Notifications to Allow, then click Enable Desktop Alerts again.'}
                  </p>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  {desktopAlertNote === 'iframe' && typeof window !== 'undefined' && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded whitespace-nowrap"
                    >
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      Open in Standalone Tab
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setDesktopAlertNote(null)}
                    className="text-[11px] text-[#8B97A8] hover:text-white cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {recapOpen && (
              <div className="p-5 border border-[#253042] bg-[#0D1118] rounded-lg space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Broadcast Track Record Recap to Telegram
                    </h3>
                    <p className="text-xs text-[#8B97A8] mt-0.5">
                      Automatically summarizes closed trades, win rate, net pips (including partials), and top pair.
                    </p>
                  </div>
                  <div className="inline-flex rounded-md border border-[#1E2532] bg-[#131924] p-0.5">
                    {(
                      [
                        { id: 'weekly', label: 'Last 7 Days' },
                        { id: 'monthly', label: 'Last 30 Days' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setRecapRange(opt.id)}
                        className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                          recapRange === opt.id
                            ? 'bg-[#253042] text-white'
                            : 'text-[#8B97A8] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#1E2532] bg-[#090C11] rounded-md divide-y sm:divide-y-0 sm:divide-x divide-[#1E2532] text-xs">
                  <div className="p-3">
                    <div className="text-[#8B97A8]">Settled Trades</div>
                    <div className="mt-1 font-mono tabular-nums font-bold text-white">
                      {recapSummary.totalClosed} ({recapSummary.wins}W / {recapSummary.losses}L)
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[#8B97A8]">Win Rate</div>
                    <div className="mt-1 font-mono tabular-nums font-bold text-[#10B981]">
                      {recapSummary.totalClosed > 0
                        ? `${recapSummary.winRatePct.toFixed(0)}%`
                        : '—'}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[#8B97A8]">Net Pips</div>
                    <div
                      className={`mt-1 font-mono tabular-nums font-bold ${
                        recapSummary.netPips >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
                      }`}
                    >
                      {recapSummary.netPips > 0 ? '+' : ''}
                      {recapSummary.netPips.toFixed(1)}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[#8B97A8]">Top Pair</div>
                    <div className="mt-1 font-mono tabular-nums font-bold text-white">
                      {recapSummary.topPair
                        ? `${recapSummary.topPair} (${
                            (recapSummary.topPairPips ?? 0) >= 0 ? '+' : ''
                          }${(recapSummary.topPairPips ?? 0).toFixed(1)}p)`
                        : '—'}
                    </div>
                  </div>
                </div>

                <input
                  type="text"
                  maxLength={600}
                  value={recapNote}
                  onChange={(e) => setRecapNote(e.target.value)}
                  placeholder="Optional weekly/monthly desk takeaway note..."
                  className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-xs text-white placeholder-[#6E7B8F] outline-none"
                />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-2 text-xs text-[#C5D0DF] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={recapIncludeLinks}
                        onChange={(e) => setRecapIncludeLinks(e.target.checked)}
                        className="accent-[#3B82F6]"
                      />
                      <span>Include website link</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setRecapShowPreview((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#3B82F6] hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      {recapShowPreview ? 'Hide Preview' : 'Preview Telegram'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShareCardPayload({ recapData: recapSummary })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded cursor-pointer whitespace-nowrap"
                    >
                      <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      Generate Card
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRecapOpen(false)}
                      className="px-3 py-1.5 text-xs text-[#8B97A8] hover:text-white cursor-pointer"
                    >
                      Close
                    </button>
                    <button
                      type="button"
                      disabled={recapSending}
                      onClick={handleSendRecapSubmit}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-white rounded cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      {recapSending ? 'Sending...' : 'Send Recap to Telegram'}
                    </button>
                  </div>
                </div>

                {recapShowPreview && (
                  <pre className="p-3 bg-[#090C11] border border-[#1E2532] rounded text-[11px] font-mono text-[#C5D0DF] whitespace-pre-wrap leading-relaxed">
                    {
                      buildFormattedRecapAlert({
                        ...recapSummary,
                        deskNote: recapNote.trim() || undefined,
                        includeLinks: recapIncludeLinks,
                        trackRecordUrl:
                          typeof window !== 'undefined'
                            ? `${window.location.origin}/#track-record`
                            : 'https://fbmforex.app/#track-record',
                      }).plainText
                    }
                  </pre>
                )}
              </div>
            )}

            {lastBroadcastPreview && (
              <div className="p-4 border border-[#253042] bg-[#0D1118] rounded-lg space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#3B82F6]">
                    Formatted Alert Broadcast Message
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(lastBroadcastPreview).catch(() => {});
                      }}
                      className="inline-flex items-center gap-1 text-xs text-white hover:text-[#3B82F6] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      Copy Text
                    </button>
                    <button
                      type="button"
                      onClick={() => setLastBroadcastPreview(null)}
                      className="text-xs text-[#8B97A8] hover:text-white cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
                <pre className="text-xs font-mono text-[#C5D0DF] whitespace-pre-wrap leading-relaxed">
                  {lastBroadcastPreview}
                </pre>
              </div>
            )}

            {liveTriggerAlerts.length > 0 && (
              <div className="border border-[#F59E0B]/40 bg-[#14110A] rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BellRing
                      className="w-4 h-4 text-[#F59E0B] shrink-0"
                      aria-hidden="true"
                    />
                    <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                      Live Price Trigger Alerts ({liveTriggerAlerts.length})
                    </h3>
                  </div>
                  <span className="text-[11px] text-[#A8B4C4]">
                    Auto-detected from live market prices — one-click prefill to update status
                  </span>
                </div>

                <div className="divide-y divide-[#2A2213]">
                  {liveTriggerAlerts.map(({ trade, metrics }) => {
                    const triggerLabel =
                      metrics.trigger === 'SL_HIT'
                        ? 'Stop Loss Touched'
                        : metrics.trigger === 'TP2_HIT'
                        ? typeof trade.tp2 === 'string' &&
                          Number.isFinite(Number(trade.tp2.replace(/,/g, '').trim())) &&
                          Number(trade.tp2.replace(/,/g, '').trim()) > 0
                          ? 'TP2 Target Reached'
                          : 'Full Target Reached'
                        : metrics.trigger === 'TP1_HIT'
                        ? 'TP1 Target Reached'
                        : metrics.trigger === 'NEAR_TP2'
                        ? `Approaching TP2 (${
                            metrics.distanceToTp2Pips !== null
                              ? `${metrics.distanceToTp2Pips.toFixed(1)}${metrics.unitSuffix === 'pts' ? 'pts' : 'p'} left`
                              : 'near'
                          })`
                        : metrics.trigger === 'NEAR_TP1'
                        ? `Approaching TP1 (${
                            metrics.distanceToTp1Pips !== null
                              ? `${metrics.distanceToTp1Pips.toFixed(1)}${metrics.unitSuffix === 'pts' ? 'pts' : 'p'} left`
                              : 'near'
                          })`
                        : metrics.trigger === 'PROFIT_TARGET'
                        ? 'Profit Target Reached'
                        : 'Limit Entry Triggered';
                    const triggerCls =
                      metrics.trigger === 'SL_HIT'
                        ? 'text-[#EF4444]'
                        : metrics.trigger === 'LIMIT_FILLED'
                        ? 'text-[#3B82F6]'
                        : metrics.trigger === 'NEAR_TP1' || metrics.trigger === 'NEAR_TP2'
                        ? 'text-[#F59E0B]'
                        : 'text-[#10B981]';

                    return (
                      <div
                        key={`alert-${trade.id}`}
                        className="py-2.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-bold text-white">
                            {trade.symbol}
                          </span>
                          <span
                            className={`font-semibold ${
                              trade.side === 'BUY'
                                ? 'text-[#10B981]'
                                : 'text-[#EF4444]'
                            }`}
                          >
                            {trade.side}
                          </span>
                          <span className={`font-semibold ${triggerCls}`}>
                            {triggerLabel}
                          </span>
                          <span className="font-mono tabular-nums text-[#C5D0DF]">
                            Live {metrics.formattedPrice} ({metrics.floatingPips >= 0 ? '+' : ''}
                            {metrics.floatingPips.toFixed(1)} {metrics.unitSuffix})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleQuickTriggerAction(trade, metrics)}
                          className="px-3 py-1.5 text-[11px] font-semibold bg-[#F59E0B] hover:bg-[#D97706] text-[#090C11] rounded cursor-pointer"
                        >
                          Quick Update
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}



            {liveTrades.length === 0 ? (
              <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-12 text-center space-y-3">
                <p className="text-sm text-[#A8B4C4]">
                  No live trade setups published yet. Publish your first live setup to share it with traders.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={onOpenPublishModal}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded-md transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Publish First Live Trade
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {(() => {
                  const closedLiveCount = liveTrades.filter(
                    (t) => t.status === 'CLOSED_WIN' || t.status === 'CLOSED_LOSS'
                  ).length;
                  const shouldCollapseOwnerClosed = closedLiveCount >= 4;

                  return liveTrades.map((trade) => {
                  const quote =
                    liveQuotes[trade.symbol.trim().toUpperCase()] ??
                    liveQuotes[trade.symbol];
                  const quoteFresh = isLiveQuoteFresh(quote, nowMs);
                  const quoteAgeMs = getLiveQuoteAgeMs(quote, nowMs);
                  const liveMetrics = calculateLiveTradeMetrics(
                    trade,
                    quoteFresh ? quote?.price : undefined
                  );
                  const isRunningInProfit = isTradeRunningInProfit(trade, liveMetrics);
                  const effectiveStatus = getDisplayTradeStatus(trade, liveMetrics);
                  const timelineEvents = tradeTimelines[trade.id] ?? [];
                  const st = statusText(effectiveStatus, timelineEvents);
                  const isClosedTrade =
                    trade.status === 'CLOSED_WIN' || trade.status === 'CLOSED_LOSS';
                  const isClosedExpanded =
                    !isClosedTrade ||
                    !shouldCollapseOwnerClosed ||
                    expandAllClosedOwner ||
                    expandedClosedOwnerIds.has(trade.id);
                  const toggleClosedOwnerExpand = () => {
                    if (expandAllClosedOwner) {
                      const next = new Set(
                        liveTrades
                          .filter(
                            (t) =>
                              (t.status === 'CLOSED_WIN' ||
                                t.status === 'CLOSED_LOSS') &&
                              t.id !== trade.id
                          )
                          .map((t) => t.id)
                      );
                      setExpandAllClosedOwner(false);
                      setExpandedClosedOwnerIds(next);
                      return;
                    }
                    setExpandedClosedOwnerIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(trade.id)) next.delete(trade.id);
                      else next.add(trade.id);
                      return next;
                    });
                  };

                  if (!isClosedExpanded) {
                    const total =
                      (trade.partialPips ?? 0) + (trade.resultPips ?? 0);
                    return (
                      <article
                        key={trade.id}
                        className="border border-[#1E2532] bg-[#0D1118] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="flex flex-wrap items-center gap-2.5 text-xs min-w-0">
                          <span className="text-sm font-bold text-white">
                            {trade.symbol}
                          </span>
                          <span
                            className={`font-semibold ${
                              trade.side === 'BUY' ? 'text-[#10B981]' : 'text-[#EF4444]'
                            }`}
                          >
                            {trade.side}
                          </span>
                          <span className="font-mono text-[#6E7B8F]">
                            {trade.timeframe}
                          </span>
                          {trade.isVip && (
                            <span className="inline-flex items-center gap-1 font-semibold text-[#F59E0B]">
                              <Lock className="w-3 h-3" aria-hidden="true" />
                              VIP
                            </span>
                          )}
                          <span className={`font-semibold ${st.cls}`}>
                            · {st.label}
                          </span>
                          {(trade.partialPips !== undefined ||
                            trade.resultPips !== undefined) && (
                            <span
                              className={`font-mono tabular-nums ${
                                total >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
                              }`}
                            >
                              ({total >= 0 ? '+' : ''}
                              {total.toFixed(1)}p)
                            </span>
                          )}
                          <span className="font-mono tabular-nums text-[#8B97A8]">
                            · {trade.likes} likes
                          </span>
                          {(trade.telegramReactionCount ?? 0) > 0 && (
                            <span className="inline-flex items-center gap-1 text-[#38BDF8]">
                              · TG {trade.telegramReactionSummary || trade.telegramReactionCount}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={toggleClosedOwnerExpand}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-white rounded cursor-pointer shrink-0"
                        >
                          <ChevronDown className="w-3.5 h-3.5 text-[#3B82F6]" aria-hidden="true" />
                          Expand
                        </button>
                      </article>
                    );
                  }

                  const isEditing = editingTradeId === trade.id;
                  const isOutcome = outcomeTradeId === trade.id;
                  const isTimelineOpen = openOwnerTimelineId === trade.id;
                  const isConfirmDelete = confirmDeleteTradeId === trade.id;
                  const timelineBadgeCount = Math.max(
                    trade.timelineCount ?? 0,
                    timelineEvents.length
                  );

                  return (
                    <article
                      key={trade.id}
                      className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-5 space-y-4"
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="text-base font-bold text-white">
                              {trade.symbol}
                            </span>
                            <span
                              className={`text-xs font-semibold ${
                                trade.side === 'BUY' ? 'text-[#10B981]' : 'text-[#EF4444]'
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
                                VIP Only
                              </span>
                            )}
                            {trade.telegramTarget === 'VIP_ONLY' && (
                              <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#231A09] border border-[#F59E0B]/40 text-[#F59E0B] rounded">
                                VIP TG Only
                              </span>
                            )}
                            {(trade.autoProfitAlertEnabled ||
                              trade.autoNearTp1Enabled ||
                              trade.autoNearTp2Enabled) && (
                              <span className="px-1.5 py-0.5 text-[10px] font-mono bg-[#0E1E19] border border-[#10B981]/35 text-[#34D399] rounded">
                                {[
                                  trade.autoProfitAlertEnabled && trade.autoProfitPips
                                    ? `+${trade.autoProfitPips}p`
                                    : null,
                                  trade.autoNearTp1Enabled ? 'NearTP1' : null,
                                  trade.autoNearTp2Enabled ? 'NearTP2' : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            )}
                            {trade.setupType !== 'Off' && (
                              <span className="text-xs text-[#8B97A8]">
                                · {trade.setupType}
                              </span>
                            )}
                            <span className={`text-xs font-semibold ${st.cls}`}>
                              · {st.label}
                            </span>
                            {!isClosedTrade && !quoteFresh && (
                              <span
                                className="text-[11px] font-semibold text-[#F59E0B]"
                                title="Server-side auto triggers ignore missing or stale prices."
                              >
                                · {quoteAgeMs === null
                                  ? 'Price feed unavailable'
                                  : 'Price stale — triggers paused'}
                              </span>
                            )}
                            {(() => {
                              const hasLiveRunningPips = Boolean(
                                isRunningInProfit &&
                                  liveMetrics &&
                                  !liveMetrics.isLimitPending
                              );
                              const canShowStoredPips =
                                (trade.partialPips !== undefined ||
                                  trade.resultPips !== undefined) &&
                                (trade.status !== 'IN_PROFIT' ||
                                  (isRunningInProfit &&
                                    (trade.partialPips ?? 0) +
                                      (trade.resultPips ?? 0) >
                                      0));
                              if (!hasLiveRunningPips && !canShowStoredPips) {
                                return null;
                              }
                              const total = hasLiveRunningPips
                                ? liveMetrics!.floatingPips
                                : (trade.partialPips ?? 0) +
                                  (trade.resultPips ?? 0);
                              const unitLabel = hasLiveRunningPips
                                ? liveMetrics!.unitSuffix
                                : 'pips';
                              return (
                                <span
                                  className={`text-xs font-mono tabular-nums ${
                                    total >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
                                  }`}
                                >
                                  ({total >= 0 ? '+' : ''}
                                  {total.toFixed(1)} {unitLabel}
                                  {trade.partialPips !== undefined &&
                                  trade.partialPips !== 0
                                    ? ` · ${trade.partialPips >= 0 ? '+' : ''}${trade.partialPips.toFixed(
                                        1
                                      )}p partial`
                                    : ''}
                                  )
                                </span>
                              );
                            })()}
                          </div>
                          <div className="text-xs font-mono tabular-nums text-[#8B97A8]">
                            {trade.orderType === 'LIMIT' ? 'Limit Entry' : 'Entry'}{' '}
                            {trade.entryPrice} · SL {trade.stopLoss}
                            {trade.tp1 ? ` · TP1 ${trade.tp1}` : ''}
                            {trade.tp2 ? ` · TP2 ${trade.tp2}` : ''}
                            {trade.riskPct && trade.riskPct.toLowerCase() !== 'off'
                              ? ` · Risk ${trade.riskPct}`
                              : ''}{' '}
                            · {trade.copiedCount} copies · {trade.likes} likes
                            {(trade.telegramReactionCount ?? 0) > 0 && (
                              <span className="text-[#38BDF8] font-medium">
                                {' '}
                                · TG {trade.telegramReactionSummary || trade.telegramReactionCount}
                              </span>
                            )}
                          </div>
                          {liveMetrics && (
                            <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums pt-0.5">
                              <span className="inline-flex items-center gap-1 text-[#8B97A8]">
                                <Activity
                                  className="w-3 h-3 text-[#3B82F6]"
                                  aria-hidden="true"
                                />
                                Live{' '}
                                <span className="text-white font-semibold">
                                  {liveMetrics.formattedPrice}
                                </span>
                              </span>
                              {liveMetrics.isLimitPending ? (
                                <span className="text-[#F59E0B]">
                                  · {liveMetrics.distanceToEntryPips.toFixed(1)}{' '}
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
                                  · {liveMetrics.floatingPips >= 0 ? '+' : ''}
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
                              {liveMetrics.trigger === 'NEAR_TP2' && (
                                <span className="text-[#F59E0B]">· Approaching TP2</span>
                              )}
                              {liveMetrics.trigger === 'NEAR_TP1' && (
                                <span className="text-[#F59E0B]">· Approaching TP1</span>
                              )}
                              {liveMetrics.trigger === 'PROFIT_TARGET' && (
                                <span className="text-[#10B981]">· Profit Milestone Hit</span>
                              )}
                              {liveMetrics.trigger === 'SL_HIT' && (
                                <span className="text-[#EF4444]">· SL Zone Touched</span>
                              )}
                              {liveMetrics.trigger === 'LIMIT_FILLED' && (
                                <span className="text-[#3B82F6]">· Limit Reached</span>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {onToggleAutoTrigger &&
                            trade.status !== 'CLOSED_WIN' &&
                            trade.status !== 'CLOSED_LOSS' && (
                              <button
                                type="button"
                                onClick={() => onToggleAutoTrigger(trade)}
                                title="Automatically check price triggers and deliver Telegram updates from the server scheduler, even when Owner Studio is closed"
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border cursor-pointer whitespace-nowrap ${
                                  trade.autoTriggerAlerts
                                    ? 'bg-[#231A09] border-[#F59E0B]/60 text-[#F59E0B]'
                                    : 'bg-[#131924] hover:bg-[#1B2434] border-[#243044] text-[#8B97A8] hover:text-white'
                                }`}
                              >
                                <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                                {trade.autoTriggerAlerts ? 'Auto-Alert: On' : 'Auto-Alert: Off'}
                              </button>
                            )}

                          <button
                            type="button"
                            onClick={() => triggerBroadcast(trade)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#3B82F6] rounded cursor-pointer whitespace-nowrap"
                          >
                            <Send className="w-3.5 h-3.5" aria-hidden="true" />
                            Broadcast Alert
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setShareCardPayload({ tradeId: trade.id })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded cursor-pointer whitespace-nowrap"
                          >
                            <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                            Generate Card
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setOpenOwnerTimelineId(isTimelineOpen ? null : trade.id)
                            }
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border cursor-pointer ${
                              isTimelineOpen
                                ? 'bg-[#1B2638] border-[#3B82F6]/60 text-white'
                                : 'bg-[#131924] hover:bg-[#1B2434] border-[#243044] text-[#C5D0DF]'
                            }`}
                          >
                            <History className="w-3.5 h-3.5" aria-hidden="true" />
                            Timeline
                            {timelineBadgeCount > 0 ? ` (${timelineBadgeCount})` : ''}
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              isEditing ? setEditingTradeId(null) : startEditTrade(trade)
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-white rounded cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                            Edit / Charts
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setEditingTradeId(null);
                              setOutcomeTradeId(isOutcome ? null : trade.id);
                              setPipsInput(
                                trade.resultPips !== undefined && trade.resultPips !== 0
                                  ? String(Math.abs(trade.resultPips))
                                  : ''
                              );
                              setPartialPipsInput(
                                trade.partialPips !== undefined && trade.partialPips !== 0
                                  ? String(Math.abs(trade.partialPips))
                                  : ''
                              );
                              setOutcomeNoteInput('');
                              setOutcomeImageInput(trade.outcomeImageUrl ?? '');
                              setOutcomeUploadErr(null);
                              setMoveSlToBreakeven(false);
                              setShowOutcomePreview(false);
                            }}
                            className="px-3 py-1.5 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#C5D0DF] rounded cursor-pointer"
                          >
                            Update Position
                          </button>

                          {trade.status !== 'ACTIVE' && (
                            <button
                              type="button"
                              onClick={() => {
                                if (
                                  !window.confirm(
                                    'Are you sure you want to reset this trade back to Active status? Running profits will be cleared and auto-alerts reset.'
                                  )
                                ) {
                                  return;
                                }
                                onUpdateTradeStatus(trade, 'ACTIVE', undefined, false, {
                                  partialPips: undefined,
                                });
                              }}
                              title="Silently reset status back to Active and clear profit/TP1 locks without posting to Telegram — auto-alerts wait until live price hits the levels."
                              className="px-3 py-1.5 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#F59E0B]/40 text-[#F59E0B] rounded cursor-pointer whitespace-nowrap"
                            >
                              Reset Active
                            </button>
                          )}

                          {isClosedTrade && shouldCollapseOwnerClosed && (
                            <button
                              type="button"
                              onClick={toggleClosedOwnerExpand}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#8B97A8] hover:text-white rounded cursor-pointer"
                            >
                              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                              Collapse
                            </button>
                          )}

                          {isConfirmDelete ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteTrade(trade);
                                  setConfirmDeleteTradeId(null);
                                }}
                                className="px-2.5 py-1.5 text-xs font-semibold bg-[#EF4444] text-white rounded cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTradeId(null)}
                                className="px-2 py-1.5 text-xs text-[#8B97A8] hover:text-white cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTradeId(trade.id)}
                              aria-label={`Delete ${trade.symbol}`}
                              className="p-1.5 text-[#6E7B8F] hover:text-[#EF4444] bg-[#131924] border border-[#1E2532] rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <p className="text-xs leading-relaxed text-[#A8B4C4]">{trade.notes}</p>

                      {isTimelineOpen && (
                        <div className="p-3.5 bg-[#101622] border border-[#1E293B] rounded-md space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-white">
                              Trade Lifecycle Timeline
                            </span>
                            <button
                              type="button"
                              onClick={() => setOpenOwnerTimelineId(null)}
                              className="text-[11px] text-[#8B97A8] hover:text-white cursor-pointer"
                            >
                              Close
                            </button>
                          </div>
                          <TradeTimelineList
                            events={timelineEvents}
                            emptyLabel={
                              trade.notes
                                ? `Published setup: ${trade.notes}`
                                : 'Initial setup published on the desk.'
                            }
                          />
                        </div>
                      )}

                      {isOutcome && (
                        <div className="p-3.5 bg-[#121722] border border-[#243044] rounded-md space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] text-[#8B97A8] mr-1">
                                Quick Fill:
                              </span>
                              {liveMetrics && !liveMetrics.isLimitPending && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const val = Math.abs(liveMetrics.floatingPips).toFixed(1);
                                    setPipsInput(val);
                                    setOutcomeNoteInput((prev) =>
                                      prev.trim()
                                        ? prev
                                        : `${
                                            liveMetrics.floatingPips >= 0 ? 'Running +' : ''
                                          }${liveMetrics.floatingPips.toFixed(1)} ${
                                            liveMetrics.unitSuffix
                                          } near ${liveMetrics.formattedPrice}.`
                                    );
                                  }}
                                  className="px-2 py-1 text-[11px] font-mono font-semibold bg-[#0E1E19] hover:bg-[#142D25] border border-[#10B981]/40 text-[#34D399] rounded cursor-pointer"
                                >
                                  Use Live ({liveMetrics.floatingPips >= 0 ? '+' : ''}
                                  {liveMetrics.floatingPips.toFixed(1)}
                                  {liveMetrics.unitSuffix === 'pts' ? 'pts' : 'p'})
                                </button>
                              )}
                            <button
                              type="button"
                              onClick={() => {
                                setPipsInput('20');
                                setMoveSlToBreakeven(true);
                                setOutcomeNoteInput((prev) =>
                                  prev.trim()
                                    ? prev
                                    : 'Running +20 pips in profit. Stop Loss moved to breakeven.'
                                );
                              }}
                              className="px-2 py-1 text-[11px] font-medium bg-[#0D1118] hover:bg-[#1A2332] border border-[#1E2532] text-[#10B981] rounded cursor-pointer"
                            >
                              +20p · SL to BE
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPipsInput('30');
                                setOutcomeNoteInput((prev) =>
                                  prev.trim() ? prev : 'Running +30 pips in profit.'
                                );
                              }}
                              className="px-2 py-1 text-[11px] font-medium bg-[#0D1118] hover:bg-[#1A2332] border border-[#1E2532] text-[#10B981] rounded cursor-pointer"
                            >
                              +30p Running
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPartialPipsInput('30');
                                setMoveSlToBreakeven(true);
                                setOutcomeNoteInput((prev) =>
                                  prev.trim()
                                    ? prev
                                    : 'TP1 hit (+30 pips). Stop Loss moved to breakeven.'
                                );
                              }}
                              className="px-2 py-1 text-[11px] font-medium bg-[#0D1118] hover:bg-[#1A2332] border border-[#1E2532] text-[#10B981] rounded cursor-pointer"
                            >
                              TP1 +30p Partial
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPipsInput('0');
                                setMoveSlToBreakeven(false);
                                setOutcomeNoteInput((prev) =>
                                  prev.trim()
                                    ? prev
                                    : 'Closed at breakeven (0 pips).'
                                );
                              }}
                              className="px-2 py-1 text-[11px] font-medium bg-[#0D1118] hover:bg-[#1A2332] border border-[#1E2532] text-[#C5D0DF] rounded cursor-pointer"
                            >
                              Breakeven (0p)
                            </button>
                            </div>
                            <span className="text-[10px] font-mono text-[#8B97A8]">
                              TG Route:{' '}
                              <strong className="text-[#F59E0B]">
                                {trade.telegramTarget === 'VIP_ONLY'
                                  ? 'VIP Channel Only (Unlocked)'
                                  : trade.isVip
                                  ? 'Unlocked → VIP · Teaser → Free'
                                  : 'Free Channel'}
                              </strong>
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2.5">
                            <div className="flex items-center gap-1.5">
                              <label className="text-xs text-[#8B97A8]">
                                Partial Pips:
                              </label>
                              <input
                                type="number"
                                step="0.5"
                                value={partialPipsInput}
                                placeholder="TP1"
                                onChange={(e) => setPartialPipsInput(e.target.value)}
                                className="w-20 bg-[#0D1118] border border-[#1E2532] rounded px-2 py-1.5 text-xs font-mono text-white placeholder-[#6E7B8F] outline-none"
                              />
                            </div>
                            <div className="flex items-center gap-1.5">
                              <label className="text-xs text-[#8B97A8]">
                                {partialPipsInput.trim() ? 'Runner Pips:' : 'Pips (opt):'}
                              </label>
                              <input
                                type="number"
                                step="0.5"
                                value={pipsInput}
                                placeholder="e.g. 30"
                                onChange={(e) => setPipsInput(e.target.value)}
                                className="w-24 bg-[#0D1118] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono text-white placeholder-[#6E7B8F] outline-none"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => applyOutcome(trade, 'IN_PROFIT')}
                              className="px-3 py-1.5 text-xs font-semibold bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[#10B981]/50 text-[#10B981] rounded cursor-pointer"
                            >
                              Running in Profit
                            </button>
                            <button
                              type="button"
                              onClick={() => applyOutcome(trade, 'TP1_HIT')}
                              className="px-3 py-1.5 text-xs font-semibold bg-[#10B981]/20 text-[#10B981] rounded cursor-pointer"
                            >
                              TP1 Hit
                            </button>
                            <button
                              type="button"
                              onClick={() => applyOutcome(trade, 'CLOSED_WIN')}
                              className="px-3 py-1.5 text-xs font-semibold bg-[#10B981] text-white rounded cursor-pointer"
                            >
                              Closed Win
                            </button>
                            <button
                              type="button"
                              onClick={() => applyOutcome(trade, 'CLOSED_LOSS')}
                              className="px-3 py-1.5 text-xs font-semibold bg-[#EF4444] text-white rounded cursor-pointer"
                            >
                              Stopped Out
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (
                                  !window.confirm(
                                    'Are you sure you want to reset this trade back to Active status? Running profits will be cleared and auto-alerts reset.'
                                  )
                                ) {
                                  return;
                                }
                                applyOutcome(trade, 'ACTIVE');
                              }}
                              className="px-3 py-1.5 text-xs font-medium bg-[#1A2332] text-[#C5D0DF] rounded cursor-pointer"
                            >
                              Reset Active
                            </button>
                          </div>

                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-medium text-[#10B981]">
                                Profits Running / Outcome Chart Image (optional)
                              </span>
                              <div className="flex items-center gap-3">
                                {outcomeImageInput && (
                                  <button
                                    type="button"
                                    onClick={() => setOutcomeImageInput('')}
                                    className="text-[11px] text-[#8B97A8] hover:text-[#EF4444] cursor-pointer"
                                  >
                                    Remove image
                                  </button>
                                )}
                                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[#10B981]/40 text-[#10B981] rounded cursor-pointer">
                                  <Upload className="w-3 h-3" aria-hidden="true" />
                                  {outcomeUploadBusy ? 'Uploading...' : 'Upload Chart'}
                                  <input
                                    type="file"
                                    accept="image/*"
                                    disabled={outcomeUploadBusy}
                                    className="hidden"
                                    onChange={handleOutcomeChartUpload}
                                  />
                                </label>
                              </div>
                            </div>
                            <input
                              type="url"
                              maxLength={500}
                              value={outcomeImageInput}
                              onChange={(e) => setOutcomeImageInput(e.target.value)}
                              placeholder="Upload profits running chart or paste https://..."
                              className="w-full bg-[#0D1118] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs text-white placeholder-[#6E7B8F] outline-none"
                            />
                            {isSafeHttpsImageUrl(outcomeImageInput) && (
                              <div className="w-40 border border-[#1E2532] bg-[#090C11] rounded overflow-hidden">
                                <img
                                  src={outcomeImageInput}
                                  alt="Profits running chart preview"
                                  referrerPolicy="no-referrer"
                                  className="w-full h-24 object-contain"
                                />
                              </div>
                            )}
                            {outcomeUploadErr && (
                              <p className="text-[11px] text-[#EF4444]">
                                {outcomeUploadErr}
                              </p>
                            )}
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-[#C5D0DF] mb-1">
                              Trade Notes (included in update alert)
                            </label>
                            <input
                              type="text"
                              maxLength={1000}
                              value={outcomeNoteInput}
                              onChange={(e) => setOutcomeNoteInput(e.target.value)}
                              placeholder="Write a trade note for this update (leave blank to keep the setup's current note)..."
                              className="w-full bg-[#0D1118] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs text-white placeholder-[#6E7B8F] outline-none"
                            />
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-4">
                              <label className="inline-flex items-center gap-2 text-[11px] text-[#10B981] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={moveSlToBreakeven}
                                  onChange={(e) => setMoveSlToBreakeven(e.target.checked)}
                                  className="accent-[#10B981]"
                                />
                                <span>Move Stop Loss to Breakeven (protect trade at entry)</span>
                              </label>
                              <label className="inline-flex items-center gap-2 text-[11px] text-[#C5D0DF] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={outcomeNotifyTelegram}
                                  onChange={(e) =>
                                    setOutcomeNotifyTelegram(e.target.checked)
                                  }
                                  className="accent-[#3B82F6]"
                                />
                                <span>Send Telegram update alert</span>
                              </label>
                              {outcomeNotifyTelegram && (
                                <label className="inline-flex items-center gap-2 text-[11px] text-[#8B97A8] cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={outcomeIncludeLinks}
                                    onChange={(e) =>
                                      setOutcomeIncludeLinks(e.target.checked)
                                    }
                                    className="accent-[#3B82F6]"
                                  />
                                  <span>Include website links</span>
                                </label>
                              )}
                            </div>

                            {outcomeNotifyTelegram && (
                              <button
                                type="button"
                                onClick={() => setShowOutcomePreview((v) => !v)}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#3B82F6] hover:text-white cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                {showOutcomePreview ? 'Hide Preview' : 'Preview Telegram'}
                              </button>
                            )}
                          </div>

                          {outcomeNotifyTelegram && showOutcomePreview && (() => {
                            const parsedRes = pipsInput.trim()
                              ? parseFloat(pipsInput.trim())
                              : NaN;
                            const parsedPart = partialPipsInput.trim()
                              ? parseFloat(partialPipsInput.trim())
                              : NaN;
                            const originUrl =
                              typeof window !== 'undefined'
                                ? window.location.origin
                                : 'https://fbmforex.app';
                            const previewStatus: TradeStatus =
                              trade.status === 'ACTIVE' ? 'IN_PROFIT' : trade.status;
                            const text = buildFormattedTradeAlert({
                              symbol: trade.symbol,
                              side: trade.side,
                              orderType: trade.orderType,
                              timeframe: trade.timeframe,
                              status: previewStatus,
                              eventKind: 'OUTCOME_UPDATE',
                              entryPrice: trade.entryPrice,
                              stopLoss: moveSlToBreakeven
                                ? trade.entryPrice
                                : trade.stopLoss,
                              tp1: trade.tp1,
                              tp2: trade.tp2,
                              riskPct: trade.riskPct,
                              notes: outcomeNoteInput.trim() || trade.notes,
                              isVip: trade.isVip,
                              revealVipLevels: Boolean(
                                trade.isVip ||
                                  trade.telegramTarget === 'VIP_ONLY' ||
                                  trade.telegramTarget === 'BOTH'
                              ),
                              resultPips: !isNaN(parsedRes) ? parsedRes : undefined,
                              partialPips: !isNaN(parsedPart)
                                ? Math.abs(parsedPart)
                                : undefined,
                              movedToBreakeven: moveSlToBreakeven,
                              outcomeHint:
                                pipsInput.trim() === '0' ? 'BREAKEVEN' : undefined,
                              includeLinks: outcomeIncludeLinks,
                              tradesUrl: `${originUrl}/#trades`,
                              liveChatUrl: `${originUrl}/#live-chat`,
                            }).plainText;
                            return (
                              <pre className="p-3 bg-[#090C11] border border-[#1E2532] rounded text-[11px] font-mono text-[#C5D0DF] whitespace-pre-wrap leading-relaxed">
                                {text}
                              </pre>
                            );
                          })()}
                        </div>
                      )}

                      {isEditing && (
                        <div className="p-4 bg-[#121722] border border-[#243044] rounded-md space-y-3">
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                            <div>
                              <label className="block text-[11px] text-[#8B97A8] mb-1">
                                Entry
                              </label>
                              <input
                                type="text"
                                maxLength={24}
                                value={tradeForm.entryPrice}
                                onChange={(e) =>
                                  setTradeForm((f) => ({
                                    ...f,
                                    entryPrice: e.target.value,
                                  }))
                                }
                                className="w-full bg-[#0D1118] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-[#EF4444] mb-1">
                                Stop Loss
                              </label>
                              <input
                                type="text"
                                maxLength={24}
                                value={tradeForm.stopLoss}
                                onChange={(e) =>
                                  setTradeForm((f) => ({ ...f, stopLoss: e.target.value }))
                                }
                                className="w-full bg-[#0D1118] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-[#10B981] mb-1">
                                TP1
                              </label>
                              <input
                                type="text"
                                maxLength={24}
                                value={tradeForm.tp1}
                                placeholder="Optional"
                                onChange={(e) =>
                                  setTradeForm((f) => ({ ...f, tp1: e.target.value }))
                                }
                                className="w-full bg-[#0D1118] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-[#10B981] mb-1">
                                TP2
                              </label>
                              <input
                                type="text"
                                maxLength={24}
                                value={tradeForm.tp2}
                                placeholder="Optional"
                                onChange={(e) =>
                                  setTradeForm((f) => ({ ...f, tp2: e.target.value }))
                                }
                                className="w-full bg-[#0D1118] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-[#8B97A8] mb-1">
                                Suggested Risk
                              </label>
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  maxLength={16}
                                  disabled={tradeForm.riskPct === 'Off'}
                                  value={tradeForm.riskPct}
                                  onChange={(e) =>
                                    setTradeForm((f) => ({ ...f, riskPct: e.target.value }))
                                  }
                                  className="w-full bg-[#0D1118] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none disabled:text-[#6E7B8F]"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTradeForm((f) => ({
                                      ...f,
                                      riskPct: f.riskPct === 'Off' ? '1.0%' : 'Off',
                                    }))
                                  }
                                  className={`px-2 py-1.5 text-[11px] font-semibold rounded border cursor-pointer ${
                                    tradeForm.riskPct === 'Off'
                                      ? 'bg-[#253042] border-[#3B82F6] text-white'
                                      : 'bg-[#0D1118] border-[#1E2532] text-[#8B97A8] hover:text-white'
                                  }`}
                                >
                                  Off
                                </button>
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] text-[#8B97A8] mb-1">
                                Order Type
                              </label>
                              <select
                                value={tradeForm.orderType}
                                onChange={(e) => {
                                  const nextOrderType = e.target.value as OrderType;
                                  setTradeForm((f) => ({
                                    ...f,
                                    orderType: nextOrderType,
                                    snapshotUrl: isDefaultSignalImageUrl(f.snapshotUrl)
                                      ? getDefaultSignalImage(
                                          trade.side,
                                          trade.symbol,
                                          nextOrderType
                                        )
                                      : f.snapshotUrl,
                                  }));
                                }}
                                className="w-full bg-[#0D1118] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs text-white outline-none"
                              >
                                <option value="OFF">Off</option>
                                <option value="MARKET">Market Execution</option>
                                <option value="LIMIT">
                                  {trade.side === 'BUY' ? 'Buy Limit Order' : 'Sell Limit Order'}
                                </option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] text-[#8B97A8] mb-1">
                                Setup Type
                              </label>
                              <div className="flex items-center gap-1">
                                <select
                                  value={tradeForm.setupType}
                                  onChange={(e) =>
                                    setTradeForm((f) => ({
                                      ...f,
                                      setupType: e.target.value as SetupType,
                                    }))
                                  }
                                  className="flex-1 bg-[#0D1118] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs text-white outline-none"
                                >
                                  <option value="High Conviction">High Conviction</option>
                                  <option value="Swing Setup">Swing Setup</option>
                                  <option value="Intraday Scalp">Intraday Scalp</option>
                                  <option value="Breakout">Breakout</option>
                                  <option value="Off">Off</option>
                                </select>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTradeForm((f) => ({
                                      ...f,
                                      setupType:
                                        f.setupType === 'Off' ? 'High Conviction' : 'Off',
                                    }))
                                  }
                                  className={`px-2 py-1.5 text-[11px] font-semibold rounded border cursor-pointer ${
                                    tradeForm.setupType === 'Off'
                                      ? 'bg-[#253042] border-[#3B82F6] text-white'
                                      : 'bg-[#0D1118] border-[#1E2532] text-[#8B97A8] hover:text-white'
                                  }`}
                                >
                                  Off
                                </button>
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label className="text-[11px] text-[#8B97A8]">
                                  Before Chart / Signal Image
                                </label>
                                <div className="flex items-center gap-2.5">
                                  {!isDefaultSignalImageUrl(tradeForm.snapshotUrl) && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setTradeForm((f) => ({
                                          ...f,
                                          snapshotUrl: getDefaultSignalImage(
                                            trade.side,
                                            trade.symbol,
                                            f.orderType
                                          ),
                                        }))
                                      }
                                      className="text-[11px] text-[#8B97A8] hover:text-white cursor-pointer"
                                    >
                                      Reset default
                                    </button>
                                  )}
                                  <label className="inline-flex items-center gap-1 text-[11px] text-[#3B82F6] hover:text-white cursor-pointer">
                                    <Upload className="w-3 h-3" aria-hidden="true" />
                                    {tradeUploadBusy === 'before' ? 'Uploading...' : 'Upload'}
                                    <input
                                      type="file"
                                      accept="image/*"
                                      className="hidden"
                                      onChange={(e) => handleTradeChartUpload(e, 'before')}
                                    />
                                  </label>
                                </div>
                              </div>
                              <input
                                type="text"
                                maxLength={500}
                                value={tradeForm.snapshotUrl}
                                onChange={(e) =>
                                  setTradeForm((f) => ({
                                    ...f,
                                    snapshotUrl: e.target.value,
                                  }))
                                }
                                placeholder={getDefaultSignalImage(
                                  trade.side,
                                  trade.symbol,
                                  tradeForm.orderType
                                )}
                                className="w-full bg-[#0D1118] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs text-white outline-none"
                              />
                            </div>

                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label className="text-[11px] text-[#10B981]">
                                  After Chart (Outcome Recap)
                                </label>
                                <label className="inline-flex items-center gap-1 text-[11px] text-[#10B981] hover:text-white cursor-pointer">
                                  <Upload className="w-3 h-3" aria-hidden="true" />
                                  {tradeUploadBusy === 'after' ? 'Uploading...' : 'Upload'}
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={(e) => handleTradeChartUpload(e, 'after')}
                                  />
                                </label>
                              </div>
                              <input
                                type="url"
                                maxLength={500}
                                value={tradeForm.outcomeImageUrl}
                                onChange={(e) =>
                                  setTradeForm((f) => ({
                                    ...f,
                                    outcomeImageUrl: e.target.value,
                                  }))
                                }
                                placeholder="https://..."
                                className="w-full bg-[#0D1118] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs text-white outline-none"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] text-[#8B97A8] mb-1">
                              Public / VIP Setup Notes
                            </label>
                            <textarea
                              rows={2}
                              maxLength={1000}
                              value={tradeForm.notes}
                              onChange={(e) =>
                                setTradeForm((f) => ({ ...f, notes: e.target.value }))
                              }
                              className="w-full bg-[#0D1118] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs text-white outline-none resize-none"
                            />
                          </div>

                          {/* Pips Auto-Calculator + Auto-Alerts & Telegram Routing inside Edit */}
                          {(() => {
                            const editPips = calculateTradePipsSummary(
                              trade.symbol,
                              trade.side,
                              tradeForm.entryPrice,
                              tradeForm.stopLoss,
                              tradeForm.tp1,
                              tradeForm.tp2
                            );
                            const editProfitNum = parseFloat(tradeForm.autoProfitPips);
                            const editBufNum = parseFloat(tradeForm.autoNearTpBufferPips);
                            const editProfitPrice =
                              Number.isFinite(editProfitNum) && editProfitNum > 0
                                ? computePriceAtPipOffset(
                                    trade.symbol,
                                    trade.side,
                                    tradeForm.entryPrice,
                                    editProfitNum
                                  )
                                : null;
                            const editNearTp1Price =
                              editPips.tp1Pips !== null &&
                              Number.isFinite(editBufNum) &&
                              editBufNum > 0 &&
                              editPips.tp1Pips > editBufNum
                                ? computePriceAtPipOffset(
                                    trade.symbol,
                                    trade.side,
                                    tradeForm.entryPrice,
                                    editPips.tp1Pips - editBufNum
                                  )
                                : null;
                            const editNearTp2Price =
                              editPips.tp2Pips !== null &&
                              Number.isFinite(editBufNum) &&
                              editBufNum > 0 &&
                              editPips.tp2Pips > editBufNum
                                ? computePriceAtPipOffset(
                                    trade.symbol,
                                    trade.side,
                                    tradeForm.entryPrice,
                                    editPips.tp2Pips - editBufNum
                                  )
                                : null;
                            return (
                              <div className="p-3 bg-[#0D1118] border border-[#1E2532] rounded-md space-y-2.5">
                                {(editPips.stopPips !== null ||
                                  editPips.tp1Pips !== null ||
                                  editPips.tp2Pips !== null) && (
                                  <div className="grid grid-cols-3 gap-2 pb-2 border-b border-[#18202C] text-[11px] font-mono tabular-nums">
                                    <div>
                                      <span className="text-[#8B97A8]">SL: </span>
                                      <span className="text-[#EF4444] font-semibold">
                                        {editPips.stopPips !== null
                                          ? `${editPips.stopPips.toFixed(1)} ${editPips.unitSuffix}`
                                          : '—'}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-[#8B97A8]">TP1: </span>
                                      <span className="text-[#10B981] font-semibold">
                                        {editPips.tp1Pips !== null
                                          ? `+${editPips.tp1Pips.toFixed(1)} ${editPips.unitSuffix}${
                                              editPips.tp1Rr ? ` (1:${editPips.tp1Rr.toFixed(1)})` : ''
                                            }`
                                          : '—'}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-[#8B97A8]">TP2: </span>
                                      <span className="text-[#10B981] font-semibold">
                                        {editPips.tp2Pips !== null
                                          ? `+${editPips.tp2Pips.toFixed(1)} ${editPips.unitSuffix}${
                                              editPips.tp2Rr ? ` (1:${editPips.tp2Rr.toFixed(1)})` : ''
                                            }`
                                          : '—'}
                                      </span>
                                    </div>
                                  </div>
                                )}

                                <div className="flex flex-wrap items-center justify-between gap-3">
                                  <label className="inline-flex items-center gap-2 text-xs text-[#C5D0DF] cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={tradeForm.autoTriggerAlerts}
                                      onChange={(e) =>
                                        setTradeForm((f) => ({
                                          ...f,
                                          autoTriggerAlerts: e.target.checked,
                                        }))
                                      }
                                      className="accent-[#F59E0B]"
                                    />
                                    <span>Auto-Trigger TP1 / TP2 / SL / Limit</span>
                                  </label>

                                  <div className="flex flex-wrap items-center gap-2">
                                    <label className="inline-flex items-center gap-2 text-xs text-[#10B981] cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={tradeForm.autoProfitAlertEnabled}
                                        onChange={(e) =>
                                          setTradeForm((f) => ({
                                            ...f,
                                            autoProfitAlertEnabled: e.target.checked,
                                          }))
                                        }
                                        className="accent-[#10B981]"
                                      />
                                      <span>Running Profit @</span>
                                    </label>
                                    <input
                                      type="number"
                                      min={1}
                                      step={1}
                                      value={tradeForm.autoProfitPips}
                                      onChange={(e) =>
                                        setTradeForm((f) => ({
                                          ...f,
                                          autoProfitPips: e.target.value,
                                        }))
                                      }
                                      className="w-16 bg-[#131924] border border-[#243044] rounded px-2 py-1 text-xs font-mono text-white outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setTradeForm((f) => ({
                                          ...f,
                                          autoProfitPips: String(editPips.suggestedProfitAlertPips),
                                        }))
                                      }
                                      className="px-2 py-1 text-[10px] font-mono bg-[#131924] border border-[#243044] text-[#34D399] rounded cursor-pointer"
                                    >
                                      Auto ({editPips.suggestedProfitAlertPips})
                                    </button>
                                    {editProfitPrice && (
                                      <span className="text-[11px] font-mono text-[#34D399]">
                                        @ {editProfitPrice}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-3">
                                  <div className="flex flex-wrap items-center gap-4">
                                    <label className="inline-flex items-center gap-2 text-[11px] text-[#C5D0DF] cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={tradeForm.autoProfitMoveSlBe}
                                        onChange={(e) =>
                                          setTradeForm((f) => ({
                                            ...f,
                                            autoProfitMoveSlBe: e.target.checked,
                                          }))
                                        }
                                        className="accent-[#10B981]"
                                      />
                                      <span>Move SL to Breakeven at profit pip</span>
                                    </label>

                                    <label className="inline-flex items-center gap-2 text-[11px] text-[#C5D0DF] cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={tradeForm.autoTp1MoveSlBe}
                                        onChange={(e) =>
                                          setTradeForm((f) => ({
                                            ...f,
                                            autoTp1MoveSlBe: e.target.checked,
                                          }))
                                        }
                                        className="accent-[#10B981]"
                                      />
                                      <span>Move SL to Breakeven on TP1</span>
                                    </label>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-3">
                                    <label className="inline-flex items-center gap-1.5 text-xs text-[#C5D0DF] cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={tradeForm.autoNearTp1Enabled}
                                        onChange={(e) =>
                                          setTradeForm((f) => ({
                                            ...f,
                                            autoNearTp1Enabled: e.target.checked,
                                          }))
                                        }
                                        className="accent-[#F59E0B]"
                                      />
                                      <span>Near TP1</span>
                                    </label>
                                    <label className="inline-flex items-center gap-1.5 text-xs text-[#C5D0DF] cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={tradeForm.autoNearTp2Enabled}
                                        onChange={(e) =>
                                          setTradeForm((f) => ({
                                            ...f,
                                            autoNearTp2Enabled: e.target.checked,
                                          }))
                                        }
                                        className="accent-[#F59E0B]"
                                      />
                                      <span>Near TP2</span>
                                    </label>
                                    <div className="flex items-center gap-1 text-[11px]">
                                      <span className="text-[#8B97A8]">within</span>
                                      <input
                                        type="number"
                                        min={1}
                                        step={0.5}
                                        value={tradeForm.autoNearTpBufferPips}
                                        onChange={(e) =>
                                          setTradeForm((f) => ({
                                            ...f,
                                            autoNearTpBufferPips: e.target.value,
                                          }))
                                        }
                                        className="w-14 bg-[#131924] border border-[#243044] rounded px-1.5 py-0.5 text-xs font-mono text-white outline-none"
                                      />
                                      <span className="text-[#8B97A8] font-mono">
                                        {editPips.unitSuffix}
                                      </span>
                                    </div>
                                    {(editNearTp1Price || editNearTp2Price) && (
                                      <span className="text-[11px] font-mono text-[#F59E0B]">
                                        {editNearTp1Price ? `TP1@${editNearTp1Price}` : ''}{' '}
                                        {editNearTp2Price ? `TP2@${editNearTp2Price}` : ''}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })()}

                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-4">
                              <label className="inline-flex items-center gap-2 text-xs text-white cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={tradeForm.isVip}
                                  onChange={(e) =>
                                    setTradeForm((f) => ({ ...f, isVip: e.target.checked }))
                                  }
                                  className="accent-[#3B82F6]"
                                />
                                <span>VIP Members Only (hide levels from public visitors)</span>
                              </label>

                              <div className="flex items-center gap-1.5">
                                <span className="text-[11px] text-[#8B97A8]">TG Channel:</span>
                                <select
                                  value={tradeForm.telegramTarget}
                                  onChange={(e) =>
                                    setTradeForm((f) => ({
                                      ...f,
                                      telegramTarget: e.target.value as TelegramTargetChannel,
                                    }))
                                  }
                                  className="bg-[#0D1118] border border-[#243044] rounded px-2 py-1 text-xs text-white outline-none"
                                >
                                  {tradeForm.isVip ? (
                                    <>
                                      <option value="AUTO">Unlocked → VIP · Teaser → Free</option>
                                      <option value="VIP_ONLY">VIP Channel Only (No Free Teaser)</option>
                                    </>
                                  ) : (
                                    <>
                                      <option value="AUTO">Free Channel Only</option>
                                      <option value="VIP_ONLY">VIP Channel Only</option>
                                      <option value="BOTH">Both Free &amp; VIP Channels</option>
                                    </>
                                  )}
                                </select>
                              </div>

                              <label className="inline-flex items-center gap-2 text-xs text-[#C5D0DF] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={tradeForm.notifyTelegram}
                                  onChange={(e) =>
                                    setTradeForm((f) => ({
                                      ...f,
                                      notifyTelegram: e.target.checked,
                                    }))
                                  }
                                  className="accent-[#3B82F6]"
                                />
                                <span>Send Telegram update alert</span>
                              </label>

                              {tradeForm.notifyTelegram &&
                                (trade.telegramMessageRefs?.length ?? 0) > 0 && (
                                  <label className="inline-flex items-center gap-2 text-xs text-[#38BDF8] cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={tradeForm.editExistingTelegram}
                                      onChange={(e) =>
                                        setTradeForm((f) => ({
                                          ...f,
                                          editExistingTelegram: e.target.checked,
                                        }))
                                      }
                                      className="accent-[#38BDF8]"
                                    />
                                    <span>
                                      Edit existing Telegram post in place (no duplicate message)
                                    </span>
                                  </label>
                                )}

                              {trade.status !== 'ACTIVE' && (
                                <label className="inline-flex items-center gap-2 text-xs text-[#F59E0B] cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={tradeForm.resetToActive}
                                    onChange={(e) =>
                                      setTradeForm((f) => ({
                                        ...f,
                                        resetToActive: e.target.checked,
                                      }))
                                    }
                                    className="accent-[#F59E0B]"
                                  />
                                  <span>
                                    Reset status to Active &amp; wait for live price before auto-alerting
                                  </span>
                                </label>
                              )}

                              {tradeForm.notifyTelegram && (
                                <label className="inline-flex items-center gap-2 text-xs text-[#8B97A8] cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={tradeForm.includeLinks}
                                    onChange={(e) =>
                                      setTradeForm((f) => ({
                                        ...f,
                                        includeLinks: e.target.checked,
                                      }))
                                    }
                                    className="accent-[#3B82F6]"
                                  />
                                  <span>Include website links</span>
                                </label>
                              )}
                            </div>

                            {tradeForm.notifyTelegram && (
                              <button
                                type="button"
                                onClick={() => setShowEditPreview((v) => !v)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#3B82F6] hover:text-white cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                {showEditPreview ? 'Hide Preview' : 'Preview Telegram'}
                              </button>
                            )}
                          </div>

                          {tradeForm.notifyTelegram && showEditPreview && (
                            <pre className="p-3 bg-[#090C11] border border-[#1E2532] rounded text-[11px] font-mono text-[#C5D0DF] whitespace-pre-wrap leading-relaxed">
                              {
                                buildFormattedTradeAlert({
                                  symbol: trade.symbol,
                                  side: trade.side,
                                  orderType: tradeForm.orderType,
                                  timeframe: trade.timeframe,
                                  status: tradeForm.resetToActive ? 'ACTIVE' : trade.status,
                                  eventKind: 'TRADE_UPDATE',
                                  editedInPlace:
                                    tradeForm.editExistingTelegram &&
                                    Boolean(trade.telegramMessageRefs?.length),
                                  entryPrice: tradeForm.entryPrice.trim() || 'TBD',
                                  stopLoss: tradeForm.stopLoss.trim() || 'TBD',
                                  tp1: tradeForm.tp1.trim() || undefined,
                                  tp2: tradeForm.tp2.trim() || undefined,
                                  riskPct: tradeForm.riskPct.trim() || 'Off',
                                  notes: tradeForm.notes.trim() || undefined,
                                  isVip: tradeForm.isVip,
                                  revealVipLevels: Boolean(
                                    tradeForm.isVip ||
                                      tradeForm.telegramTarget === 'VIP_ONLY' ||
                                      tradeForm.telegramTarget === 'BOTH'
                                  ),
                                  resultPips: tradeForm.resetToActive
                                    ? undefined
                                    : trade.resultPips,
                                  partialPips: tradeForm.resetToActive
                                    ? undefined
                                    : trade.partialPips,
                                  includeLinks: tradeForm.includeLinks,
                                  tradesUrl:
                                    typeof window !== 'undefined'
                                      ? `${window.location.origin}/#trades`
                                      : 'https://fbmforex.app/#trades',
                                  liveChatUrl:
                                    typeof window !== 'undefined'
                                      ? `${window.location.origin}/#live-chat`
                                      : 'https://fbmforex.app/#live-chat',
                                }).plainText
                              }
                            </pre>
                          )}



                          {tradeUploadErr && (
                            <p className="text-xs text-[#EF4444]">{tradeUploadErr}</p>
                          )}

                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingTradeId(null)}
                              className="px-3 py-1.5 text-xs text-[#8B97A8] hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={tradeUploadBusy !== null}
                              onClick={() => submitTradeEdit(trade)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white rounded cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              Save Changes
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                });
                })()}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: PRIVATE DRAFTS */}
        {activeTab === 'drafts' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleDraftSubmit}
              className="lg:col-span-5 border border-[#1E2532] bg-[#0D1118] rounded-lg p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#F59E0B]" aria-hidden="true" />
                  {editingDraftId ? 'Edit Private Draft' : 'New Private Draft'}
                </h2>
                {editingDraftId && (
                  <button
                    type="button"
                    onClick={resetDraftComposer}
                    className="text-xs text-[#8B97A8] hover:text-white cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] text-[#8B97A8] mb-1">Pair</label>
                  <select
                    value={PRESET_SYMBOLS.includes(draftSymbol) ? draftSymbol : 'CUSTOM'}
                    onChange={(e) =>
                      setDraftSymbol(e.target.value === 'CUSTOM' ? '' : e.target.value)
                    }
                    className="w-full bg-[#131924] border border-[#1E2532] rounded px-2 py-1.5 text-xs text-white outline-none"
                  >
                    {PRESET_SYMBOLS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                    <option value="CUSTOM">Custom</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-[#8B97A8] mb-1">Side</label>
                  <select
                    value={draftSide}
                    onChange={(e) => setDraftSide(e.target.value as OrderSide)}
                    className="w-full bg-[#131924] border border-[#1E2532] rounded px-2 py-1.5 text-xs text-white outline-none"
                  >
                    <option value="BUY">BUY</option>
                    <option value="SELL">SELL</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-[#8B97A8] mb-1">Timeframe</label>
                  <select
                    value={draftTimeframe}
                    onChange={(e) => setDraftTimeframe(e.target.value as Timeframe)}
                    className="w-full bg-[#131924] border border-[#1E2532] rounded px-2 py-1.5 text-xs font-mono text-white outline-none"
                  >
                    {(['5m', '15m', '1H', '4H', '1D'] as Timeframe[]).map((tf) => (
                      <option key={tf} value={tf}>
                        {tf}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {!PRESET_SYMBOLS.includes(draftSymbol) && (
                <input
                  type="text"
                  maxLength={20}
                  value={draftSymbol}
                  onChange={(e) => setDraftSymbol(e.target.value)}
                  placeholder="Custom Symbol"
                  className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-1.5 text-xs text-white outline-none"
                />
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  maxLength={24}
                  value={draftEntry}
                  onChange={(e) => setDraftEntry(e.target.value)}
                  placeholder="Entry Price"
                  className="w-full bg-[#131924] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                />
                <input
                  type="text"
                  maxLength={24}
                  value={draftSl}
                  onChange={(e) => setDraftSl(e.target.value)}
                  placeholder="Stop Loss"
                  className="w-full bg-[#131924] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                />
                <input
                  type="text"
                  maxLength={24}
                  value={draftTp1}
                  onChange={(e) => setDraftTp1(e.target.value)}
                  placeholder="TP1 (optional)"
                  className="w-full bg-[#131924] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                />
                <input
                  type="text"
                  maxLength={24}
                  value={draftTp2}
                  onChange={(e) => setDraftTp2(e.target.value)}
                  placeholder="TP2 (optional)"
                  className="w-full bg-[#131924] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] text-[#8B97A8] mb-1">Order Type</label>
                  <select
                    value={draftOrderType}
                    onChange={(e) => setDraftOrderType(e.target.value as OrderType)}
                    className="w-full bg-[#131924] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs text-white outline-none"
                  >
                    <option value="OFF">Off</option>
                    <option value="MARKET">Market Execution</option>
                    <option value="LIMIT">
                      {draftSide === 'BUY' ? 'Buy Limit Order' : 'Sell Limit Order'}
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-[#8B97A8] mb-1">Setup Type</label>
                  <div className="flex items-center gap-1">
                    <select
                      value={draftSetupType}
                      onChange={(e) => setDraftSetupType(e.target.value as SetupType)}
                      className="flex-1 bg-[#131924] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs text-white outline-none"
                    >
                      <option value="High Conviction">High Conviction</option>
                      <option value="Swing Setup">Swing Setup</option>
                      <option value="Intraday Scalp">Intraday Scalp</option>
                      <option value="Breakout">Breakout</option>
                      <option value="Off">Off</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftSetupType((prev) =>
                          prev === 'Off' ? 'High Conviction' : 'Off'
                        )
                      }
                      className={`px-2 py-1.5 text-[11px] font-semibold rounded border cursor-pointer ${
                        draftSetupType === 'Off'
                          ? 'bg-[#253042] border-[#3B82F6] text-white'
                          : 'bg-[#131924] border-[#1E2532] text-[#8B97A8] hover:text-white'
                      }`}
                    >
                      Off
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-[#8B97A8] mb-1">Suggested Risk</label>
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      maxLength={16}
                      disabled={draftRisk === 'Off'}
                      value={draftRisk}
                      onChange={(e) => setDraftRisk(e.target.value)}
                      placeholder="1.0%"
                      className="w-full bg-[#131924] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none disabled:text-[#6E7B8F]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setDraftRisk((prev) => (prev === 'Off' ? '1.0%' : 'Off'))
                      }
                      className={`px-2 py-1.5 text-[11px] font-semibold rounded border cursor-pointer ${
                        draftRisk === 'Off'
                          ? 'bg-[#253042] border-[#3B82F6] text-white'
                          : 'bg-[#131924] border-[#1E2532] text-[#8B97A8] hover:text-white'
                      }`}
                    >
                      Off
                    </button>
                  </div>
                </div>
              </div>

              <textarea
                rows={2}
                maxLength={1000}
                value={draftNotes}
                onChange={(e) => setDraftNotes(e.target.value)}
                placeholder="Public setup plan..."
                className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-xs text-white placeholder-[#6E7B8F] outline-none resize-none"
              />

              <textarea
                rows={2}
                maxLength={1000}
                value={draftPrivateNote}
                onChange={(e) => setDraftPrivateNote(e.target.value)}
                placeholder="Private owner note (never published)..."
                className="w-full bg-[#131924] border border-[#2C3546] rounded px-3 py-2 text-xs text-white placeholder-[#6E7B8F] outline-none resize-none"
              />

              <input
                type="text"
                maxLength={500}
                value={draftSnapshot}
                onChange={(e) => setDraftSnapshot(e.target.value)}
                placeholder={`Default ${draftSide} signal image attached on publish`}
                className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-1.5 text-xs text-white placeholder-[#6E7B8F] outline-none"
              />

              <input
                type="url"
                maxLength={500}
                value={draftOutcomeImg}
                onChange={(e) => setDraftOutcomeImg(e.target.value)}
                placeholder="After Chart HTTPS URL (optional)"
                className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-1.5 text-xs text-white placeholder-[#6E7B8F] outline-none"
              />

              <div className="space-y-2">
                <label className="inline-flex items-center gap-2 text-xs text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftIsVip}
                    onChange={(e) => setDraftIsVip(e.target.checked)}
                    className="accent-[#3B82F6]"
                  />
                  <span>Mark as VIP Members Only when published</span>
                </label>
                {draftIsVip && (
                  <label className="flex items-center gap-2 pl-5 text-xs text-[#F59E0B] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftTelegramTarget === 'VIP_ONLY'}
                      onChange={(e) =>
                        setDraftTelegramTarget(e.target.checked ? 'VIP_ONLY' : 'AUTO')
                      }
                      className="accent-[#F59E0B]"
                    />
                    <span>Share to VIP Telegram Channel Only (Skip Free Teaser)</span>
                  </label>
                )}
              </div>

              {draftError && <p className="text-xs text-[#EF4444]">{draftError}</p>}

              <button
                type="submit"
                disabled={draftSaving}
                className="w-full py-2.5 px-4 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white rounded-md transition-colors cursor-pointer"
              >
                {draftSaving
                  ? 'Saving Draft...'
                  : editingDraftId
                  ? 'Update Private Draft'
                  : 'Save Private Draft'}
              </button>
            </form>

            <div className="lg:col-span-7 space-y-4">
              {drafts.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border border-[#1E2532] bg-[#0D1118] rounded-lg">
                  <span className="text-xs text-[#A8B4C4]">
                    Telegram alert setting when publishing drafts live
                  </span>
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-2 text-xs text-white cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draftPublishNotifyTelegram}
                        onChange={(e) =>
                          setDraftPublishNotifyTelegram(e.target.checked)
                        }
                        className="accent-[#3B82F6]"
                      />
                      <span>Notify Telegram on publish</span>
                    </label>
                    {draftPublishNotifyTelegram && (
                      <label className="inline-flex items-center gap-2 text-xs text-[#8B97A8] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draftPublishIncludeLinks}
                          onChange={(e) =>
                            setDraftPublishIncludeLinks(e.target.checked)
                          }
                          className="accent-[#3B82F6]"
                        />
                        <span>Include website links</span>
                      </label>
                    )}
                  </div>
                </div>
              )}
              {drafts.length === 0 ? (
                <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-10 text-center text-sm text-[#8B97A8]">
                  No private drafts stored yet.
                </div>
              ) : (
                drafts.map((d) => (
                  <article
                    key={d.id}
                    className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className="text-base font-bold text-white">{d.symbol}</span>
                        <span
                          className={`text-xs font-semibold ${
                            d.side === 'BUY' ? 'text-[#10B981]' : 'text-[#EF4444]'
                          }`}
                        >
                          {d.side}
                          {d.orderType === 'LIMIT'
                            ? ' LIMIT'
                            : d.orderType === 'MARKET'
                            ? ' · Market'
                            : ''}
                        </span>
                        <span className="text-xs font-mono text-[#6E7B8F]">
                          {d.timeframe}
                        </span>
                        {d.setupType !== 'Off' && (
                          <span className="text-xs text-[#8B97A8]">· {d.setupType}</span>
                        )}
                        {d.isVip && (
                          <span className="text-xs font-semibold text-[#F59E0B]">
                            · VIP
                          </span>
                        )}
                        {d.telegramTarget === 'VIP_ONLY' && (
                          <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#231A09] border border-[#F59E0B]/40 text-[#F59E0B] rounded">
                            VIP TG Only
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => loadDraftIntoComposer(d)}
                          className="px-2.5 py-1.5 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#C5D0DF] rounded cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePublishDraftClick(d)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#10B981] hover:bg-[#059669] text-white rounded cursor-pointer"
                        >
                          <Send className="w-3 h-3" aria-hidden="true" />
                          Publish Live
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteDraft(d.id)}
                          aria-label={`Delete draft ${d.symbol}`}
                          className="p-1.5 text-[#6E7B8F] hover:text-[#EF4444] bg-[#131924] border border-[#1E2532] rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="text-xs font-mono tabular-nums text-[#8B97A8]">
                      Entry {d.entryPrice || 'TBD'} · SL {d.stopLoss || 'TBD'}
                      {d.tp1 ? ` · TP1 ${d.tp1}` : ''}
                      {d.tp2 ? ` · TP2 ${d.tp2}` : ''}
                      {!d.tp1 && !d.tp2 ? ' · TP TBD' : ''}
                    </div>

                    <p className="text-xs leading-relaxed text-[#C5D0DF]">{d.notes}</p>

                    {d.privateNote && (
                      <div className="p-3 bg-[#121722] border border-[#263042] rounded text-xs text-[#F59E0B]">
                        <span className="font-semibold">Private Owner Note: </span>
                        <span className="text-[#E6EDF5]">{d.privateNote}</span>
                      </div>
                    )}
                  </article>
                ))
              )}
            </div>
          </section>
        )}

        {/* TAB 3: VIP MEMBERS & INVITE CODES */}
        {activeTab === 'vip' && (
          <section className="space-y-6">
            <div>
              <h2 className="text-base font-semibold text-white">
                VIP Member Access Control &amp; Invite Codes
              </h2>
              <p className="text-xs text-[#8B97A8] mt-0.5">
                Approve timed or lifetime access and issue a personal Telegram invite that remains reusable during membership. Members must tap Join; reissuing attempts to lift a channel ban when their numeric Telegram ID is linked.
              </p>
            </div>

            {/* VIP Invite Codes Generator */}
            <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#F59E0B]" aria-hidden="true" />
                    Single-Use VIP Invite Codes ({vipInvites.length})
                  </h3>
                  <p className="text-xs text-[#8B97A8] mt-0.5">
                    Send an invite code to a trader so they can unlock VIP setups immediately after signing in.
                  </p>
                </div>

                <form
                  onSubmit={handleCreateInviteSubmit}
                  className="flex flex-wrap items-center gap-2.5"
                >
                  <input
                    type="text"
                    maxLength={32}
                    value={inviteCodeInput}
                    onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
                    placeholder="Custom code (or auto)"
                    className="w-44 bg-[#131924] border border-[#1E2532] rounded px-3 py-1.5 text-xs font-mono text-white placeholder-[#6E7B8F] outline-none uppercase"
                  />
                  <select
                    value={inviteDurationDays}
                    onChange={(e) => setInviteDurationDays(Number(e.target.value))}
                    className="bg-[#131924] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs text-white outline-none"
                  >
                    <option value={7}>7 Days</option>
                    <option value={30}>30 Days</option>
                    <option value={90}>90 Days</option>
                    <option value={0}>Lifetime</option>
                  </select>
                  <button
                    type="submit"
                    disabled={creatingInvite}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#F59E0B] hover:bg-[#D97706] disabled:opacity-50 text-[#090C11] rounded cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    {creatingInvite ? 'Generating...' : 'Generate Code'}
                  </button>
                </form>
              </div>

              {inviteErr && <p className="text-xs text-[#EF4444]">{inviteErr}</p>}

              {vipInvites.length > 0 && (
                <div className="divide-y divide-[#18202C] border border-[#1E2532] bg-[#090C11] rounded-md">
                  {vipInvites.map((inv) => (
                    <div
                      key={inv.code}
                      className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="font-mono font-bold text-white">
                          {inv.code}
                        </span>
                        <span className="font-mono text-[#8B97A8]">
                          {inv.durationDays === 0 ? 'Lifetime' : `${inv.durationDays}d access`}
                        </span>
                        {inv.used ? (
                          <span className="text-[#8B97A8]">
                            · Redeemed by{' '}
                            <strong className="text-[#10B981]">
                              @{inv.usedByHandle || 'trader'}
                            </strong>
                          </span>
                        ) : (
                          <span className="font-semibold text-[#10B981]">· Available</span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {!inv.used && (
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(inv.code).catch(() => {});
                              setCopiedInviteCode(inv.code);
                              setTimeout(
                                () =>
                                  setCopiedInviteCode((c) =>
                                    c === inv.code ? null : c
                                  ),
                                1800
                              );
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-white rounded cursor-pointer"
                          >
                            {copiedInviteCode === inv.code ? (
                              <Check className="w-3 h-3 text-[#10B981]" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            {copiedInviteCode === inv.code ? 'Copied' : 'Copy Code'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteVipInvite(inv.code)}
                          aria-label={`Delete invite ${inv.code}`}
                          className="p-1 text-[#6E7B8F] hover:text-[#EF4444] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg overflow-hidden">
              {vipMembers.length === 0 ? (
                <div className="p-10 text-center text-xs text-[#8B97A8]">
                  No VIP membership requests yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#18202C] text-[11px] text-[#6E7B8F] font-medium">
                        <th className="py-2.5 px-5">Trader</th>
                        <th className="py-2.5 px-4">Email</th>
                        <th className="py-2.5 px-4">Status &amp; Access</th>
                        <th className="py-2.5 px-4">Telegram VIP</th>
                        <th className="py-2.5 px-4">Requested</th>
                        <th className="py-2.5 px-5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#151B25] text-xs">
                      {vipMembers.map((m) => {
                        const isExpired = Boolean(
                          m.status === 'EXPIRED' ||
                            (m.status === 'APPROVED' &&
                              m.expiresAtMs &&
                              m.expiresAtMs > 0 &&
                              nowMs >= m.expiresAtMs)
                        );
                        const isActiveVip = m.status === 'APPROVED' && !isExpired;
                        const pendingVipRevocationIsStale =
                          m.telegramRemovalStatus === 'PENDING' &&
                          nowMs - m.updatedAt > 60_000;
                        const needsVipRevocationRetry =
                          m.status === 'REVOKED' &&
                          (m.telegramRemovalStatus === 'FAILED' ||
                            pendingVipRevocationIsStale ||
                            !m.telegramRemovalStatus ||
                            (m.telegramRemovalStatus === 'REMOVED' &&
                              (m.telegramInviteRevoked === false ||
                                m.telegramJoinRequestCleared === false)));
                        const selectedDays = vipApprovalDuration[m.uid] ?? 30;
                        const isEditingTg = editingVipTgUid === m.uid;
                        const tgUserVal =
                          vipTgUserInputs[m.uid] ?? m.telegramUsername ?? '';
                        return (
                          <tr key={m.uid} className="hover:bg-[#121722]">
                            <td className="py-3 px-5 align-top">
                              <div className="font-semibold text-white">
                                {m.displayName}
                              </div>
                              <div className="text-[11px] font-mono text-[#3B82F6]">
                                @{m.traderHandle}
                              </div>
                            </td>
                            <td className="py-3 px-4 font-mono text-[#C5D0DF] align-top">
                              {m.email}
                            </td>
                            <td className="py-3 px-4 align-top">
                              <div
                                className={`font-semibold ${
                                  isActiveVip
                                    ? 'text-[#10B981]'
                                    : m.status === 'PENDING'
                                    ? 'text-[#F59E0B]'
                                    : 'text-[#EF4444]'
                                }`}
                              >
                                {isExpired ? 'EXPIRED' : m.status}
                              </div>
                              <div className="text-[11px] font-mono text-[#8B97A8]">
                                {isActiveVip
                                  ? m.expiresAtMs && m.expiresAtMs > 0
                                    ? `Expires ${new Date(
                                        m.expiresAtMs
                                      ).toLocaleDateString()}`
                                    : 'Lifetime access'
                                  : isExpired
                                  ? m.expiresAtMs && m.expiresAtMs > 0
                                    ? `Expired ${new Date(
                                        m.expiresAtMs
                                      ).toLocaleDateString()}`
                                    : 'Subscription ended'
                                  : m.status === 'REVOKED'
                                  ? 'Access revoked'
                                  : 'Awaiting approval'}
                                {m.inviteCodeId ? ` · ${m.inviteCodeId}` : ''}
                              </div>
                              {m.renewalRequestedAt && (
                                <div className="mt-1 text-[10px] font-semibold text-[#F59E0B]">
                                  Renewal requested{' '}
                                  {new Date(m.renewalRequestedAt).toLocaleString()}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 align-top">
                              <div className="space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  {m.telegramUserId ? (
                                    <span className="text-[11px] font-semibold text-[#10B981]">
                                      TG Linked
                                      {m.telegramUsername
                                        ? ` · ${m.telegramUsername}`
                                        : ''}{' '}
                                      (ID {m.telegramUserId})
                                    </span>
                                  ) : m.telegramInviteLink ? (
                                    <span className="text-[11px] font-semibold text-[#F59E0B]">
                                      Awaiting Channel Join
                                      {m.telegramUsername
                                        ? ` · ${m.telegramUsername}`
                                        : ''}
                                    </span>
                                  ) : m.telegramUsername ? (
                                    <span className="text-[11px] font-mono text-[#C5D0DF]">
                                      {m.telegramUsername} (No TG ID yet)
                                    </span>
                                  ) : (
                                    <span className="text-[11px] text-[#6E7B8F]">
                                      Not linked
                                    </span>
                                  )}
                                  {m.status === 'APPROVED' &&
                                    m.telegramInviteLink && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          navigator.clipboard
                                            ?.writeText(m.telegramInviteLink!)
                                            .catch(() => {});
                                          setCopiedInviteCode(m.uid);
                                          setTimeout(
                                            () =>
                                              setCopiedInviteCode((c) =>
                                                c === m.uid ? null : c
                                              ),
                                            1800
                                          );
                                        }}
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#C5D0DF] rounded cursor-pointer"
                                      >
                                        {copiedInviteCode === m.uid ? (
                                          <Check className="w-2.5 h-2.5 text-[#10B981]" />
                                        ) : (
                                          <Copy className="w-2.5 h-2.5" />
                                        )}
                                        {copiedInviteCode === m.uid
                                          ? 'Copied'
                                          : 'Invite Link'}
                                      </button>
                                    )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingVipTgUid(isEditingTg ? null : m.uid)
                                    }
                                    className="text-[10px] font-medium text-[#8B97A8] hover:text-white underline cursor-pointer"
                                  >
                                    {isEditingTg ? 'Close' : 'Edit TG'}
                                  </button>
                                </div>
                                {Boolean(m.telegramWelcomeSentAt) && (
                                  <div className="text-[10px] text-[#6E7B8F]">
                                    Private welcome DM sent
                                  </div>
                                )}
                                {m.status === 'REVOKED' && (
                                  <div
                                    className={`text-[10px] ${
                                      m.telegramRemovalStatus === 'REMOVED' &&
                                      m.telegramInviteRevoked !== false &&
                                      m.telegramJoinRequestCleared !== false
                                        ? 'text-[#10B981]'
                                        : 'text-[#F59E0B]'
                                    }`}
                                  >
                                    Telegram removal:{' '}
                                    {m.telegramRemovalStatus === 'REMOVED'
                                      ? m.telegramInviteRevoked === false ||
                                        m.telegramJoinRequestCleared === false
                                        ? 'member removed; cleanup needs attention'
                                        : 'confirmed'
                                      : m.telegramRemovalStatus === 'PENDING'
                                        ? 'pending'
                                        : 'needs attention'}
                                    {m.telegramRemovalError
                                      ? ` · ${m.telegramRemovalError}`
                                      : ''}
                                  </div>
                                )}
                                {isEditingTg && (
                                  <div className="pt-1.5 flex flex-wrap items-center gap-1.5">
                                    <input
                                      type="text"
                                      maxLength={60}
                                      value={tgUserVal}
                                      onChange={(e) =>
                                        setVipTgUserInputs((prev) => ({
                                          ...prev,
                                          [m.uid]: e.target.value,
                                        }))
                                      }
                                      placeholder="@telegram_user"
                                      className="w-28 bg-[#090C11] border border-[#243044] rounded px-2 py-1 text-[11px] font-mono text-white placeholder-[#6E7B8F] outline-none"
                                    />
                                    {onUpdateVipTelegramInfo && (
                                      <button
                                        type="button"
                                        disabled={savingVipTgUid === m.uid}
                                        onClick={async () => {
                                          setSavingVipTgUid(m.uid);
                                          try {
                                            await onUpdateVipTelegramInfo(
                                              m.uid,
                                              tgUserVal
                                            );
                                            setEditingVipTgUid(null);
                                          } finally {
                                            setSavingVipTgUid(null);
                                          }
                                        }}
                                        className="px-2 py-1 text-[10px] font-semibold bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white rounded cursor-pointer"
                                      >
                                        {savingVipTgUid === m.uid ? '...' : 'Save'}
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-[#8B97A8] align-top">
                              {new Date(m.createdAt).toLocaleDateString()}
                            </td>
                            <td className="py-3 px-5 text-right align-top">
                              <div className="inline-flex flex-wrap items-center justify-end gap-2">
                                {!isActiveVip && (
                                  <>
                                    <select
                                      value={selectedDays}
                                      onChange={(e) =>
                                        setVipApprovalDuration((prev) => ({
                                          ...prev,
                                          [m.uid]: Number(e.target.value),
                                        }))
                                      }
                                      className="bg-[#131924] border border-[#243044] rounded px-2 py-1 text-[11px] text-white outline-none"
                                    >
                                      <option value={7}>7 Days</option>
                                      <option value={30}>30 Days</option>
                                      <option value={90}>90 Days</option>
                                      <option value={0}>Lifetime</option>
                                    </select>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onUpdateVipStatus(
                                          m.uid,
                                          'APPROVED',
                                          selectedDays,
                                          tgUserVal || undefined
                                        )
                                      }
                                      className="px-2.5 py-1 text-[11px] font-semibold bg-[#10B981] hover:bg-[#059669] text-white rounded cursor-pointer"
                                    >
                                      {isExpired ? 'Renew VIP' : 'Approve VIP'}
                                    </button>
                                  </>
                                )}
                                {isActiveVip && (
                                  <>
                                    {onRefreshVipInviteLink && (
                                      <button
                                        type="button"
                                        disabled={refreshingVipLinkUid === m.uid}
                                        onClick={async () => {
                                          setRefreshingVipLinkUid(m.uid);
                                          try {
                                            await onRefreshVipInviteLink(m.uid);
                                          } finally {
                                            setRefreshingVipLinkUid(null);
                                          }
                                        }}
                                        className="px-2.5 py-1 text-[11px] font-medium bg-[#131924] hover:bg-[#1B2434] disabled:opacity-50 border border-[#243044] text-[#C5D0DF] rounded cursor-pointer"
                                      >
                                        {refreshingVipLinkUid === m.uid
                                          ? 'Refreshing...'
                                          : 'Reissue TG Access'}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={processingVipRevocationUid === m.uid}
                                      onClick={async () => {
                                        setProcessingVipRevocationUid(m.uid);
                                        try {
                                          await onUpdateVipStatus(
                                            m.uid,
                                            'REVOKED',
                                            undefined,
                                            tgUserVal || undefined
                                          );
                                        } finally {
                                          setProcessingVipRevocationUid(null);
                                        }
                                      }}
                                      className="px-2.5 py-1 text-[11px] font-medium bg-[#131924] disabled:opacity-50 border border-[#243044] text-[#EF4444] rounded cursor-pointer"
                                    >
                                      {processingVipRevocationUid === m.uid
                                        ? 'Revoking...'
                                        : 'Revoke'}
                                    </button>
                                  </>
                                )}
                                {needsVipRevocationRetry && (
                                  <button
                                    type="button"
                                    disabled={processingVipRevocationUid === m.uid}
                                    onClick={async () => {
                                      setProcessingVipRevocationUid(m.uid);
                                      try {
                                        await onUpdateVipStatus(
                                          m.uid,
                                          'REVOKED',
                                          undefined,
                                          tgUserVal || undefined
                                        );
                                      } finally {
                                        setProcessingVipRevocationUid(null);
                                      }
                                    }}
                                    className="px-2.5 py-1 text-[11px] font-medium bg-[#713F12] hover:bg-[#854D0E] disabled:opacity-50 border border-[#A16207] text-[#FDE68A] rounded cursor-pointer"
                                  >
                                    {processingVipRevocationUid === m.uid
                                      ? 'Retrying...'
                                      : 'Retry Telegram Removal'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onDeleteVipMember(m.uid)}
                                  className="px-2 py-1 text-[11px] text-[#8B97A8] hover:text-white cursor-pointer"
                                >
                                  Remove
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {/* TAB 4: ECONOMIC CALENDAR MANAGER */}
        {activeTab === 'calendar' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-12 border border-[#1E2532] bg-[#0D1118] rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-white">
                    Scheduled Telegram Macro Alerts
                  </h2>
                  <p className="text-[11px] text-[#8B97A8] mt-1">
                    Server-side delivery runs independently of this page. Event schedules use Ghana time (GMT).
                  </p>
                  <p className="text-[11px] text-[#8B97A8] mt-1">
                    {macroAlertAdminStatus?.lastSchedulerRunAt
                      ? `Last scheduler check: ${formatGhanaMacroTime(
                          new Date(
                            macroAlertAdminStatus.lastSchedulerRunAt
                          ).toISOString()
                        )}`
                      : 'No server scheduler check has been recorded yet.'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void onRefreshMacroAlertAdmin()}
                    disabled={macroAlertAdminLoading}
                    className="px-3 py-1.5 text-xs font-medium text-[#C5D0DF] hover:text-white bg-[#131924] border border-[#1E2532] rounded cursor-pointer disabled:opacity-50"
                  >
                    {macroAlertAdminLoading ? 'Refreshing...' : 'Refresh Status'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveMacroAlertSettings()}
                    disabled={
                      !macroSettingsDirty ||
                      macroSettingsSaving ||
                      macroAlertAdminLoading
                    }
                    className="px-3 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded cursor-pointer disabled:opacity-50"
                  >
                    {macroSettingsSaving ? 'Saving...' : 'Save Settings'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 pt-4 border-t border-[#18202C]">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <label className="flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
                      <input
                        type="checkbox"
                        checked={macroSettingsDraft.enabled}
                        disabled={macroSettingsSaving || macroAlertAdminLoading}
                        onChange={(event) => {
                          setMacroSettingsDraft((current) => ({
                            ...current,
                            enabled: event.target.checked,
                          }));
                          setMacroSettingsDirty(true);
                        }}
                        className="accent-[#3B82F6]"
                      />
                      Automatic Macro Alerts
                    </label>
                    <span
                      className={
                        macroSettingsDraft.enabled
                          ? 'text-[11px] font-semibold text-[#10B981]'
                          : 'text-[11px] font-semibold text-[#8B97A8]'
                      }
                    >
                      {macroSettingsDraft.enabled ? 'ON' : 'OFF'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#8B97A8]">
                    OFF stops all scheduler sends. Manual Send Now remains available.
                  </p>
                  <div className="space-y-2">
                    {(
                      [
                        ['PUBLIC', 'Public Telegram channel'],
                        ['VIP_1', 'VIP Telegram channel 1'],
                      ] as const
                    ).map(([destination, label]) => {
                      const configured =
                        macroAlertAdminStatus?.destinationsConfigured[
                          destination
                        ] ?? false;
                      return (
                        <label
                          key={destination}
                          className="flex items-center justify-between gap-3 text-xs text-[#C5D0DF] cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={
                                macroSettingsDraft.destinations[destination]
                              }
                              disabled={
                                macroSettingsSaving || macroAlertAdminLoading
                              }
                              onChange={(event) => {
                                setMacroSettingsDraft((current) => ({
                                  ...current,
                                  destinations: {
                                    ...current.destinations,
                                    [destination]: event.target.checked,
                                  },
                                }));
                                setMacroSettingsDirty(true);
                              }}
                              className="accent-[#3B82F6]"
                            />
                            {label}
                          </span>
                          <span
                            className={
                              configured
                                ? 'text-[#10B981]'
                                : 'text-[#F59E0B]'
                            }
                          >
                            {configured
                              ? 'Configured'
                              : 'Missing or invalid configuration'}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-white mb-2">
                    Upcoming alert-enabled events
                  </h3>
                  <div className="space-y-2">
                    {economicEvents
                      .filter(
                        (event) =>
                          (event.source === 'AUTO' || event.notifyTelegram) &&
                          Date.parse(event.scheduledAt) > nowMs
                      )
                      .sort(
                        (a, b) =>
                          Date.parse(a.scheduledAt) -
                          Date.parse(b.scheduledAt)
                      )
                      .slice(0, 5)
                      .map((event) => (
                        <div
                          key={event.id}
                          className="flex items-start justify-between gap-2 text-[11px]"
                        >
                          <span className="text-[#C5D0DF]">
                            {event.title}
                          </span>
                          <span className="shrink-0 font-mono text-[#8B97A8]">
                            {formatGhanaMacroTime(event.scheduledAt)}
                          </span>
                        </div>
                      ))}
                    {!economicEvents.some(
                      (event) =>
                        (event.source === 'AUTO' || event.notifyTelegram) &&
                        Date.parse(event.scheduledAt) > nowMs
                    ) && (
                      <p className="text-[11px] text-[#6E7B8F]">
                        No upcoming alert-enabled events.
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-white mb-2">
                    Recent destination deliveries
                  </h3>
                  <div className="space-y-2 max-h-36 overflow-y-auto">
                    {(macroAlertAdminStatus?.deliveries ?? [])
                      .slice()
                      .sort(
                        (a, b) =>
                          (b.lastAttemptAt ?? 0) - (a.lastAttemptAt ?? 0)
                      )
                      .slice(0, 8)
                      .map((delivery) => {
                        const destinationLabel =
                          delivery.destination === 'PUBLIC'
                            ? 'Public'
                            : delivery.destination === 'VIP_1'
                            ? 'VIP 1'
                            : 'VIP';
                        const retryKey = `${delivery.eventId}:${delivery.destination}`;
                        return (
                          <div
                            key={retryKey}
                            className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="min-w-0 text-[#C5D0DF]">
                              {delivery.eventTitle} · {destinationLabel}
                            </span>
                            <span
                              className={
                                delivery.deliveryMode === 'MANUAL'
                                  ? 'text-[#60A5FA]'
                                  : 'text-[#A78BFA]'
                              }
                            >
                              {delivery.deliveryMode === 'MANUAL'
                                ? 'MANUAL'
                                : 'AUTOMATIC'}
                            </span>
                            <span
                              className={
                                delivery.status === 'SENT'
                                  ? 'text-[#10B981]'
                                  : delivery.status === 'FAILED' ||
                                    delivery.status === 'BLOCKED'
                                  ? 'text-[#EF4444]'
                                  : 'text-[#F59E0B]'
                              }
                            >
                              {delivery.status}
                            </span>
                            {delivery.retryable &&
                              macroAlertAdminStatus?.destinationsConfigured[
                                delivery.destination
                              ] && (
                              <button
                                type="button"
                                disabled={
                                  macroRetryingDelivery === retryKey ||
                                  macroAlertAdminLoading
                                }
                                onClick={() =>
                                  void handleRetryMacroDelivery(
                                    delivery.eventId,
                                    delivery.destination
                                  )
                                }
                                className="text-[#60A5FA] hover:text-white disabled:opacity-50"
                              >
                                {macroRetryingDelivery === retryKey
                                  ? 'Retrying...'
                                  : 'Retry'}
                              </button>
                            )}
                            {delivery.error && (
                              <span
                                className="basis-full truncate text-[#8B97A8]"
                                title={delivery.error}
                              >
                                {delivery.error}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    {!macroAlertAdminStatus?.deliveries.length && (
                      <p className="text-[11px] text-[#6E7B8F]">
                        No Telegram deliveries recorded yet.
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {macroAlertAdminStatus?.lastSchedulerError && (
                <p className="text-xs text-[#EF4444]">
                  Scheduler error: {macroAlertAdminStatus.lastSchedulerError}
                </p>
              )}
              {macroSettingsError && (
                <p role="alert" className="text-xs text-[#EF4444]">
                  {macroSettingsError}
                </p>
              )}
            </div>

            <form
              onSubmit={handleEventSubmit}
              className="lg:col-span-5 border border-[#1E2532] bg-[#0D1118] rounded-lg p-5 space-y-4"
            >
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#3B82F6]" aria-hidden="true" />
                Add Macro Calendar Event
              </h2>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[#8B97A8] mb-1">
                    Currency
                  </label>
                  <select
                    value={evtCurrency}
                    onChange={(e) => setEvtCurrency(e.target.value as EventCurrency)}
                    className="w-full bg-[#131924] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs text-white outline-none"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[#8B97A8] mb-1">
                    Impact
                  </label>
                  <select
                    value={evtImpact}
                    onChange={(e) =>
                      setEvtImpact(e.target.value as 'HIGH' | 'MEDIUM')
                    }
                    className="w-full bg-[#131924] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs text-white outline-none"
                  >
                    <option value="HIGH">High Impact</option>
                    <option value="MEDIUM">Medium Impact</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-[#8B97A8] mb-1">
                  Event Title
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={evtTitle}
                  onChange={(e) => setEvtTitle(e.target.value)}
                  placeholder="e.g. US Core CPI m/m"
                  className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-xs text-white outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] text-[#8B97A8] mb-1">
                  Scheduled Date &amp; Time (Ghana, GMT)
                </label>
                <input
                  type="datetime-local"
                  value={evtTime}
                  onChange={(e) => setEvtTime(e.target.value)}
                  className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-xs font-mono text-white outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  maxLength={32}
                  value={evtForecast}
                  onChange={(e) => setEvtForecast(e.target.value)}
                  placeholder="Forecast (e.g. 0.3%)"
                  className="w-full bg-[#131924] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                />
                <input
                  type="text"
                  maxLength={32}
                  value={evtPrevious}
                  onChange={(e) => setEvtPrevious(e.target.value)}
                  placeholder="Previous (e.g. 0.2%)"
                  className="w-full bg-[#131924] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                />
              </div>

              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={evtPause}
                    onChange={(e) => setEvtPause(e.target.checked)}
                    className="accent-[#F59E0B]"
                  />
                  <span>Flag as execution hold window (pause signals around release)</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-[#C5D0DF] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={evtNotifyTelegram}
                    onChange={(e) => setEvtNotifyTelegram(e.target.checked)}
                    className="accent-[#3B82F6]"
                  />
                  <span>Send Telegram alert at release time</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-[#C5D0DF] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={evtIncludeWebsiteLink}
                    onChange={(e) => setEvtIncludeWebsiteLink(e.target.checked)}
                    className="accent-[#3B82F6]"
                  />
                  <span>Add website button to the alert</span>
                </label>
              </div>

              {evtError && <p className="text-xs text-[#EF4444]">{evtError}</p>}

              <button
                type="submit"
                disabled={evtSaving}
                className="w-full py-2.5 px-4 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white rounded-md cursor-pointer"
              >
                {evtSaving ? 'Saving Event...' : 'Publish Calendar Event'}
              </button>
            </form>

            <div className="lg:col-span-7 space-y-4">
              <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Auto-Synced Weekly Macro Feed
                    </h3>
                    <div className="text-[11px] font-mono tabular-nums text-[#8B97A8] mt-0.5">
                      {calendarSyncMeta?.provider || 'Live Macro Feed'}
                      {calendarSyncMeta && calendarSyncMeta.syncedAt > 0
                        ? ` · Synced ${new Date(calendarSyncMeta.syncedAt)
                            .toISOString()
                            .slice(11, 16)} UTC`
                        : ''}
                    </div>
                  </div>
                  {onRefreshCalendar && (
                    <button
                      type="button"
                      onClick={onRefreshCalendar}
                      disabled={Boolean(calendarSyncMeta?.loading)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#C5D0DF] hover:text-white bg-[#131924] border border-[#1E2532] rounded cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${
                          calendarSyncMeta?.loading ? 'animate-spin' : ''
                        }`}
                        aria-hidden="true"
                      />
                      Refresh Feed
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#18202C]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['ALL', 'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF'] as EventCurrency[]).map(
                      (ccy) => (
                        <button
                          key={ccy}
                          type="button"
                          onClick={() => setCalendarFilterCcy(ccy)}
                          className={`px-2 py-1 text-[11px] font-mono rounded border cursor-pointer ${
                            calendarFilterCcy === ccy
                              ? 'bg-[#1D283A] border-[#3B82F6] text-white'
                              : 'bg-[#131924] border-[#1E2532] text-[#8B97A8] hover:text-white'
                          }`}
                        >
                          {ccy}
                        </button>
                      )
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-[11px]">
                    <label className="flex items-center gap-1.5 text-[#C5D0DF] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={calendarHighOnly}
                        onChange={(e) => setCalendarHighOnly(e.target.checked)}
                        className="accent-[#EF4444]"
                      />
                      <span>High Impact Only</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-[#C5D0DF] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={flagNotifyTelegram}
                        onChange={(e) => setFlagNotifyTelegram(e.target.checked)}
                        className="accent-[#3B82F6]"
                      />
                      <span>Alert flagged events at release time</span>
                    </label>
                  </div>
                </div>
              </div>

              {(() => {
                const manualIdSet = new Set(manualEventIds);
                const visibleAdminEvents = economicEvents.filter((ev) => {
                  if (
                    calendarFilterCcy !== 'ALL' &&
                    ev.currency !== calendarFilterCcy &&
                    ev.currency !== 'ALL'
                  ) {
                    return false;
                  }
                  if (calendarHighOnly && ev.impact !== 'HIGH') return false;
                  return true;
                });

                if (visibleAdminEvents.length === 0) {
                  return (
                    <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-10 text-center text-sm text-[#8B97A8]">
                      No macro calendar events match this filter yet.
                    </div>
                  );
                }

                return (
                  <div className="space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
                    {visibleAdminEvents.map((ev) => {
                      const isManualCustom =
                        manualIdSet.has(ev.id) && !ev.id.startsWith('auto_');
                      const isBusy = togglingEventId === ev.id;
                      const manualDestinations: MacroAlertDestination[] = (
                        ['PUBLIC', 'VIP_1'] as const
                      ).filter(
                        (destination) =>
                          macroAlertAdminStatus?.settings.destinations[
                            destination
                          ] === true
                      );
                      const destinationSelectionDirty =
                        macroAlertAdminStatus !== null &&
                        (['PUBLIC', 'VIP_1'] as const).some(
                          (destination) =>
                            macroSettingsDraft.destinations[destination] !==
                            macroAlertAdminStatus.settings.destinations[
                              destination
                            ]
                        );
                      const eventDeliveries =
                        macroAlertAdminStatus?.deliveries.filter(
                          (delivery) => delivery.eventId === ev.id
                        ) ?? [];
                      const alreadySentToAllSelected =
                        manualDestinations.length > 0 &&
                        manualDestinations.every((destination) =>
                          eventDeliveries.some(
                            (delivery) =>
                              delivery.destination === destination &&
                              delivery.status === 'SENT'
                          )
                        );
                      const manualSendEligible =
                        macroAlertAdminStatus !== null &&
                        manualDestinations.length > 0 &&
                        !ev.actual &&
                        Date.parse(ev.scheduledAt) >= nowMs - 15 * 60_000;
                      const hasConfiguredManualDestination =
                        manualDestinations.some(
                          (destination) =>
                            macroAlertAdminStatus?.destinationsConfigured[
                              destination
                            ] === true
                        );
                      const actualClass =
                        ev.actualTone === 'BEAT'
                          ? 'text-[#10B981]'
                          : ev.actualTone === 'MISS'
                          ? 'text-[#EF4444]'
                          : 'text-white';

                      return (
                        <div
                          key={ev.id}
                          className={`border rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0D1118] ${
                            ev.pauseTrading
                              ? 'border-[#F59E0B]/50'
                              : 'border-[#1E2532]'
                          }`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-mono font-semibold text-[#3B82F6]">
                                {ev.currency}
                              </span>
                              <span
                                className={
                                  ev.impact === 'HIGH'
                                    ? 'text-[#EF4444] font-semibold'
                                    : 'text-[#F59E0B]'
                                }
                              >
                                {ev.impact}
                              </span>
                              <span className="text-[#8B97A8] font-mono tabular-nums">
                                {formatGhanaMacroTime(ev.scheduledAt)}
                              </span>
                              <span className="text-[11px] text-[#6E7B8F]">
                                · {isManualCustom ? 'Manual Event' : 'Auto Feed'}
                              </span>
                              {ev.pauseTrading && (
                                <span className="text-[#F59E0B] font-medium">
                                  · Execution Hold
                                </span>
                              )}
                            </div>
                            <div className="text-sm font-semibold text-white">
                              {ev.title}
                            </div>
                            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-[#8B97A8]">
                              <span>
                                Actual:{' '}
                                <strong className={ev.actual ? actualClass : 'text-[#6E7B8F]'}>
                                  {ev.actual || 'Pending'}
                                </strong>
                              </span>
                              <span>Forecast: {ev.forecast || '—'}</span>
                              <span>Prior: {ev.previous || '—'}</span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {manualSendEligible && (
                              <button
                                type="button"
                                disabled={
                                  !hasConfiguredManualDestination ||
                                  destinationSelectionDirty ||
                                  macroAlertAdminLoading ||
                                  macroManualSendingEventId !== null ||
                                  alreadySentToAllSelected
                                }
                                onClick={() =>
                                  void handleManualMacroSend(ev.id)
                                }
                                title={
                                  destinationSelectionDirty
                                    ? 'Save destination selections before sending.'
                                    : undefined
                                }
                                className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] border border-[#3B82F6] rounded cursor-pointer disabled:opacity-50"
                              >
                                {macroManualSendingEventId === ev.id
                                  ? 'Sending...'
                                  : alreadySentToAllSelected
                                  ? 'Already delivered'
                                  : hasConfiguredManualDestination
                                  ? 'Manual Send Now'
                                  : 'No channel configured'}
                              </button>
                            )}
                            {onToggleEventPause && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={async () => {
                                  setTogglingEventId(ev.id);
                                  try {
                                    await onToggleEventPause(
                                      ev,
                                      flagNotifyTelegram
                                    );
                                  } finally {
                                    setTogglingEventId(null);
                                  }
                                }}
                                className={`px-2.5 py-1.5 text-[11px] font-semibold rounded border cursor-pointer disabled:opacity-50 ${
                                  ev.pauseTrading
                                    ? 'bg-[#261D0D] border-[#F59E0B]/60 text-[#F59E0B] hover:text-white'
                                    : 'bg-[#131924] border-[#1E2532] text-[#C5D0DF] hover:text-white'
                                }`}
                              >
                                {isBusy
                                  ? 'Saving...'
                                  : ev.pauseTrading
                                  ? 'Clear Hold'
                                  : 'Flag Hold'}
                              </button>
                            )}
                            {isManualCustom && (
                              <button
                                type="button"
                                onClick={() => onDeleteEconomicEvent(ev.id)}
                                aria-label={`Delete ${ev.title}`}
                                className="p-1.5 text-[#6E7B8F] hover:text-[#EF4444] bg-[#131924] border border-[#1E2532] rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </section>
        )}

        {/* TAB 5: MARKET OUTLOOK POSTS */}
        {activeTab === 'posts' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handlePostSubmit}
              className="lg:col-span-5 border border-[#1E2532] bg-[#0D1118] rounded-lg p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white">
                  {editingPostId ? 'Edit Market Outlook' : 'Publish Market Outlook'}
                </h2>
                {editingPostId && (
                  <button
                    type="button"
                    onClick={resetPostComposer}
                    className="text-xs text-[#8B97A8] hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] text-[#8B97A8] mb-1">Channel</label>
                  <select
                    value={postPlatform}
                    onChange={(e) => setPostPlatform(e.target.value as SocialPlatform)}
                    className="w-full bg-[#131924] border border-[#1E2532] rounded px-2 py-1.5 text-xs text-white outline-none"
                  >
                    {PLATFORMS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-[#8B97A8] mb-1">Pair</label>
                  <input
                    type="text"
                    maxLength={20}
                    value={postSymbol}
                    onChange={(e) => setPostSymbol(e.target.value)}
                    className="w-full bg-[#131924] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs text-white outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-[#8B97A8] mb-1">
                    Timeframe
                  </label>
                  <select
                    value={postTimeframe}
                    onChange={(e) =>
                      setPostTimeframe(e.target.value as OutlookTimeframe)
                    }
                    className="w-full bg-[#131924] border border-[#1E2532] rounded px-2 py-1.5 text-xs text-white outline-none font-mono"
                  >
                    {OUTLOOK_TIMEFRAMES.map((tf) => (
                      <option key={tf} value={tf}>
                        {tf}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-[#8B97A8]">
                    Schedule Send (Optional)
                  </label>
                  {postScheduledAt && (
                    <button
                      type="button"
                      onClick={() => setPostScheduledAt('')}
                      className="text-[10px] text-[#8B97A8] hover:text-[#EF4444] cursor-pointer"
                    >
                      Clear schedule
                    </button>
                  )}
                </div>
                <input
                  type="datetime-local"
                  value={postScheduledAt}
                  onChange={(e) => setPostScheduledAt(e.target.value)}
                  className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-1.5 text-xs text-white outline-none"
                />
                <p className="text-[10px] text-[#8B97A8] mt-1">
                  Leave blank to publish and alert immediately, or pick a future time to schedule.
                </p>
              </div>

              <div>
                <label className="block text-[11px] text-[#8B97A8] mb-1">
                  Market Outlook Description
                </label>
                <textarea
                  rows={4}
                  maxLength={1000}
                  value={postBody}
                  onChange={(e) => setPostBody(e.target.value)}
                  placeholder="Share market outlook context, key levels, and session perspective..."
                  className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-2 text-xs text-white placeholder-[#6E7B8F] outline-none resize-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-[#8B97A8]">
                    Chart / Image (Optional)
                  </label>
                  <label
                    className={`inline-flex items-center gap-1 text-[11px] text-[#3B82F6] hover:text-white cursor-pointer ${
                      postUploadingImg ? 'opacity-50 pointer-events-none' : ''
                    }`}
                  >
                    <ImagePlus className="w-3 h-3" aria-hidden="true" />
                    {postUploadingImg ? 'Uploading...' : 'Upload Image'}
                    <input
                      type="file"
                      accept="image/*"
                      disabled={postUploadingImg}
                      onChange={handlePostImageUpload}
                      className="hidden"
                    />
                  </label>
                </div>
                <input
                  type="url"
                  maxLength={500}
                  value={postImageUrl}
                  onChange={(e) => setPostImageUrl(e.target.value)}
                  placeholder="https://... (uploaded via Cloudinary or paste HTTPS URL)"
                  className="w-full bg-[#131924] border border-[#1E2532] rounded px-3 py-1.5 text-xs text-white placeholder-[#6E7B8F] outline-none"
                />
                {isSafeHttpsImageUrl(postImageUrl) && (
                  <div className="mt-2 relative inline-block">
                    <img
                      src={postImageUrl}
                      alt="Market outlook attachment preview"
                      className="max-h-28 rounded border border-[#1E2532] object-cover"
                    />
                  </div>
                )}
              </div>

              {!editingPostId && (
                <div className="space-y-2">
                  <label className="inline-flex items-center gap-2 text-xs text-[#C5D0DF] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={postNotifyTelegram}
                      onChange={(e) => setPostNotifyTelegram(e.target.checked)}
                      className="accent-[#3B82F6]"
                    />
                    <span>Send automated Telegram alert on publish</span>
                  </label>
                  {postNotifyTelegram && alertConfigStatus?.vipTelegramConfigured && (
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-[#8B97A8]">
                        Telegram Channel:
                      </span>
                      <select
                        value={postTelegramTarget}
                        onChange={(e) =>
                          setPostTelegramTarget(
                            e.target.value as TelegramTargetChannel
                          )
                        }
                        className="bg-[#131924] border border-[#1E2532] rounded px-2.5 py-1 text-xs text-white outline-none"
                      >
                        <option value="FREE_ONLY">Free Channel Only</option>
                        <option value="VIP_ONLY">VIP Channel Only</option>
                        <option value="BOTH">Both Free &amp; VIP Channels</option>
                      </select>
                    </div>
                  )}
                </div>
              )}

              {postError && <p className="text-xs text-[#EF4444]">{postError}</p>}

              <button
                type="submit"
                disabled={postSaving || postUploadingImg}
                className="w-full py-2.5 px-4 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white rounded-md transition-colors cursor-pointer"
              >
                {postSaving
                  ? 'Saving...'
                  : editingPostId
                  ? 'Save Market Outlook'
                  : postScheduledAt && new Date(postScheduledAt).getTime() > Date.now()
                  ? '📅 Schedule Market Outlook'
                  : 'Publish Market Outlook'}
              </button>
            </form>

            <div className="lg:col-span-7 space-y-4">
              {livePosts.length === 0 ? (
                <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-10 text-center text-sm text-[#8B97A8]">
                  No market outlook published yet.
                </div>
              ) : (
                livePosts.map((post) => (
                  <article
                    key={post.id}
                    className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#8B97A8]">
                        <span className="font-semibold text-white">
                          {post.channelPlatform}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[#3B82F6]">{post.symbol}</span>
                        {post.timeframe && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-[#C5D0DF] bg-[#131924] border border-[#1E2532] px-1.5 py-0.5 rounded text-[11px]">
                              {post.timeframe}
                            </span>
                          </>
                        )}
                        {post.isScheduled && post.scheduledPublishAt && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-[#F59E0B]/15 border border-[#F59E0B]/40 text-[#F59E0B]">
                            📅 Scheduled: {new Date(post.scheduledPublishAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </span>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{post.likes} likes</span>
                      </div>

                      <div className="flex items-center gap-2">
                        {post.isScheduled && onPublishScheduledDeskPost && (
                          <button
                            type="button"
                            onClick={() => onPublishScheduledDeskPost(post)}
                            className="px-2.5 py-1 text-xs font-semibold bg-[#10B981]/20 hover:bg-[#10B981]/30 border border-[#10B981]/50 text-[#10B981] rounded cursor-pointer"
                          >
                            Publish Now
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => loadPostIntoComposer(post)}
                          className="px-2.5 py-1 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#C5D0DF] rounded cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteDeskPost(post.id)}
                          aria-label={`Delete post for ${post.symbol}`}
                          className="p-1.5 text-[#6E7B8F] hover:text-[#EF4444] bg-[#131924] border border-[#1E2532] rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs leading-relaxed text-[#A8B4C4] whitespace-pre-wrap">
                      {post.body}
                    </p>
                    {isSafeHttpsImageUrl(post.imageUrl) && (
                      <button
                        type="button"
                        onClick={() => setLightboxImageUrl(post.imageUrl ?? null)}
                        className="block rounded-md overflow-hidden border border-[#1E2532] hover:border-[#3B82F6] cursor-zoom-in"
                      >
                        <img
                          src={post.imageUrl}
                          alt={`${post.symbol} chart`}
                          className="max-h-48 object-cover"
                        />
                      </button>
                    )}
                  </article>
                ))
              )}
            </div>
          </section>
        )}

        {/* TAB 6: AUTOMATED TELEGRAM ALERTS & SOCIALS */}
        {activeTab === 'socials' && (
          <section className="space-y-10">
            {/* Server Alert Dispatch Readiness + Connection Test + History */}
            <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-5 space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Send className="w-4 h-4 text-[#3B82F6]" aria-hidden="true" />
                    Automated Telegram Alert Status
                  </h2>
                  <p className="text-xs text-[#8B97A8] mt-0.5">
                    Configure <span className="font-mono text-[#C5D0DF]">TELEGRAM_BOT_TOKEN</span>{' '}
                    and <span className="font-mono text-[#C5D0DF]">TELEGRAM_CHAT_ID</span> in AI
                    Studio Secrets. Add optional{' '}
                    <span className="font-mono text-[#F59E0B]">TELEGRAM_VIP_CHAT_ID</span> to
                    route full VIP entries to a private VIP channel and teasers + wins to your public channel.
                  </p>
                  <p className="text-[11px] text-[#8B97A8] mt-1">
                    Test VIP Channel sends a real test post and reports whether Telegram accepted it.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <button
                    type="button"
                    disabled={refreshingAlertStatus}
                    onClick={async () => {
                      setRefreshingAlertStatus(true);
                      try {
                        await onRefreshAlertStatus();
                      } finally {
                        setRefreshingAlertStatus(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] disabled:opacity-50 border border-[#243044] text-[#C5D0DF] rounded-md cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${refreshingAlertStatus ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    Refresh Stats
                  </button>

                  {alertConfigStatus?.vipTelegramConfigured && (
                    <button
                      type="button"
                      disabled={testingAlert || testingVipAlert}
                      onClick={async () => {
                        setTestingVipAlert(true);
                        try {
                          const res = await onSendTestAlert('VIP_ONLY');
                          if (res) setLastTestResult(res);
                        } finally {
                          setTestingVipAlert(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#F59E0B]/15 hover:bg-[#F59E0B]/25 border border-[#F59E0B]/40 disabled:opacity-50 text-[#F59E0B] rounded-md cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      {testingVipAlert ? 'Testing VIP...' : 'Verify VIP Posting'}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={testingAlert || testingVipAlert}
                    onClick={async () => {
                      setTestingAlert(true);
                      try {
                        const res = await onSendTestAlert('AUTO');
                        if (res) setLastTestResult(res);
                      } finally {
                        setTestingAlert(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white rounded-md cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    {testingAlert ? 'Testing...' : 'Send Test Alert'}
                  </button>
                </div>
              </div>

              {tradeTriggerScheduler && (
                <div className="border border-[#1E2532] bg-[#090D14] rounded-md p-3.5 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      Server-side trade monitoring
                    </span>
                    <span
                      className={
                        tradeTriggerScheduler.lastError ||
                        !tradeTriggerScheduler.lastRunAt ||
                        nowMs - tradeTriggerScheduler.lastRunAt > 180_000
                          ? 'font-mono text-[#F59E0B]'
                          : 'font-mono text-[#10B981]'
                      }
                    >
                      {tradeTriggerScheduler.lastRunAt
                        ? `Last check ${Math.max(0, Math.floor((nowMs - tradeTriggerScheduler.lastRunAt) / 1000))}s ago`
                        : 'Waiting for first scheduled check'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#9BA7B8]">
                    Scanned {tradeTriggerScheduler.scannedTrades} trades ·{' '}
                    {tradeTriggerScheduler.freshQuotes} fresh quotes ·{' '}
                    {tradeTriggerScheduler.staleQuotes} stale or missing quotes ·{' '}
                    {tradeTriggerScheduler.queuedTriggers} triggers queued last run
                  </div>
                  {tradeTriggerWatchdog && (
                    <div className="border-t border-[#18202C] pt-2 text-[11px] text-[#9BA7B8]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#C5D0DF]">
                          Telegram trade-alert watchdog
                        </span>
                        <span
                          className={
                            tradeTriggerWatchdog.currentIssues.length > 0 ||
                            !tradeTriggerWatchdog.lastCheckedAt ||
                            nowMs - tradeTriggerWatchdog.lastCheckedAt > 180_000 ||
                            tradeTriggerWatchdog.notificationStatus === 'FAILED' ||
                            tradeTriggerWatchdog.notificationStatus === 'UNKNOWN'
                              ? 'font-mono text-[#F59E0B]'
                              : 'font-mono text-[#10B981]'
                          }
                        >
                          {tradeTriggerWatchdog.lastCheckedAt
                            ? `Last probe ${Math.max(0, Math.floor((nowMs - tradeTriggerWatchdog.lastCheckedAt) / 1000))}s ago`
                            : 'Waiting for first watchdog check'}
                        </span>
                      </div>
                      <div className="mt-1">
                        {tradeTriggerWatchdog.currentIssues.length > 0
                          ? `Issues: ${tradeTriggerWatchdog.currentIssues.join(', ')}`
                          : 'No current scheduler issues'}
                        {' · '}
                        Telegram: {tradeTriggerWatchdog.notificationStatus ?? 'not sent'}
                      </div>
                      {tradeTriggerWatchdog.notificationError && (
                        <div className="mt-1 text-[#EF4444]">
                          Telegram notification: {tradeTriggerWatchdog.notificationError}
                        </div>
                      )}
                    </div>
                  )}
                  {tradeTriggerScheduler.lastError && (
                    <div className="text-[11px] text-[#EF4444]">
                      Scheduler error: {tradeTriggerScheduler.lastError}
                    </div>
                  )}
                  {tradeTriggerScheduler.deliveries.length > 0 && (
                    <div className="space-y-1.5 border-t border-[#18202C] pt-2">
                      <div className="font-semibold text-[#C5D0DF]">
                        Recent automatic trigger deliveries
                      </div>
                      {tradeTriggerScheduler.deliveries.slice(0, 5).map((delivery) => (
                        <div
                          key={delivery.eventId}
                          className="flex flex-wrap items-start justify-between gap-2 border-b border-[#151B25] py-1.5 last:border-0"
                        >
                          <div>
                            <span className="font-mono text-[#3B82F6]">
                              {delivery.symbol}
                            </span>
                            <span className="text-[#C5D0DF]">
                              {' '}· {delivery.trigger.replace(/_/g, ' ')}
                            </span>
                            <div className="text-[10px] text-[#8B97A8]">
                              Free: {delivery.telegramStatus ?? '—'} · VIP:{' '}
                              {delivery.vipTelegramStatus ?? '—'} · attempts {delivery.attempts}
                              {delivery.retryAt
                                ? ` · retry ${new Date(delivery.retryAt).toLocaleTimeString()}`
                                : ''}
                            </div>
                            {(delivery.telegramError || delivery.vipTelegramError) && (
                              <div className="text-[10px] text-[#EF4444]">
                                {[delivery.telegramError, delivery.vipTelegramError]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            )}
                          </div>
                          <span className="font-mono text-[10px] text-[#9BA7B8]">
                            {delivery.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Live Telegram Channel Subscriber Counts */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 border-t border-[#18202C] pt-4 text-xs">
                <div className="bg-[#090D14] border border-[#18202C] rounded-md p-3.5 flex items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-[11px] text-[#8B97A8]">
                      Free Public Channel
                      {alertConfigStatus?.freeChatTitle
                        ? ` · ${alertConfigStatus.freeChatTitle}`
                        : ''}
                    </div>
                    <div
                      className={
                        alertConfigStatus?.telegramConfigured
                          ? 'text-xs font-semibold text-[#10B981]'
                          : 'text-xs text-[#8B97A8]'
                      }
                    >
                      {alertConfigStatus?.telegramConfigured
                        ? 'Connected (TELEGRAM_CHAT_ID)'
                        : 'Add TELEGRAM_CHAT_ID in Secrets'}
                    </div>
                    {alertConfigStatus?.freeStatsError && (
                      <div className="text-[11px] text-[#F59E0B] truncate">
                        {alertConfigStatus.freeStatsError}
                      </div>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-mono font-bold tabular-nums text-white">
                      {typeof alertConfigStatus?.freeMemberCount === 'number'
                        ? alertConfigStatus.freeMemberCount.toLocaleString()
                        : '—'}
                    </div>
                    <div className="text-[10px] text-[#8B97A8]">
                      Live Subscribers
                    </div>
                  </div>
                </div>

                <div className="bg-[#090D14] border border-[#18202C] rounded-md p-3.5 flex items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-[11px] text-[#8B97A8]">
                      VIP Private Channel
                      {alertConfigStatus?.vipChatTitle
                        ? ` · ${alertConfigStatus.vipChatTitle}`
                        : ''}
                    </div>
                    <div
                      className={
                        alertConfigStatus?.vipTelegramConfigured
                          ? 'text-xs font-semibold text-[#F59E0B]'
                          : 'text-xs text-[#8B97A8]'
                      }
                    >
                      {alertConfigStatus?.vipTelegramConfigured
                        ? 'Connected (TELEGRAM_VIP_CHAT_ID)'
                        : 'Optional · Add TELEGRAM_VIP_CHAT_ID'}
                    </div>
                    {alertConfigStatus?.vipStatsError && (
                      <div className="text-[11px] text-[#EF4444] truncate">
                        {alertConfigStatus.vipStatsError}
                      </div>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-mono font-bold tabular-nums text-white">
                      {typeof alertConfigStatus?.vipMemberCount === 'number'
                        ? alertConfigStatus.vipMemberCount.toLocaleString()
                        : '—'}
                    </div>
                    <div className="text-[10px] text-[#8B97A8]">
                      VIP Subscribers
                    </div>
                  </div>
                </div>
              </div>

              {/* 24/7 Instant Telegram Webhook Control */}
              <div className="bg-[#090D14] border border-[#18202C] rounded-md p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 text-xs">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Radio
                      className={`w-4 h-4 ${
                        alertConfigStatus?.webhookConfigured
                          ? 'text-[#10B981]'
                          : 'text-[#F59E0B]'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="font-semibold text-white">
                      24/7 Instant Telegram Webhook
                    </span>
                    <span
                      className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded border ${
                        alertConfigStatus?.webhookConfigured
                          ? 'bg-[#10B981]/10 text-[#10B981] border-[#10B981]/30'
                          : 'bg-[#F59E0B]/10 text-[#F59E0B] border-[#F59E0B]/30'
                      }`}
                    >
                      {alertConfigStatus?.webhookConfigured
                        ? 'Active (24/7 Instant)'
                        : 'Polling Only (Website Open)'}
                    </span>
                  </div>
                  <p className="text-[#8B97A8] leading-relaxed">
                    Instantly approves VIP join requests, sends private VIP welcome DMs, and captures Telegram reactions 24/7—even when the website is closed.
                  </p>
                  {alertConfigStatus?.webhookUrl && (
                    <div className="font-mono text-[11px] text-[#C5D0DF] truncate">
                      Endpoint: {alertConfigStatus.webhookUrl}
                      {typeof alertConfigStatus.webhookPendingCount === 'number' &&
                      alertConfigStatus.webhookPendingCount > 0
                        ? ` (${alertConfigStatus.webhookPendingCount} pending)`
                        : ''}
                    </div>
                  )}
                  {alertConfigStatus?.webhookLastError && (
                    <div className="font-mono text-[11px] text-[#EF4444]">
                      Last Telegram webhook note: {alertConfigStatus.webhookLastError}
                    </div>
                  )}
                </div>

                {onSetupTelegramWebhook && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={settingWebhook}
                      onClick={async () => {
                        setSettingWebhook(true);
                        try {
                          await onSetupTelegramWebhook('SET_WEBHOOK');
                        } finally {
                          setSettingWebhook(false);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md cursor-pointer disabled:opacity-50 ${
                        alertConfigStatus?.webhookConfigured
                          ? 'bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#C5D0DF]'
                          : 'bg-[#10B981] hover:bg-[#059669] text-[#05100B]'
                      }`}
                    >
                      <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                      {settingWebhook
                        ? 'Configuring...'
                        : alertConfigStatus?.webhookConfigured
                        ? 'Re-sync Webhook'
                        : 'Enable Instant Webhook'}
                    </button>

                    {alertConfigStatus?.webhookConfigured && (
                      <button
                        type="button"
                        disabled={settingWebhook}
                        onClick={async () => {
                          setSettingWebhook(true);
                          try {
                            await onSetupTelegramWebhook('DELETE_WEBHOOK');
                          } finally {
                            setSettingWebhook(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] disabled:opacity-50 border border-[#243044] text-[#8B97A8] hover:text-white rounded-md cursor-pointer"
                      >
                        Switch to Polling
                      </button>
                    )}
                  </div>
                )}
              </div>

              {lastTestResult && (
                <div className="border border-[#1E2532] bg-[#090D14] rounded-md p-3.5 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="font-semibold text-white">Last Test Result:</span>
                    <span
                      className={
                        lastTestResult.telegramStatus === 'sent'
                          ? 'font-mono text-[#10B981]'
                          : lastTestResult.telegramStatus === 'failed'
                          ? 'font-mono text-[#EF4444]'
                          : 'font-mono text-[#8B97A8]'
                      }
                    >
                      Free TG: {lastTestResult.telegramStatus}
                    </span>
                    {lastTestResult.vipTelegramStatus && (
                      <span
                        className={
                          lastTestResult.vipTelegramStatus === 'sent'
                            ? 'font-mono text-[#F59E0B]'
                            : lastTestResult.vipTelegramStatus === 'failed'
                            ? 'font-mono text-[#EF4444]'
                            : 'font-mono text-[#8B97A8]'
                        }
                      >
                        VIP TG: {lastTestResult.vipTelegramStatus}
                      </span>
                    )}
                  </div>
                  {lastTestResult.telegramError && (
                    <p className="text-[#EF4444] font-mono text-[11px]">
                      Free TG error: {lastTestResult.telegramError}
                    </p>
                  )}
                  {lastTestResult.vipTelegramError && (
                    <p className="text-[#EF4444] font-mono text-[11px]">
                      VIP TG error: {lastTestResult.vipTelegramError}
                    </p>
                  )}
                </div>
              )}

              {/* Setup Guide */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-[#18202C] pt-4 text-xs">
                <div className="bg-[#090D14] border border-[#18202C] rounded-md p-4 space-y-2">
                  <div className="font-semibold text-white">
                    1. Telegram Bot Setup
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-[#9BA7B8] leading-relaxed">
                    <li>
                      Message <span className="font-mono text-white">@BotFather</span> on Telegram, run{' '}
                      <span className="font-mono text-white">/newbot</span>, and copy the bot token into{' '}
                      <span className="font-mono text-[#3B82F6]">TELEGRAM_BOT_TOKEN</span>.
                    </li>
                    <li>
                      Add that bot as an <strong className="text-white">Administrator</strong> (Post Messages) in both your Free and VIP channels.
                    </li>
                    <li>
                      Set <span className="font-mono text-[#3B82F6]">TELEGRAM_CHAT_ID</span> (Free) and{' '}
                      <span className="font-mono text-[#F59E0B]">TELEGRAM_VIP_CHAT_ID</span> (VIP <span className="font-mono text-white">-100...</span>).
                    </li>
                  </ol>
                </div>

                <div className="bg-[#090D14] border border-[#18202C] rounded-md p-4 space-y-2">
                  <div className="font-semibold text-white">
                    2. How to Send Alerts to VIP
                  </div>
                  <ul className="list-disc list-inside space-y-1 text-[#9BA7B8] leading-relaxed">
                    <li>
                      <strong className="text-white">VIP Signals:</strong> Tick <strong className="text-white">VIP Only</strong> when sharing a signal or publishing a draft—full Entry/SL/TP + PNG card go to VIP TG, while a locked teaser goes to Free TG (or pick <em>VIP Channel Only</em>).
                    </li>
                    <li>
                      <strong className="text-white">Trade Updates &amp; Wins:</strong> Marking TP1 Hit, In Profit, or Closed Win routes full details to VIP TG and winning social-proof cards to Free TG.
                    </li>
                    <li>
                      <strong className="text-white">Market Outlook:</strong> Pick <em>VIP Channel Only</em> or <em>Both Channels</em> in Market Outlook to message VIPs directly.
                    </li>
                  </ul>
                </div>

                <div className="bg-[#090D14] border border-[#18202C] rounded-md p-4 space-y-2">
                  <div className="font-semibold text-white">
                    3. Live Subscriber &amp; Reaction Sync
                  </div>
                  <ul className="list-disc list-inside space-y-1 text-[#9BA7B8] leading-relaxed">
                    <li>
                      <strong className="text-white">Real Member Counts:</strong> Subscriber counts above and on the public Channels section sync live from Telegram automatically when the bot is Admin.
                    </li>
                    <li>
                      <strong className="text-white">Telegram Post Reactions:</strong> Emoji likes/reactions from subscribers on channel signal posts sync back onto website trade cards automatically (bot must be Channel Admin; Telegram batches channel updates briefly).
                      {telegramReactionSyncMeta?.error && (
                        <span className="block mt-1 text-[#F59E0B] font-mono text-[11px]">
                          Sync note: {telegramReactionSyncMeta.error}
                        </span>
                      )}
                    </li>
                    <li>
                      <strong className="text-white">Live Q&amp;A &amp; Outcomes:</strong> Every trade status change, limit fill, or timed Live Q&amp;A session dispatches automatically with branded signal &amp; outcome PNG cards.
                    </li>
                  </ul>
                </div>
              </div>

              {/* Cloudinary Image Hosting Configuration Card */}
              <div className="border-t border-[#18202C] pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-bold text-white flex items-center gap-2">
                      <Activity className="w-4 h-4 text-[#3B82F6]" aria-hidden="true" />
                      Integration Health
                    </h3>
                    <p className="text-xs text-[#8B97A8] mt-0.5">
                      Server-side status only; private credentials are never displayed.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onRefreshAlertStatus()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-[#C5D0DF] border border-[#243044] hover:border-[#3B82F6] rounded-md"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Refresh
                  </button>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 text-xs">
                  <div className="rounded-md border border-[#18202C] bg-[#090D14] p-3">
                    <span className="text-[#8B97A8]">Firebase Admin Firestore: </span>
                    <strong
                      className={
                        alertConfigStatus?.firestoreAdminConnected
                          ? 'text-[#10B981]'
                          : 'text-[#F59E0B]'
                      }
                    >
                      {alertConfigStatus?.firestoreAdminConnected
                        ? 'Connected'
                        : 'Unavailable'}
                    </strong>
                    {alertConfigStatus?.firestoreAdminError && (
                      <p role="status" className="mt-1 text-[11px] text-[#F59E0B]">
                        {alertConfigStatus.firestoreAdminError}
                      </p>
                    )}
                  </div>
                  <div className="rounded-md border border-[#18202C] bg-[#090D14] p-3">
                    <span className="text-[#8B97A8]">Background push: </span>
                    <strong
                      className={
                        alertConfigStatus?.webPushConfigured
                          ? 'text-[#10B981]'
                          : 'text-[#F59E0B]'
                      }
                    >
                      {alertConfigStatus?.webPushConfigured
                        ? 'Configured'
                        : 'Missing VAPID configuration'}
                    </strong>
                    {!alertConfigStatus?.webPushConfigured && (
                      <p className="mt-1 text-[11px] text-[#8B97A8]">
                        Set WEB_PUSH_PUBLIC_KEY, WEB_PUSH_PRIVATE_KEY, and
                        WEB_PUSH_SUBJECT in Vercel.
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Cloudinary Image Hosting Configuration Card */}
              <div className="border-t border-[#18202C] pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-bold text-white flex items-center gap-2">
                      <ImagePlus className="w-4 h-4 text-[#10B981]" aria-hidden="true" />
                      Cloudinary Signed Image Hosting
                    </h3>
                    <p className="text-xs text-[#8B97A8] mt-0.5">
                      Connect your Cloudinary API Key so you can upload trade/desk images and users can send screenshots in Live Q&amp;A chat.
                    </p>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      alertConfigStatus?.cloudinaryConfigured
                        ? 'text-[#10B981]'
                        : 'text-[#F59E0B]'
                    }`}
                  >
                    Cloudinary:{' '}
                    {alertConfigStatus?.cloudinaryConfigured ? 'Connected' : 'Add Secrets'}
                  </span>
                </div>

                <div className="bg-[#090D14] border border-[#18202C] rounded-md p-3.5 text-xs text-[#9BA7B8] space-y-1">
                  <div>
                    Add these three keys in <strong className="text-white">AI Studio Secrets</strong> (never stored in client code):
                  </div>
                  <div className="font-mono text-[#C5D0DF] flex flex-wrap gap-x-4 gap-y-1 pt-1">
                    <span>CLOUDINARY_CLOUD_NAME</span>
                    <span>CLOUDINARY_API_KEY</span>
                    <span>CLOUDINARY_API_SECRET</span>
                  </div>
                </div>
              </div>

              {alertDispatches.length > 0 && (
                <div className="border-t border-[#18202C] pt-3 space-y-2">
                  <div className="text-xs font-semibold text-white">
                    Recent Telegram Alert Dispatches
                  </div>
                  <div className="divide-y divide-[#151B25] text-xs">
                    {alertDispatches.slice(0, 6).map((d) => (
                      <div
                        key={d.id}
                        className="py-2 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div>
                          <span className="font-mono text-[#3B82F6] mr-2">
                            {d.symbol}
                          </span>
                          <span className="text-white">{d.headline}</span>
                        </div>
                        <div className="font-mono text-[11px] text-[#8B97A8]">
                          Telegram: {d.telegramStatus}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Social Channel Manager */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Official fbm forex Social Links
                  </h2>
                  <p className="text-xs text-[#8B97A8] mt-0.5">
                    Update your handles, profile URLs, follower counts, and posting cadence.
                  </p>
                </div>
                {!hasFirestoreChannels && (
                  <button
                    type="button"
                    onClick={onSyncDefaultChannels}
                    className="px-3.5 py-2 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#C5D0DF] rounded-md cursor-pointer"
                  >
                    Sync Default Channels to Live DB
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {channels.map((ch) => {
                  const isEditing = editingChannelId === ch.id;
                  return (
                    <div
                      key={ch.id}
                      className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-white">{ch.platform}</div>
                          <div className="text-xs font-mono text-[#3B82F6]">
                            {ch.handle}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            isEditing ? setEditingChannelId(null) : startEditChannel(ch)
                          }
                          className="px-2.5 py-1 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#C5D0DF] rounded cursor-pointer"
                        >
                          {isEditing ? 'Close' : 'Edit'}
                        </button>
                      </div>

                      {isEditing ? (
                        <div className="space-y-2.5 pt-1">
                          <input
                            type="text"
                            maxLength={80}
                            value={channelForm.handle}
                            onChange={(e) =>
                              setChannelForm((f) => ({ ...f, handle: e.target.value }))
                            }
                            placeholder="Handle"
                            className="w-full bg-[#131924] border border-[#243044] rounded px-2.5 py-1.5 text-xs text-white outline-none"
                          />
                          <input
                            type="url"
                            maxLength={300}
                            value={channelForm.url}
                            onChange={(e) =>
                              setChannelForm((f) => ({ ...f, url: e.target.value }))
                            }
                            placeholder="https://..."
                            className="w-full bg-[#131924] border border-[#243044] rounded px-2.5 py-1.5 text-xs text-white outline-none"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="number"
                              min={0}
                              value={channelForm.followers}
                              onChange={(e) =>
                                setChannelForm((f) => ({ ...f, followers: e.target.value }))
                              }
                              placeholder="Followers"
                              className="w-full bg-[#131924] border border-[#243044] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                            />
                            <input
                              type="text"
                              maxLength={60}
                              value={channelForm.cadence}
                              onChange={(e) =>
                                setChannelForm((f) => ({ ...f, cadence: e.target.value }))
                              }
                              placeholder="Cadence"
                              className="w-full bg-[#131924] border border-[#243044] rounded px-2.5 py-1.5 text-xs text-white outline-none"
                            />
                          </div>
                          <textarea
                            rows={2}
                            maxLength={400}
                            value={channelForm.description}
                            onChange={(e) =>
                              setChannelForm((f) => ({
                                ...f,
                                description: e.target.value,
                              }))
                            }
                            className="w-full bg-[#131924] border border-[#243044] rounded px-2.5 py-1.5 text-xs text-white outline-none resize-none"
                          />
                          <button
                            type="button"
                            disabled={channelSaving}
                            onClick={() => saveChannelEdit(ch)}
                            className="w-full py-1.5 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white rounded cursor-pointer"
                          >
                            {channelSaving ? 'Saving...' : 'Save Channel'}
                          </button>
                        </div>
                      ) : (
                        <>
                          <p className="text-xs text-[#A8B4C4] leading-relaxed">
                            {ch.description}
                          </p>
                          <div className="text-xs font-mono tabular-nums text-[#8B97A8] pt-2 border-t border-[#18202C]">
                            {ch.followers > 0
                              ? `${ch.followers.toLocaleString()} followers · `
                              : ''}
                            {ch.cadence}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Optional Archived Email Subscribers (Only displayed if existing records exist) */}
            {subscribers.length > 0 && (
              <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg overflow-hidden">
                <div className="px-5 py-4 border-b border-[#1E2532] flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <h2 className="text-sm font-bold text-white flex items-center gap-2">
                      <Mail className="w-4 h-4 text-[#8B97A8]" aria-hidden="true" />
                      Archived Email Subscribers ({subscribers.length})
                    </h2>
                    <p className="text-xs text-[#8B97A8]">
                      Outbound email alerts are disabled in Telegram-only mode. You can still
                      export or clear previously collected addresses below.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportSubscribers}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-white rounded cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    Export Emails CSV
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#18202C] text-[11px] text-[#6E7B8F] font-medium">
                        <th className="py-2.5 px-5">Subscriber Email</th>
                        <th className="py-2.5 px-4">Subscribed On</th>
                        <th className="py-2.5 px-5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#151B25] text-xs">
                      {subscribers.map((sub) => (
                        <tr key={sub.id} className="hover:bg-[#121722] h-10">
                          <td className="py-2.5 px-5 font-mono text-white">{sub.email}</td>
                          <td className="py-2.5 px-4 text-[#8B97A8] font-mono tabular-nums">
                            {new Date(sub.createdAt).toLocaleDateString()}
                          </td>
                          <td className="py-2.5 px-5 text-right">
                            <button
                              type="button"
                              onClick={() => onDeleteSubscriber(sub.id)}
                              className="text-xs text-[#8B97A8] hover:text-[#EF4444] cursor-pointer"
                            >
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        )}

        {/* TAB 7: TIMED LIVE Q&A CHAT GROUPS */}
        {activeTab === 'livechat' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Create Timed Chat Group + Session List */}
            <div className="lg:col-span-5 space-y-6">
              <form
                onSubmit={handleCreateChatSubmit}
                className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-5 space-y-4"
              >
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Radio className="w-4 h-4 text-[#10B981]" aria-hidden="true" />
                    Create Timed Live Q&amp;A Group
                  </h2>
                  <p className="text-xs text-[#8B97A8]">
                    Set your preferred duration (e.g. 5 min or 20 min). When time
                    runs out, both you and active traders get alerted to extend or
                    end the room.
                  </p>
                </div>

                <div>
                  <label className="block text-[11px] text-[#8B97A8] mb-1">
                    Chat Group Title
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={chatTitle}
                    onChange={(e) => setChatTitle(e.target.value)}
                    placeholder="e.g. London Open Live Q&A"
                    className="w-full bg-[#131924] border border-[#1E2532] focus:border-[#3B82F6] rounded px-3 py-2 text-xs text-white outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-[#8B97A8] mb-1">
                    Topic / Question Focus
                  </label>
                  <textarea
                    rows={2}
                    maxLength={300}
                    value={chatTopic}
                    onChange={(e) => setChatTopic(e.target.value)}
                    placeholder="What pairs or topics can traders ask about?"
                    className="w-full bg-[#131924] border border-[#1E2532] focus:border-[#3B82F6] rounded px-3 py-2 text-xs text-white outline-none resize-none"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-[11px] text-[#8B97A8]">
                    Session Duration (Minutes)
                  </label>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                    {['5', '10', '15', '20', '30', '45'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setChatDuration(preset)}
                        className={`py-1.5 text-xs font-mono font-semibold rounded border transition-colors cursor-pointer ${
                          chatDuration === preset
                            ? 'bg-[#3B82F6] border-[#3B82F6] text-white'
                            : 'bg-[#131924] border-[#1E2532] text-[#A8B4C4] hover:text-white'
                        }`}
                      >
                        {preset}m
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="number"
                      min={1}
                      max={240}
                      value={chatDuration}
                      onChange={(e) => setChatDuration(e.target.value)}
                      className="w-24 bg-[#131924] border border-[#1E2532] rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-white outline-none"
                    />
                    <span className="text-xs text-[#8B97A8]">
                      minutes custom duration (1–240)
                    </span>
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-[#C5D0DF] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={chatNotifyTelegram}
                    onChange={(e) => setChatNotifyTelegram(e.target.checked)}
                    className="accent-[#3B82F6]"
                  />
                  <span>Announce Live Q&amp;A opening on Telegram</span>
                </label>

                {chatFormError && (
                  <p className="text-xs text-[#EF4444]">{chatFormError}</p>
                )}

                <button
                  type="submit"
                  disabled={chatCreating}
                  className="w-full py-2.5 px-4 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white rounded-md transition-colors cursor-pointer"
                >
                  {chatCreating
                    ? 'Starting Live Group...'
                    : `Start ${chatDuration || 20}-Min Live Chat Group`}
                </button>
              </form>

              {/* Session History / Switcher */}
              <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-5 space-y-3">
                <h3 className="text-xs font-semibold text-white">
                  Your Chat Groups ({chatSessions.length})
                </h3>
                {chatSessions.length === 0 ? (
                  <p className="text-xs text-[#8B97A8]">
                    No live Q&amp;A sessions created yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {chatSessions.map((sess) => {
                      const rem = Math.max(0, sess.expiresAtMs - nowMs);
                      const isSel = selectedChatSession?.id === sess.id;
                      const expired = sess.status === 'LIVE' && rem <= 0;
                      return (
                        <div
                          key={sess.id}
                          className={`p-3 rounded-md border flex items-center justify-between gap-2 ${
                            isSel
                              ? 'bg-[#141D2D] border-[#2C3A52]'
                              : 'bg-[#090C11] border-[#1E2532]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onSelectChatSession(sess.id)}
                            className="text-left flex-1 min-w-0 cursor-pointer"
                          >
                            <div className="text-xs font-semibold text-white truncate">
                              {sess.title}
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-[#8B97A8]">
                              {sess.status === 'ENDED'
                                ? 'Ended'
                                : expired
                                ? '00:00 · Timer Reached'
                                : `${formatRemainingCountdown(rem)} left`}
                              {' · '}
                              {sess.durationMinutes}m total
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteChatSession(sess.id)}
                            aria-label={`Delete ${sess.title}`}
                            className="p-1.5 text-[#6E7B8F] hover:text-[#EF4444] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Live Owner Q&A Desk */}
            <div className="lg:col-span-7">
              {!selectedChatSession ? (
                <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-12 text-center space-y-2">
                  <MessageSquare
                    className="w-7 h-7 text-[#6E7B8F] mx-auto"
                    aria-hidden="true"
                  />
                  <p className="text-sm text-[#A8B4C4]">
                    Create a timed Q&amp;A group on the left to go live and answer
                    trader questions in real time.
                  </p>
                </div>
              ) : (
                (() => {
                  const rem = Math.max(
                    0,
                    selectedChatSession.expiresAtMs - nowMs
                  );
                  const isLive = selectedChatSession.status === 'LIVE';
                  const isExpired = isLive && rem <= 0;
                  const isEnded = selectedChatSession.status === 'ENDED';

                  return (
                    <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg overflow-hidden">
                      {/* Header + Owner Timer Controls */}
                      <div className="p-5 border-b border-[#1E2532] space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 text-xs">
                              {isEnded ? (
                                <span className="font-semibold text-[#8B97A8]">
                                  Ended Transcript
                                </span>
                              ) : isExpired ? (
                                <span className="inline-flex items-center gap-1.5 font-semibold text-[#F59E0B]">
                                  <AlertTriangle
                                    className="w-3.5 h-3.5"
                                    aria-hidden="true"
                                  />
                                  Timer Reached · Action Required
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 font-semibold text-[#10B981]">
                                  <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                                  Live Now
                                </span>
                              )}
                              <span className="text-[#6E7B8F]" aria-hidden="true">
                                ·
                              </span>
                              <span className="font-mono tabular-nums text-[#8B97A8]">
                                {selectedChatSession.durationMinutes}m scheduled
                              </span>
                            </div>
                            <h3 className="text-base font-bold text-white">
                              {selectedChatSession.title}
                            </h3>
                            <p className="text-xs text-[#A8B4C4]">
                              {selectedChatSession.topic}
                            </p>
                          </div>

                          <div className="px-3.5 py-2 border border-[#1E2532] bg-[#090C11] rounded-md text-right shrink-0">
                            <div className="text-[11px] text-[#8B97A8] flex items-center justify-end gap-1">
                              <Clock className="w-3 h-3" aria-hidden="true" />
                              Remaining
                            </div>
                            <div
                              className={`text-lg font-mono font-bold tabular-nums ${
                                isEnded
                                  ? 'text-[#8B97A8]'
                                  : isExpired
                                  ? 'text-[#F59E0B]'
                                  : 'text-white'
                              }`}
                            >
                              {isEnded ? 'ENDED' : formatRemainingCountdown(rem)}
                            </div>
                          </div>
                        </div>

                        {isLive && (
                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#18202C]">
                            <span className="text-[11px] text-[#8B97A8] mr-1">
                              Timer Controls:
                            </span>
                            {[5, 10, 20].map((m) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() =>
                                  onExtendChatSession(selectedChatSession, m)
                                }
                                className="px-2.5 py-1.5 text-xs font-semibold bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-white rounded cursor-pointer"
                              >
                                +{m}m
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => onEndChatSession(selectedChatSession)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#EF4444]/15 hover:bg-[#EF4444] text-[#EF4444] hover:text-white border border-[#EF4444]/40 rounded transition-colors cursor-pointer ml-auto"
                            >
                              <XOctagon className="w-3.5 h-3.5" aria-hidden="true" />
                              End Chat Group
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Messages Feed */}
                      <div className="h-[360px] overflow-y-auto p-5 space-y-3 bg-[#090C11]">
                        {chatMessages.length === 0 ? (
                          <div className="h-full flex items-center justify-center text-xs text-[#8B97A8]">
                            Waiting for trader questions. You can also post a
                            welcome note below.
                          </div>
                        ) : (
                          chatMessages.map((msg) => {
                            if (msg.kind === 'SYSTEM') {
                              return (
                                <div
                                  key={msg.id}
                                  className="py-1.5 text-center text-xs text-[#F59E0B] border-y border-[#18202C]"
                                >
                                  {msg.body}
                                </div>
                              );
                            }

                            const isOwnerMsg = msg.senderRole === 'OWNER';
                            return (
                              <div
                                key={msg.id}
                                className={`p-3.5 rounded-lg border ${
                                  isOwnerMsg
                                    ? 'bg-[#101A2B] border-[#263958]'
                                    : 'bg-[#0D1118] border-[#1E2532]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={`font-semibold ${
                                        isOwnerMsg ? 'text-[#3B82F6]' : 'text-white'
                                      }`}
                                    >
                                      @{msg.senderName}
                                    </span>
                                    {isOwnerMsg && (
                                      <span className="text-[11px] font-semibold text-[#10B981]">
                                        · Owner
                                      </span>
                                    )}
                                    <span className="text-[11px] font-mono tabular-nums text-[#6E7B8F]">
                                      {new Date(msg.createdAt).toLocaleTimeString(
                                        [],
                                        { hour: '2-digit', minute: '2-digit' }
                                      )}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-2">
                                    {!isEnded && (
                                      <button
                                        type="button"
                                        onClick={() => setOwnerReplyTarget(msg)}
                                        className="text-[11px] font-medium text-[#3B82F6] hover:text-white cursor-pointer"
                                      >
                                        Reply
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onDeleteChatMessage(
                                          selectedChatSession.id,
                                          msg.id
                                        )
                                      }
                                      aria-label="Delete message"
                                      className="text-[#6E7B8F] hover:text-[#EF4444] cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>

                                {msg.replyToAuthor && (
                                  <div className="mt-2 px-2.5 py-1 bg-[#090C11] border border-[#1E2532] rounded text-[11px] text-[#8B97A8]">
                                    Answering @{msg.replyToAuthor}
                                    {msg.replyToSnippet
                                      ? `: "${msg.replyToSnippet}"`
                                      : ''}
                                  </div>
                                )}

                                <p className="mt-2 text-xs text-[#E6EDF5] leading-relaxed whitespace-pre-wrap">
                                  {msg.body}
                                </p>

                                {isSafeHttpsImageUrl(msg.imageUrl) && (
                                  <button
                                    type="button"
                                    onClick={() => setLightboxImageUrl(msg.imageUrl ?? null)}
                                    className="mt-2 block rounded-md overflow-hidden border border-[#1E2532] hover:border-[#3B82F6] bg-[#090C11] cursor-zoom-in max-w-xs"
                                  >
                                    <img
                                      src={msg.imageUrl}
                                      alt={`Screenshot from @${msg.senderName}`}
                                      loading="lazy"
                                      className="max-h-48 w-auto object-contain"
                                    />
                                  </button>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>

                      {/* Owner Reply Input */}
                      <form
                        onSubmit={handleOwnerChatSubmit}
                        className="p-4 border-t border-[#1E2532] bg-[#0D1118] space-y-2.5"
                      >
                        {ownerReplyTarget && (
                          <div className="flex items-center justify-between px-3 py-1.5 bg-[#121722] border border-[#243044] rounded text-xs">
                            <span className="text-[#A8B4C4] truncate">
                              Answering{' '}
                              <strong className="text-white">
                                @{ownerReplyTarget.senderName}
                              </strong>
                              : {ownerReplyTarget.body}
                            </span>
                            <button
                              type="button"
                              onClick={() => setOwnerReplyTarget(null)}
                              className="text-[11px] text-[#8B97A8] hover:text-white ml-2 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        )}

                        {ownerChatImageUrl && (
                          <div className="flex items-center justify-between gap-3 p-2 bg-[#121722] border border-[#243044] rounded">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <img
                                src={ownerChatImageUrl}
                                alt="Owner chart attachment preview"
                                className="w-10 h-10 rounded object-cover border border-[#1E2532] shrink-0"
                              />
                              <span className="text-xs text-white truncate">
                                Image attached for group
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setOwnerChatImageUrl(null)}
                              aria-label="Remove attached image"
                              className="p-1 text-[#8B97A8] hover:text-white cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}

                        {ownerChatUploadErr && (
                          <p className="text-xs text-[#EF4444]">{ownerChatUploadErr}</p>
                        )}

                        <div className="flex items-center gap-2.5">
                          <label
                            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#C5D0DF] rounded-md cursor-pointer whitespace-nowrap ${
                              ownerChatUploading ? 'opacity-50 pointer-events-none' : ''
                            }`}
                          >
                            <ImagePlus
                              className="w-3.5 h-3.5 text-[#3B82F6]"
                              aria-hidden="true"
                            />
                            {ownerChatUploading ? 'Uploading...' : 'Image'}
                            <input
                              type="file"
                              accept="image/*"
                              disabled={ownerChatUploading}
                              onChange={handleOwnerChatImageUpload}
                              className="hidden"
                            />
                          </label>

                          <input
                            type="text"
                            maxLength={600}
                            value={ownerReplyBody}
                            onChange={(e) => setOwnerReplyBody(e.target.value)}
                            placeholder="Post an answer, chart note, or update to the group..."
                            className="flex-1 bg-[#131924] border border-[#1E2532] focus:border-[#3B82F6] rounded-md px-3 py-2 text-xs text-white placeholder-[#6E7B8F] outline-none"
                          />
                          <button
                            type="submit"
                            disabled={
                              ownerSendingMsg ||
                              ownerChatUploading ||
                              (!ownerReplyBody.trim() && !ownerChatImageUrl)
                            }
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white rounded-md cursor-pointer whitespace-nowrap"
                          >
                            <Send className="w-3.5 h-3.5" aria-hidden="true" />
                            {ownerSendingMsg ? 'Sending...' : 'Send Answer'}
                          </button>
                        </div>
                      </form>
                    </div>
                  );
                })()
              )}
            </div>
          </section>
        )}

        {/* TAB 8: AUTOMATED ROTATING TELEGRAM CAMPAIGNS */}
        {activeTab === 'campaigns' && (
          <ScheduledCampaignsPanel
            campaigns={scheduledCampaigns}
            campaignMessages={campaignMessages}
            telegramConfigured={Boolean(alertConfigStatus?.telegramConfigured)}
            cloudinaryConfigured={Boolean(alertConfigStatus?.cloudinaryConfigured)}
            onUploadOwnerImage={onUploadOwnerImage}
            onCreateCampaign={onCreateCampaign}
            onUpdateCampaign={onUpdateCampaign}
            onDeleteCampaign={onDeleteCampaign}
            onSaveCampaignMessage={onSaveCampaignMessage}
            onDeleteCampaignMessage={onDeleteCampaignMessage}
            onReorderCampaignMessage={onReorderCampaignMessage}
            onDispatchCampaignNext={onDispatchCampaignNext}
          />
        )}
        </div>
      </div>

      {lightboxImageUrl && (
        <div
          className="fbm-backdrop fbm-admin-dialog fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
          onClick={() => setLightboxImageUrl(null)}
        >
          <div
            className="fbm-modal-panel fbm-admin-dialog-panel relative max-w-4xl max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxImageUrl(null)}
              aria-label="Close preview"
              className="absolute -top-3 -right-3 p-2 bg-[#131924] border border-[#2C3A52] text-white rounded-full hover:bg-[#1E2738] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={lightboxImageUrl}
              alt="Full size image"
              className="max-w-full max-h-[85vh] rounded-lg border border-[#253042] object-contain"
            />
          </div>
        </div>
      )}

      <ShareCardModal
        isOpen={Boolean(shareCardTrade || shareCardPayload?.recapData)}
        onClose={() => setShareCardPayload(null)}
        trade={shareCardTrade}
        liveMetrics={shareCardLiveMetrics}
        recapData={shareCardPayload?.recapData ?? null}
        closedOutcomeHint={
          shareCardTrade?.status === 'CLOSED_WIN'
            ? getClosedOutcomeLabel(
                tradeTimelines[shareCardTrade.id] ?? []
              ) ?? undefined
            : undefined
        }
      />
    </main>
  );
};
