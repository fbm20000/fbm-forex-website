export type Timeframe = '5m' | '15m' | '1H' | '4H' | '1D';

export type OutlookTimeframe = '5m' | '15m' | '30m' | '1H' | '4H' | '1D' | '1W';

export type OrderSide = 'BUY' | 'SELL';

export type OrderType = 'OFF' | 'MARKET' | 'LIMIT';

export type TradeStatus =
  | 'ACTIVE'
  | 'IN_PROFIT'
  | 'TP1_HIT'
  | 'CLOSED_WIN'
  | 'CLOSED_LOSS';

export type SetupType =
  | 'High Conviction'
  | 'Swing Setup'
  | 'Intraday Scalp'
  | 'Breakout'
  | 'Off';

export type SocialPlatform =
  | 'Telegram'
  | 'YouTube'
  | 'X'
  | 'Instagram'
  | 'TradingView'
  | 'Discord';

export type VipStatus = 'PENDING' | 'APPROVED' | 'REVOKED' | 'EXPIRED';

export type EventCurrency =
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'JPY'
  | 'AUD'
  | 'CAD'
  | 'CHF'
  | 'ALL';

export interface UserProfile {
  uid: string;
  displayName: string;
  traderHandle: string;
  photoUrl?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SharedTrade {
  id: string;
  authorId: string;
  authorName: string;
  symbol: string;
  side: OrderSide;
  orderType?: OrderType;
  timeframe: Timeframe;
  entryPrice: string;
  stopLoss: string;
  tp1?: string;
  tp2?: string;
  riskPct: string;
  status: TradeStatus;
  setupType: SetupType;
  notes: string;
  snapshotUrl?: string;
  outcomeImageUrl?: string;
  isVip?: boolean;
  isUnlocked?: boolean;
  createdAt: number;
  updatedAt: number;
  copiedCount: number;
  likes: number;
  liked?: boolean;
  resultPips?: number;
  partialPips?: number;
  timelineCount?: number;
  autoTriggerCycle?: number;
  autoTriggerAlerts?: boolean;
  telegramTarget?: TelegramTargetChannel;
  autoProfitAlertEnabled?: boolean;
  autoProfitPips?: number;
  autoProfitMoveSlBe?: boolean;
  autoTp1MoveSlBe?: boolean;
  autoNearTp1Enabled?: boolean;
  autoNearTp2Enabled?: boolean;
  autoNearTpBufferPips?: number;
  telegramMessageRefs?: string[];
  telegramReactionCount?: number;
  telegramReactionSummary?: string;
  isSeedPreview?: boolean;
}

export type TradeTimelineKind =
  | 'PUBLISHED'
  | 'RUNNING'
  | 'TP1_HIT'
  | 'CLOSED_WIN'
  | 'CLOSED_LOSS'
  | 'LEVELS_EDITED'
  | 'REOPENED';

export interface TradeTimelineEvent {
  id: string;
  tradeId: string;
  authorId: string;
  kind: TradeTimelineKind;
  status: TradeStatus;
  note: string;
  pips?: number;
  partialPips?: number;
  movedToBreakeven?: boolean;
  imageUrl?: string;
  createdAt: number;
}

export interface LiveMarketQuote {
  symbol: string;
  price: number;
  previousClose?: number;
  changePct?: number;
  provider: string;
  updatedAt: number;
}

export interface VipPayload {
  id: string;
  tradeId: string;
  entryPrice: string;
  stopLoss: string;
  tp1?: string;
  tp2?: string;
  notes: string;
  snapshotUrl?: string;
  outcomeImageUrl?: string;
  timeline?: TradeTimelineEvent[];
  updatedAt: number;
}

export interface VipMember {
  uid: string;
  email: string;
  displayName: string;
  traderHandle: string;
  status: VipStatus;
  requestNote?: string;
  renewalRequestedAt?: number;
  expiresAtMs?: number;
  inviteCodeId?: string;
  telegramUsername?: string;
  telegramUserId?: string;
  telegramInviteLink?: string;
  telegramInviteLinkMode?: 'JOIN_REQUEST';
  telegramWelcomeSentAt?: number;
  telegramRemovalStatus?: 'PENDING' | 'REMOVED' | 'FAILED';
  telegramRemovalError?: string;
  telegramInviteRevoked?: boolean;
  telegramJoinRequestCleared?: boolean;
  telegramNotificationSent?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface TelegramLinkedAccount {
  telegramUserId: string;
  username?: string;
  firstName: string;
  lastName?: string;
  allowsWriteToPm: boolean;
  linkedAtMs: number;
}

export interface VipInvite {
  code: string;
  durationDays: number;
  expiresAtMs?: number;
  used: boolean;
  usedByUid?: string;
  usedByHandle?: string;
  usedAt?: number;
  createdBy: string;
  createdAt: number;
}

export type JournalOutcome = 'OPEN' | 'WIN' | 'LOSS' | 'BREAKEVEN';

export interface TraderJournalEntry {
  uid: string;
  tradeId: string;
  symbol: string;
  side: OrderSide;
  timeframe: Timeframe;
  bookmarked: boolean;
  taken: boolean;
  outcome: JournalOutcome;
  personalPips?: number;
  lotSize?: string;
  note?: string;
  createdAt: number;
  updatedAt: number;
}

export interface OwnerDraft {
  id: string;
  authorId: string;
  symbol: string;
  side: OrderSide;
  orderType?: OrderType;
  timeframe: Timeframe;
  entryPrice?: string;
  stopLoss?: string;
  tp1?: string;
  tp2?: string;
  riskPct?: string;
  setupType: SetupType;
  notes: string;
  privateNote?: string;
  snapshotUrl?: string;
  outcomeImageUrl?: string;
  isVip?: boolean;
  telegramTarget?: TelegramTargetChannel;
  createdAt: number;
  updatedAt: number;
}

export interface SocialChannel {
  id: string;
  platform: SocialPlatform;
  handle: string;
  url: string;
  description: string;
  followers: number;
  isFollowing: boolean;
  cadence: string;
}

export interface CommunityPost {
  id: string;
  authorId: string;
  channelPlatform: SocialPlatform;
  symbol: string;
  timeframe?: OutlookTimeframe;
  headline?: string;
  body: string;
  timestamp: number;
  updatedAt: number;
  likes: number;
  liked: boolean;
  bias?: 'Bullish' | 'Bearish' | 'Neutral';
  imageUrl?: string;
  isSeedPreview?: boolean;
  scheduledPublishAt?: number;
  isScheduled?: boolean;
  notifyTelegram?: boolean;
  telegramTarget?: TelegramTargetChannel;
}

export type DeskPost = CommunityPost;

export type EconomicEventTone = 'BEAT' | 'MISS' | 'INLINE';

export interface EconomicEvent {
  id: string;
  currency: EventCurrency;
  impact: 'HIGH' | 'MEDIUM';
  title: string;
  scheduledAt: string;
  forecast?: string;
  previous?: string;
  actual?: string;
  actualTone?: EconomicEventTone;
  reference?: string;
  pauseTrading: boolean;
  notifyTelegram?: boolean;
  includeWebsiteLink?: boolean;
  updatedAt: number;
  source?: 'AUTO' | 'OWNER';
  isSeedPreview?: boolean;
}

export type MacroAlertDestination = 'PUBLIC' | 'VIP_1';

export interface MacroAlertSettings {
  enabled: boolean;
  destinations: Record<MacroAlertDestination, boolean>;
}

export type MacroAlertDeliveryMode = 'AUTOMATIC' | 'MANUAL';

export type MacroAlertDeliveryStatus =
  | 'SENDING'
  | 'SENT'
  | 'FAILED'
  | 'UNKNOWN'
  | 'BLOCKED'
  | 'SKIPPED';

export interface MacroAlertDelivery {
  eventId: string;
  eventTitle: string;
  currency: EventCurrency;
  impact: 'HIGH' | 'MEDIUM';
  scheduledAt: string;
  destination: MacroAlertDestination;
  deliveryMode: MacroAlertDeliveryMode;
  status: MacroAlertDeliveryStatus;
  attempts: number;
  lastAttemptAt?: number;
  sentAt?: number;
  retryAt?: number;
  retryable: boolean;
  error?: string;
}

export interface MacroAlertAdminStatus {
  settings: MacroAlertSettings;
  destinationsConfigured: Record<MacroAlertDestination, boolean>;
  deliveries: MacroAlertDelivery[];
  lastSchedulerRunAt?: number;
  lastSchedulerError?: string;
}

export interface AlertSubscriber {
  id: string;
  email: string;
  createdAt: number;
}

export type TelegramTargetChannel = 'AUTO' | 'VIP_ONLY' | 'FREE_ONLY' | 'BOTH';

export interface TelegramAlertConfigStatus {
  telegramConfigured: boolean;
  vipTelegramConfigured?: boolean;
  emailConfigured: boolean;
  cloudinaryConfigured?: boolean;
  firestoreAdminConnected?: boolean;
  firestoreAdminError?: string | null;
  webPushConfigured?: boolean;
  freeMemberCount?: number | null;
  freeChatTitle?: string | null;
  freeStatsError?: string | null;
  vipMemberCount?: number | null;
  vipChatTitle?: string | null;
  vipStatsError?: string | null;
  statsUpdatedAt?: number | null;
  webhookConfigured?: boolean;
  webhookUrl?: string | null;
  webhookSecretConfigured?: boolean;
  webhookPendingCount?: number;
  webhookLastError?: string | null;
  tradeTriggerScheduler?: TradeTriggerSchedulerStatus;
  tradeTriggerWatchdog?: TradeTriggerWatchdogStatus;
}

export interface TradeTriggerDeliveryStatus {
  eventId: string;
  tradeId: string;
  symbol: string;
  trigger: string;
  status: string;
  attempts: number;
  retryable: boolean;
  createdAt: number;
  lastAttemptAt?: number;
  retryAt?: number;
  telegramStatus?: string;
  vipTelegramStatus?: string;
  telegramError?: string;
  vipTelegramError?: string;
  quoteUpdatedAt?: number;
}

export interface TradeTriggerSchedulerStatus {
  lastRunAt?: number;
  lastError?: string;
  scannedTrades: number;
  freshQuotes: number;
  staleQuotes: number;
  queuedTriggers: number;
  deliveries: TradeTriggerDeliveryStatus[];
}

export interface TradeTriggerWatchdogStatus {
  lastCheckedAt?: number;
  currentIssues: string[];
  consecutiveSchedulerFailures: number;
  consecutiveQuoteFailures: number;
  recentDeliveryFailures: number;
  lastNotificationAt?: number;
  notificationStatus?: 'SENDING' | 'SENT' | 'FAILED' | 'UNKNOWN';
  notificationError?: string;
  notificationRetryAt?: number;
}

export interface AlertDispatch {
  id: string;
  tradeId?: string;
  symbol: string;
  headline: string;
  telegramStatus: 'sent' | 'not_configured' | 'failed' | 'skipped';
  emailStatus: 'sent' | 'not_configured' | 'failed' | 'skipped';
  recipientCount: number;
  createdAt: number;
}

export type LiveChatStatus = 'LIVE' | 'ENDED';

export interface LiveChatSession {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  topic: string;
  durationMinutes: number;
  expiresAtMs: number;
  extensionCount: number;
  status: LiveChatStatus;
  createdAt: number;
  updatedAt: number;
}

export interface LiveChatMessage {
  id: string;
  sessionId: string;
  senderId: string;
  senderName: string;
  senderRole: 'OWNER' | 'TRADER';
  kind: 'MESSAGE' | 'SYSTEM';
  body: string;
  replyToAuthor?: string;
  replyToSnippet?: string;
  imageUrl?: string;
  createdAt: number;
}

export interface DeskAlertFeedItem {
  id: string;
  kind: 'TRADE' | 'UPDATE' | 'LIVE_QA' | 'POST' | 'ECONOMIC';
  title: string;
  detail: string;
  href: string;
  createdAt: number;
  read: boolean;
  symbol?: string;
}

export interface AlertPreferences {
  tradeAlerts: boolean;
  updateAlerts: boolean;
  liveQaAlerts: boolean;
  economicAlerts: boolean;
  symbols: string[];
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
}

export type CampaignCategory =
  | 'BROKER_RECOMMENDATION'
  | 'MOTIVATION'
  | 'MARKET_NOTE'
  | 'WEEKLY_RECAP';

export type CampaignFrequency = 'WEEKLY' | 'DAILY' | 'EVERY_N_DAYS';

export type CampaignExecutionMode = 'EXTERNAL_24_7' | 'APP_AUTO';

export interface ScheduledCampaign {
  id: string;
  authorId: string;
  name: string;
  category: CampaignCategory;
  enabled: boolean;
  executionMode: CampaignExecutionMode;
  frequency: CampaignFrequency;
  intervalDays: number;
  dayOfWeek: number; // 0 (Sun) - 6 (Sat)
  timeOfDay: string; // HH:MM (24h)
  timezone: string;
  nextIndex: number;
  nextRunAtMs: number;
  lastSentAtMs?: number;
  lastSentTitle?: string;
  totalSentCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface ScheduledCampaignMessage {
  id: string;
  campaignId: string;
  authorId: string;
  title: string;
  body: string;
  ctaLabel?: string;
  ctaUrl?: string;
  imageUrl?: string;
  sortOrder: number;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

