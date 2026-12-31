import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './firebase';
import { AlertTriangle, Radio } from 'lucide-react';
import { TopBar } from './components/TopBar';
import { HeroSection } from './components/HeroSection';
import type { TradeFilterTab } from './components/SharedTradesView';
import { formatRemainingCountdown } from './utils/time';
import { Footer } from './components/Footer';
import { AuthModal } from './components/AuthModal';
import { AlertPreferencesModal } from './components/AlertPreferencesModal';
import { SubscriberDashboard } from './components/SubscriberDashboard';
import type { StudioTab } from './components/OwnerStudioView';
import { INITIAL_SOCIALS } from './data/marketSeed';
import type { TelegramLinkedAccount } from './types/trading';
import {
  buildVipApprovalDispatchPayload,
  buildVipApprovalDocumentUpdate,
} from './utils/vipMembershipApproval';
import type { TradeAlertOutcomeHint } from './utils/telegramPreview';
import {
  buildOwnerCompletionDispatchExtra,
  isOwnerCompletion,
} from './utils/tradeCompletionClaim';
import {
  runOwnerCompletionTransaction,
  type CompletionTransaction,
} from './utils/ownerCompletionTransaction';
import {
  hasExplicitTradeClassification,
  isSafePublicSharedTradeProjection,
  maskVipTradeFieldsForPublic,
  VIP_LOCKED_TRADE_VALUE,
  VIP_MASKED_TRADE_NOTES,
} from './utils/sharedTradeVisibility';
import {
  getShareTradeNearTpSettings,
  runShareTradeIfPipSettingsValid,
} from './utils/shareTradePipValidation';

const ShareTradeModal = lazy(() =>
  import('./components/ShareTradeModal').then((m) => ({
    default: m.ShareTradeModal,
  }))
);
const OwnerStudioView = lazy(() =>
  import('./components/OwnerStudioView').then((m) => ({
    default: m.OwnerStudioView,
  }))
);
const OwnerChatExpiryAlert = lazy(() =>
  import('./components/OwnerChatExpiryAlert').then((m) => ({
    default: m.OwnerChatExpiryAlert,
  }))
);
import {
  AlertDispatch,
  AlertPreferences,
  AlertSubscriber,
  CampaignCategory,
  CampaignExecutionMode,
  CampaignFrequency,
  CommunityPost,
  DeskAlertFeedItem,
  EconomicEvent,
  EconomicEventTone,
  EventCurrency,
  JournalOutcome,
  LiveChatMessage,
  LiveChatSession,
  LiveChatStatus,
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
  TradeTimelineKind,
  TraderJournalEntry,
  UserProfile,
  VipInvite,
  VipMember,
  VipPayload,
  VipStatus,
} from './types/trading';
import {
  calculateLiveTradeMetrics,
  calculateTradePipsSummary,
  CloudinaryUploadPurpose,
  getDefaultSignalImage,
  isDefaultSignalImageUrl,
  uploadChartImageToStorage,
  uploadImageToCloudinary,
} from './utils/forexMath';
import { fetchAutoEconomicCalendar } from './utils/economicCalendar';
import { fetchLiveQuotes } from './utils/liveQuotes';
import { isLiveQuoteFresh } from './utils/quoteFreshness';
import {
  buildWeeklyRecapStatsBlock,
  computeNextRunAtMs,
} from './utils/scheduleMath';
import { playDeskNotificationTone } from './utils/soundAlert';
import {
  DEFAULT_ALERT_PREFERENCES,
  parseAlertPreferences,
  shouldDeliverDeskAlert,
} from './utils/alertPreferences';
import { disableBrowserPush, enableBrowserPush } from './utils/browserPush';
import {
  COLOR_MODE_STORAGE_KEY,
  readColorMode,
  writeColorMode,
} from './utils/colorMode';
import type { ColorMode } from './utils/colorMode';
import { mergeTradeTimelineEvents } from './utils/tradeTimeline';

const LiveChatView = lazy(() =>
  import('./components/LiveChatView').then((module) => ({
    default: module.LiveChatView,
  }))
);
const SharedTradesView = lazy(() =>
  import('./components/SharedTradesView').then((module) => ({
    default: module.SharedTradesView,
  }))
);
const BrokerRecommendationBanner = lazy(() =>
  import('./components/BrokerRecommendationBanner').then((module) => ({
    default: module.BrokerRecommendationBanner,
  }))
);
const SessionNewsStrip = lazy(() =>
  import('./components/SessionNewsStrip').then((module) => ({
    default: module.SessionNewsStrip,
  }))
);
const StrategySection = lazy(() =>
  import('./components/StrategySection').then((module) => ({
    default: module.StrategySection,
  }))
);
const SocialsView = lazy(() =>
  import('./components/SocialsView').then((module) => ({
    default: module.SocialsView,
  }))
);
const PerformanceView = lazy(() =>
  import('./components/PerformanceView').then((module) => ({
    default: module.PerformanceView,
  }))
);

const ADMIN_EMAIL = 'ma12mobright@gmail.com';

const VIP_MASKED_NOTES = VIP_MASKED_TRADE_NOTES;

function sanitizeHandle(raw: string, fallbackUid: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return cleaned.length >= 2 ? cleaned : `trader_${fallbackUid.slice(0, 6)}`;
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

function getBrowserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'signup'>('login');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<'public' | 'owner'>('public');
  const [viewTransitionDir, setViewTransitionDir] = useState<'forward' | 'back'>(
    'forward'
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [colorMode, setColorMode] = useState<ColorMode>(() => {
    const storage = getBrowserStorage();
    return storage ? readColorMode(storage) : 'dark';
  });
  const prevAdminRef = useRef(false);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('light', colorMode === 'light');
    root.classList.toggle('dark', colorMode === 'dark');
    root.style.colorScheme = colorMode;
  }, [colorMode]);

  useEffect(() => {
    const storage = getBrowserStorage();
    if (storage) writeColorMode(colorMode, storage);
  }, [colorMode]);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === COLOR_MODE_STORAGE_KEY) {
        const storage = getBrowserStorage();
        if (storage) setColorMode(readColorMode(storage));
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const handleToggleColorMode = useCallback(() => {
    setColorMode((mode) => (mode === 'dark' ? 'light' : 'dark'));
  }, []);

  const [firestoreTrades, setFirestoreTrades] = useState<SharedTrade[]>([]);
  const [vipPayloads, setVipPayloads] = useState<Record<string, VipPayload>>({});
  const [vipStatus, setVipStatus] = useState<VipStatus | null>(null);
  const [vipExpiresAtMs, setVipExpiresAtMs] = useState<number | null>(null);
  const [vipInviteLink, setVipInviteLink] = useState<string | null>(null);
  const [vipTelegramUsername, setVipTelegramUsername] = useState<string | null>(
    null
  );
  const [vipWelcomeSentAt, setVipWelcomeSentAt] = useState<number | null>(null);
  const [telegramBotUsername, setTelegramBotUsername] = useState<string | null>(
    null
  );
  const [telegramAccount, setTelegramAccount] =
    useState<TelegramLinkedAccount | null>(null);
  const [telegramLinkLoading, setTelegramLinkLoading] = useState(false);
  const [telegramLinkError, setTelegramLinkError] = useState<string | null>(
    null
  );
  const vipExpireSweepLockRef = useRef<Set<string>>(new Set());
  const vipExpireRetryAtRef = useRef<Map<string, number>>(new Map());
  const delayedWelcomeLockRef = useRef<Set<string>>(new Set());

  const [likedTradeIds, setLikedTradeIds] = useState<Set<string>>(new Set());
  const [firestoreChannels, setFirestoreChannels] = useState<SocialChannel[]>([]);
  const [followedChannelIds, setFollowedChannelIds] = useState<Set<string>>(
    new Set()
  );
  const [firestorePosts, setFirestorePosts] = useState<CommunityPost[]>([]);
  const [likedPostIds, setLikedPostIds] = useState<Set<string>>(new Set());
  const [firestoreEvents, setFirestoreEvents] = useState<EconomicEvent[]>([]);
  const [autoEvents, setAutoEvents] = useState<EconomicEvent[]>([]);
  const [calendarSyncMeta, setCalendarSyncMeta] = useState<{
    syncedAt: number;
    provider: string;
    loading: boolean;
  }>({
    syncedAt: 0,
    provider: 'Syncing live macro feed...',
    loading: true,
  });
  const [journalEntries, setJournalEntries] = useState<
    Record<string, TraderJournalEntry>
  >({});
  const [externalTradeFilter, setExternalTradeFilter] =
    useState<TradeFilterTab | null>(null);

  // Owner-only private collections
  const [ownerDrafts, setOwnerDrafts] = useState<OwnerDraft[]>([]);
  const [alertSubscribers, setAlertSubscribers] = useState<AlertSubscriber[]>([]);
  const [vipMembers, setVipMembers] = useState<VipMember[]>([]);
  const [vipInvites, setVipInvites] = useState<VipInvite[]>([]);
  const [alertDispatches, setAlertDispatches] = useState<AlertDispatch[]>([]);
  const [scheduledCampaigns, setScheduledCampaigns] = useState<ScheduledCampaign[]>([]);
  const [campaignMessages, setCampaignMessages] = useState<
    Record<string, ScheduledCampaignMessage[]>
  >({});
  const [alertConfigStatus, setAlertConfigStatus] =
    useState<TelegramAlertConfigStatus | null>(null);
  const [registeredUserCount, setRegisteredUserCount] = useState<number | null>(
    null
  );
  const [registeredUserCountLoading, setRegisteredUserCountLoading] =
    useState(false);
  const [macroAlertAdminStatus, setMacroAlertAdminStatus] =
    useState<MacroAlertAdminStatus | null>(null);
  const [macroAlertAdminLoading, setMacroAlertAdminLoading] = useState(false);
  const [liveTelegramStats, setLiveTelegramStats] = useState<{
    freeConfigured: boolean;
    freeMemberCount: number | null;
    freeTitle?: string | null;
    freeUsername?: string | null;
  } | null>(null);
  const [cloudinaryConfigured, setCloudinaryConfigured] = useState(false);
  const campaignDispatchLockRef = useRef<Set<string>>(new Set());
  const autoCampaignRetryRef = useRef<Record<string, number>>({});
  const lastCampaignTickCheckRef = useRef(0);

  const [liveQuotes, setLiveQuotes] = useState<Record<string, LiveMarketQuote>>(
    {}
  );
  const [publicTimelines, setPublicTimelines] = useState<
    Record<string, TradeTimelineEvent[]>
  >({});
  const [telegramReactionsMap, setTelegramReactionsMap] = useState<
    Record<
      string,
      {
        totalCount: number;
        summary: string;
        breakdown?: Array<{ emoji: string; count: number }>;
      }
    >
  >({});
  const [telegramReactionSyncMeta, setTelegramReactionSyncMeta] = useState<{
    configured: boolean;
    mode: string;
    lastPolledAt: number;
    error: string | null;
  } | null>(null);
  const syncedTgReactionSigRef = useRef<Record<string, string>>({});
  const firestoreTradesRef = useRef<SharedTrade[]>([]);
  firestoreTradesRef.current = firestoreTrades;
  const vipMembersRef = useRef<VipMember[]>([]);
  vipMembersRef.current = vipMembers;
  const isAdminRef = useRef(false);

  const [isShareOpen, setIsShareOpen] = useState(false);
  const [ownerStudioTab, setOwnerStudioTab] = useState<StudioTab>('trades');
  const [liveChatSessions, setLiveChatSessions] = useState<LiveChatSession[]>([]);
  const [selectedChatSessionId, setSelectedChatSessionId] = useState<
    string | null
  >(() => {
    const params = new URLSearchParams(window.location.search);
    const s = params.get('session')?.trim() || '';
    return /^[a-zA-Z0-9_-]{1,128}$/.test(s) ? s : null;
  });
  const [liveChatMessages, setLiveChatMessages] = useState<LiveChatMessage[]>([]);
  const expiryAlertedRef = useRef<Set<string>>(new Set());
  const deepLinkedRef = useRef(false);
  const prevChatMetaRef = useRef<
    Record<string, { status: LiveChatStatus; extensionCount: number }>
  >({});

  // N+1 read caches & live desk alert hydration refs
  const checkedTradeLikesRef = useRef<Set<string>>(new Set());
  const checkedPostLikesRef = useRef<Set<string>>(new Set());
  const tradesHydratedRef = useRef(false);
  const seenTradeStateRef = useRef<
    Record<
      string,
      { status: TradeStatus; partialPips?: number; resultPips?: number }
    >
  >({});
  const chatSessHydratedRef = useRef(false);
  const seenChatSessionIdsRef = useRef<Set<string>>(new Set());
  const chatMsgHydratedRef = useRef<string | null>(null);
  const seenChatMsgIdsRef = useRef<Set<string>>(new Set());
  const firedTriggerKeysRef = useRef<Set<string>>(new Set());

  const clearTradeLocalTriggerAlerts = useCallback((tradeId: string) => {
    const triggers = [
      'TP1_HIT',
      'TP2_HIT',
      'SL_HIT',
      'LIMIT_FILLED',
      'PROFIT_TARGET',
      'NEAR_TP1',
      'NEAR_TP2',
    ] as const;
    triggers.forEach((trig) => {
      firedTriggerKeysRef.current.delete(`${tradeId}:${trig}`);
    });
  }, []);

  const [soundAlertsEnabled, setSoundAlertsEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('fbm_sound_alerts') !== '0';
    } catch {
      return true;
    }
  });
  const [browserAlertsEnabled, setBrowserAlertsEnabled] = useState<boolean>(
    () =>
      typeof Notification !== 'undefined' && Notification.permission === 'granted'
  );
  const [deskAlerts, setDeskAlerts] = useState<DeskAlertFeedItem[]>([]);
  const [alertPreferences, setAlertPreferences] = useState<AlertPreferences>(
    DEFAULT_ALERT_PREFERENCES
  );
  const [alertPreferencesOpen, setAlertPreferencesOpen] = useState(false);
  const [alertPreferencesLoadError, setAlertPreferencesLoadError] = useState<
    string | null
  >(null);
  const [webPushConfigured, setWebPushConfigured] = useState(false);
  const [webPushSupported, setWebPushSupported] = useState(false);
  const [webPushSubscribed, setWebPushSubscribed] = useState(false);
  const [webPushBusy, setWebPushBusy] = useState(false);
  const [webPushError, setWebPushError] = useState<string | null>(null);
  const firedEconomicAlertIdsRef = useRef<Set<string>>(new Set());

  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  const pushDeskAlert = useCallback(
    (
      item: Omit<DeskAlertFeedItem, 'read'>,
      toneKind: 'alert' | 'chat' = 'alert'
    ) => {
      setDeskAlerts((prev) => [{ ...item, read: false }, ...prev].slice(0, 20));
      if (!shouldDeliverDeskAlert(item, alertPreferences)) return;
      if (soundAlertsEnabled) {
        playDeskNotificationTone(toneKind);
      }
      if (
        browserAlertsEnabled &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted' &&
        document.visibilityState !== 'visible'
      ) {
        try {
          new Notification(item.title, { body: item.detail });
        } catch {
          // Ignore browser notification errors in restricted contexts
        }
      }
    },
    [soundAlertsEnabled, browserAlertsEnabled, alertPreferences]
  );

  const handleToggleSoundAlerts = useCallback(() => {
    setSoundAlertsEnabled((prev) => {
      const next = !prev;
      if (next) {
        playDeskNotificationTone('alert');
      }
      try {
        window.localStorage.setItem('fbm_sound_alerts', next ? '1' : '0');
      } catch {
        // Ignore storage error
      }
      return next;
    });
  }, []);

  const handleRequestBrowserAlerts = useCallback(async () => {
    if (typeof Notification === 'undefined') {
      showToast('Browser notifications are not supported on this device.');
      return;
    }
    const inIframe =
      typeof window !== 'undefined' &&
      (() => {
        try {
          return window.self !== window.top;
        } catch {
          return true;
        }
      })();

    if (Notification.permission === 'granted') {
      setBrowserAlertsEnabled(true);
      try {
        new Notification('fbm forex alerts enabled', {
          body: 'You will receive desktop alerts for live price triggers, setups, and Live Q&A.',
        });
      } catch {
        // Ignore restricted notification construction
      }
      showToast('Desktop alerts are active for price triggers, setups, and Live Q&A.');
      return;
    }

    if (Notification.permission === 'denied') {
      setBrowserAlertsEnabled(false);
      showToast(
        inIframe
          ? 'Desktop alerts are blocked inside the preview iframe. Open the app URL in its own browser tab to allow OS notifications (Sound Chime & Tab Flashing work here).'
          : 'Notifications are blocked for this site. Click the site settings/lock icon next to the URL, set Notifications to Allow, and try again.'
      );
      return;
    }

    let perm: NotificationPermission = 'default';
    try {
      perm = await Notification.requestPermission();
    } catch {
      perm = Notification.permission;
    }
    setBrowserAlertsEnabled(perm === 'granted');
    if (perm === 'granted') {
      try {
        new Notification('fbm forex alerts enabled', {
          body: 'You will receive desktop alerts for live price triggers, setups, and Live Q&A.',
        });
      } catch {
        // Ignore
      }
      showToast('Desktop alerts enabled for price triggers, setups, and Live Q&A.');
    } else if (inIframe) {
      showToast(
        'Browser blocked notification prompt inside the preview iframe. Open the app URL directly in a browser tab to enable OS notifications (Sound Chime & Tab Flashing work here).'
      );
    } else {
      showToast(
        'Notifications were not allowed. Click the site settings/lock icon in your address bar to set Notifications to Allow.'
      );
    }
  }, [showToast]);

  const handleMarkAlertsRead = useCallback(() => {
    setDeskAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
  }, []);

  const handleSaveAlertPreferences = useCallback(
    async (preferences: AlertPreferences) => {
      if (!firebaseUser) throw new Error('Sign in before saving alert preferences.');
      const path = `userProfiles/${firebaseUser.uid}/alertPreferences/settings`;
      try {
        const safePreferences = {
          ...preferences,
          symbols: preferences.symbols.slice(0, 30),
        };
        await setDoc(doc(db, 'userProfiles', firebaseUser.uid, 'alertPreferences', 'settings'), {
          uid: firebaseUser.uid,
          tradeAlerts: safePreferences.tradeAlerts,
          updateAlerts: safePreferences.updateAlerts,
          liveQaAlerts: safePreferences.liveQaAlerts,
          economicAlerts: safePreferences.economicAlerts,
          symbolsCsv: safePreferences.symbols.join(','),
          quietHoursEnabled: safePreferences.quietHoursEnabled,
          quietHoursStart: safePreferences.quietHoursStart,
          quietHoursEnd: safePreferences.quietHoursEnd,
          updatedAt: serverTimestamp(),
        });
        setAlertPreferences(safePreferences);
        setAlertPreferencesLoadError(null);
        showToast('Alert preferences saved.');
      } catch (err) {
        let detail = err instanceof Error ? err.message : '';
        try {
          handleFirestoreError(err, OperationType.WRITE, path);
        } catch (loggedError) {
          if (loggedError instanceof Error) detail = loggedError.message;
        }
        throw new Error(
          detail.includes('Missing or insufficient permissions')
            ? 'Publish the updated Firestore rules before saving alert preferences.'
            : 'Unable to save alert preferences. Please try again.'
        );
      }
    },
    [firebaseUser, showToast]
  );

  const handleEnableWebPush = useCallback(async () => {
    if (!firebaseUser) throw new Error('Sign in before enabling background alerts.');
    setWebPushBusy(true);
    setWebPushError(null);
    try {
      await enableBrowserPush(firebaseUser);
      setWebPushSubscribed(true);
      showToast('Background alerts are enabled on this device.');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to enable background alerts.';
      setWebPushError(message);
      throw error;
    } finally {
      setWebPushBusy(false);
    }
  }, [firebaseUser, showToast]);

  const handleDisableWebPush = useCallback(async () => {
    if (!firebaseUser) throw new Error('Sign in before disabling background alerts.');
    setWebPushBusy(true);
    setWebPushError(null);
    try {
      await disableBrowserPush(firebaseUser);
      setWebPushSubscribed(false);
      showToast('Background alerts are disabled on this device.');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to disable background alerts.';
      setWebPushError(message);
      throw error;
    } finally {
      setWebPushBusy(false);
    }
  }, [firebaseUser, showToast]);

  useEffect(() => {
    setWebPushSupported(
      window.isSecureContext &&
        'Notification' in window &&
        'PushManager' in window &&
        'serviceWorker' in navigator
    );
    let active = true;
    if (!firebaseUser || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      setWebPushSubscribed(false);
      return () => {
        active = false;
      };
    }
    navigator.serviceWorker.ready
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => {
        if (active) setWebPushSubscribed(Boolean(subscription));
      })
      .catch(() => {
        if (active) setWebPushSubscribed(false);
      });
    return () => {
      active = false;
    };
  }, [firebaseUser]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5500);
    return () => clearTimeout(t);
  }, [toast]);

  const isAdmin = Boolean(
    firebaseUser?.emailVerified && firebaseUser.email === ADMIN_EMAIL
  );
  isAdminRef.current = isAdmin;

  // Automatically route owner into Owner Studio on admin sign-in, and force public view otherwise
  useEffect(() => {
    if (isAdmin && !prevAdminRef.current) {
      setViewMode('owner');
    } else if (!isAdmin) {
      setViewMode('public');
      setIsShareOpen(false);
    }
    prevAdminRef.current = isAdmin;
  }, [isAdmin]);

  const effectiveViewMode: 'public' | 'owner' = isAdmin ? viewMode : 'public';

  useEffect(() => {
    let cancelled = false;
    fetch('/api/media-config-status')
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (json: {
          cloudinaryConfigured?: boolean;
          webPushConfigured?: boolean;
        } | null) => {
          if (!cancelled && json && typeof json.cloudinaryConfigured === 'boolean') {
            setCloudinaryConfigured(json.cloudinaryConfigured);
          }
          if (!cancelled && typeof json?.webPushConfigured === 'boolean') {
            setWebPushConfigured(json.webPushConfigured);
          }
        }
      )
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (deepLinkedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const hasSessionParam = Boolean(params.get('session'));
    if (!hasSessionParam && window.location.hash !== '#live-chat') return;
    if (effectiveViewMode !== 'public') return;
    const el = document.getElementById('live-chat');
    if (el) {
      deepLinkedRef.current = true;
      setTimeout(() => {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
    }
  }, [effectiveViewMode, liveChatSessions.length]);

  // 1. Auth State Listener + Profile Provisioning
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setTelegramAccount(null);
      setTelegramLinkError(null);
      checkedTradeLikesRef.current.clear();
      checkedPostLikesRef.current.clear();
      if (!user) {
        setProfile(null);
        setAlertPreferences(DEFAULT_ALERT_PREFERENCES);
        setAlertPreferencesLoadError(null);
        setVipStatus(null);
        setVipExpiresAtMs(null);
        setVipPayloads({});
        setLikedTradeIds(new Set());
        setLikedPostIds(new Set());
        setFollowedChannelIds(new Set());
        setJournalEntries({});
        setOwnerDrafts([]);
        setAlertSubscribers([]);
        setVipMembers([]);
        setVipInvites([]);
        setAlertDispatches([]);
        setAlertConfigStatus(null);
        setIsShareOpen(false);
        setViewMode('public');
        setAuthReady(true);
        return;
      }

      const profilePath = `userProfiles/${user.uid}`;
      try {
        const snap = await getDoc(doc(db, 'userProfiles', user.uid));
        if (snap.exists()) {
          const data = snap.data();
          setProfile({
            uid: String(data.uid),
            displayName: String(data.displayName),
            traderHandle: String(data.traderHandle),
            photoUrl: typeof data.photoUrl === 'string' ? data.photoUrl : undefined,
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          });
          try {
            const preferencesSnap = await getDoc(
              doc(db, 'userProfiles', user.uid, 'alertPreferences', 'settings')
            );
            setAlertPreferences(
              preferencesSnap.exists()
                ? parseAlertPreferences(preferencesSnap.data())
                : DEFAULT_ALERT_PREFERENCES
            );
            setAlertPreferencesLoadError(null);
          } catch {
            setAlertPreferences(DEFAULT_ALERT_PREFERENCES);
            setAlertPreferencesLoadError(null);
          }
        } else {
          setAlertPreferences(DEFAULT_ALERT_PREFERENCES);
          setAlertPreferencesLoadError(null);
          const baseName = (
            user.displayName ||
            user.email?.split('@')[0] ||
            'Trader'
          ).slice(0, 60);
          const handle = sanitizeHandle(
            user.email?.split('@')[0] || baseName,
            user.uid
          );
          const batch = writeBatch(db);
          batch.set(doc(db, 'userProfiles', user.uid), {
            uid: user.uid,
            displayName: baseName,
            traderHandle: handle,
            ...(user.photoURL ? { photoUrl: user.photoURL.slice(0, 500) } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          if (user.email) {
            batch.set(doc(db, 'userProfiles', user.uid, 'private', 'info'), {
              uid: user.uid,
              email: user.email.slice(0, 160),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
          setProfile({
            uid: user.uid,
            displayName: baseName,
            traderHandle: handle,
            photoUrl: user.photoURL || undefined,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, profilePath);
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, []);

  useEffect(() => {
    let active = true;
    if (!firebaseUser) {
      setTelegramAccount(null);
      setTelegramLinkError(null);
      setTelegramLinkLoading(false);
      return () => {
        active = false;
      };
    }

    setTelegramAccount(null);
    setTelegramLinkError(null);
    setTelegramLinkLoading(true);
    void firebaseUser
      .getIdToken()
      .then((token) =>
        fetch('/api/telegram-auth', {
          headers: { Authorization: `Bearer ${token}` },
        })
      )
      .then(async (response) => {
        const result = (await response.json()) as {
          account?: TelegramLinkedAccount | null;
          error?: string;
        };
        if (!response.ok) {
          throw new Error(result.error || 'Unable to load Telegram connection.');
        }
        if (active) setTelegramAccount(result.account ?? null);
      })
      .catch((err) => {
        if (active) {
          setTelegramLinkError(
            err instanceof Error
              ? err.message
              : 'Unable to load Telegram connection.'
          );
        }
      })
      .finally(() => {
        if (active) setTelegramLinkLoading(false);
      });

    return () => {
      active = false;
    };
  }, [firebaseUser]);

  const isEffectiveVip = Boolean(
    vipStatus === 'APPROVED' &&
      (!vipExpiresAtMs || vipExpiresAtMs === 0 || nowMs < vipExpiresAtMs)
  );

  // 2. Public Real-Time Shared Trades Listener
  useEffect(() => {
    const path = 'sharedTrades';
    const hasVipDataAccess = isAdmin || isEffectiveVip;
    const publicQuery = query(
      collection(db, path),
      where('isVip', '==', false)
    );
    const vipPreviewQuery = query(
      collection(db, path),
      where('isVip', '==', true),
      where('entryPrice', '==', VIP_LOCKED_TRADE_VALUE),
      where('stopLoss', '==', VIP_LOCKED_TRADE_VALUE),
      where('tp1', '==', VIP_LOCKED_TRADE_VALUE),
      where('tp2', '==', VIP_LOCKED_TRADE_VALUE),
      where('notes', '==', VIP_MASKED_NOTES),
      where('snapshotUrl', '==', null),
      where('outcomeImageUrl', '==', null)
    );
    const subscriptions = hasVipDataAccess
      ? [
          {
            key: 'authorized',
            query: query(collection(db, path), orderBy('createdAt', 'desc')),
          },
        ]
      : [
          { key: 'public', query: publicQuery },
          { key: 'vipPreview', query: vipPreviewQuery },
        ];
    const docsBySource = new Map<
      string,
      Array<{ id: string; data: DocumentData }>
    >();
    const readySources = new Set<string>();

    const publishRows = () => {
      if (subscriptions.some(({ key }) => !readySources.has(key))) return;
      const docs = [...docsBySource.values()]
        .flat()
        .filter(({ data }) =>
          hasVipDataAccess
            ? hasExplicitTradeClassification(data.isVip)
            : isSafePublicSharedTradeProjection(data)
        )
        .sort(
          (a, b) =>
            toMillis(b.data.createdAt) - toMillis(a.data.createdAt)
        );
      const rows: SharedTrade[] = docs.map(({ id: documentId, data }) => {
        const isVip = data.isVip === true;
        return {
          id: String(data.id ?? documentId),
          authorId: String(data.authorId),
          authorName: String(data.authorName),
          symbol: String(data.symbol),
          side: data.side as OrderSide,
          orderType:
            data.orderType === 'LIMIT' ||
            data.orderType === 'MARKET' ||
            data.orderType === 'OFF'
              ? (data.orderType as OrderType)
              : undefined,
          timeframe: data.timeframe as Timeframe,
          entryPrice: String(data.entryPrice),
          stopLoss: String(data.stopLoss),
          tp1:
            typeof data.tp1 === 'string' && data.tp1.trim()
              ? data.tp1
              : undefined,
          tp2:
            typeof data.tp2 === 'string' && data.tp2.trim()
              ? data.tp2
              : undefined,
          riskPct: String(data.riskPct),
          status: data.status as TradeStatus,
          setupType: data.setupType as SetupType,
          notes: String(data.notes),
          snapshotUrl:
            typeof data.snapshotUrl === 'string' ? data.snapshotUrl : undefined,
          outcomeImageUrl:
            typeof data.outcomeImageUrl === 'string'
              ? data.outcomeImageUrl
              : undefined,
          isVip,
          isUnlocked: !isVip,
          likes: Number(data.likesCount ?? 0),
          copiedCount: Number(data.copiedCount ?? 0),
          resultPips:
            typeof data.resultPips === 'number' ? data.resultPips : undefined,
          partialPips:
            typeof data.partialPips === 'number' ? data.partialPips : undefined,
          timelineCount:
            typeof data.timelineCount === 'number'
              ? data.timelineCount
              : undefined,
          autoTriggerCycle:
            typeof data.autoTriggerCycle === 'number'
              ? data.autoTriggerCycle
              : undefined,
          autoTriggerAlerts: Boolean(data.autoTriggerAlerts),
          telegramTarget:
            data.telegramTarget === 'VIP_ONLY' ||
            data.telegramTarget === 'FREE_ONLY' ||
            data.telegramTarget === 'BOTH' ||
            data.telegramTarget === 'AUTO'
              ? (data.telegramTarget as TelegramTargetChannel)
              : undefined,
          autoProfitAlertEnabled: Boolean(data.autoProfitAlertEnabled),
          autoProfitPips:
            typeof data.autoProfitPips === 'number'
              ? data.autoProfitPips
              : undefined,
          autoProfitMoveSlBe: Boolean(data.autoProfitMoveSlBe),
          autoNearTp1Enabled: Boolean(data.autoNearTp1Enabled),
          autoNearTp2Enabled: Boolean(data.autoNearTp2Enabled),
          autoNearTpBufferPips:
            typeof data.autoNearTpBufferPips === 'number'
              ? data.autoNearTpBufferPips
              : undefined,
          telegramMessageRefs: Array.isArray(data.telegramMessageRefs)
            ? data.telegramMessageRefs
                .filter(
                  (item): item is string =>
                    typeof item === 'string' && /^(free|vip):\d{1,20}$/.test(item)
                )
                .slice(0, 10)
            : undefined,
          telegramReactionCount:
            typeof data.telegramReactionCount === 'number'
              ? data.telegramReactionCount
              : undefined,
          telegramReactionSummary:
            typeof data.telegramReactionSummary === 'string' &&
            data.telegramReactionSummary.trim()
              ? data.telegramReactionSummary
              : undefined,
          createdAt: toMillis(data.createdAt),
          updatedAt: toMillis(data.updatedAt),
        };
      });
      setFirestoreTrades(rows);

      if (!tradesHydratedRef.current) {
        tradesHydratedRef.current = true;
        rows.forEach((r) => {
          seenTradeStateRef.current[r.id] = {
            status: r.status,
            partialPips: r.partialPips,
            resultPips: r.resultPips,
          };
        });
      } else {
        rows.forEach((r) => {
          const prev = seenTradeStateRef.current[r.id];
          if (!prev) {
            seenTradeStateRef.current[r.id] = {
              status: r.status,
              partialPips: r.partialPips,
              resultPips: r.resultPips,
            };
            pushDeskAlert(
              {
                id: `trd_${r.id}_${Date.now()}`,
                kind: 'TRADE',
                symbol: r.symbol,
                title: `New ${r.isVip ? 'VIP ' : ''}${r.side} ${r.symbol}`,
                detail: r.isVip
                  ? `VIP ${r.timeframe} setup published on the desk.`
                  : `${r.timeframe} · Entry ${r.entryPrice} · SL ${r.stopLoss}`,
                href: '#trades',
                createdAt: Date.now(),
              },
              'alert'
            );
          } else if (
            prev.status !== r.status ||
            prev.partialPips !== r.partialPips ||
            prev.resultPips !== r.resultPips
          ) {
            seenTradeStateRef.current[r.id] = {
              status: r.status,
              partialPips: r.partialPips,
              resultPips: r.resultPips,
            };
            const statusLabel =
              r.status === 'IN_PROFIT'
                ? 'Running in Profit'
                : r.status === 'TP1_HIT'
                ? 'TP1 Secured'
                : r.status === 'CLOSED_WIN'
                ? 'Closed Win'
                : r.status === 'CLOSED_LOSS'
                ? 'Stopped Out'
                : 'Reopened Active';
            pushDeskAlert(
              {
                id: `upd_${r.id}_${Date.now()}`,
                kind: 'UPDATE',
                symbol: r.symbol,
                title: `${r.symbol} · ${statusLabel}`,
                detail: r.notes,
                href: '#trades',
                createdAt: Date.now(),
              },
              'alert'
            );
          }
        });
      }
    };

    const onSnapshotError = (source: string, err: Error) => {
      if (!readySources.has(source)) {
        docsBySource.set(source, []);
        readySources.add(source);
        publishRows();
      }
      handleFirestoreError(err, OperationType.LIST, path);
    };
    const unsubscribers = subscriptions.map(({ key, query: tradeQuery }) =>
      onSnapshot(
        tradeQuery,
        (snap) => {
          docsBySource.set(
            key,
            snap.docs.map((d) => ({ id: d.id, data: d.data() }))
          );
          readySources.add(key);
          publishRows();
        },
        (err) => onSnapshotError(key, err)
      )
    );

    return () => {
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [isAdmin, isEffectiveVip, pushDeskAlert]);

  // 3. Public Social Channels Listener
  useEffect(() => {
    const path = 'socialChannels';
    const unsub = onSnapshot(
      collection(db, path),
      (snap) => {
        const rows: SocialChannel[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            platform: data.platform as SocialPlatform,
            handle: String(data.handle),
            url: String(data.url),
            description: String(data.description),
            followers: Number(data.followers ?? 0),
            isFollowing: false,
            cadence: String(data.cadence),
          };
        });
        setFirestoreChannels(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );

    return () => unsub();
  }, []);

  // 4. Public Market Outlook Posts Listener
  useEffect(() => {
    const path = 'deskPosts';
    const q = query(collection(db, path), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const validOutlookTfs: OutlookTimeframe[] = ['5m', '15m', '30m', '1H', '4H', '1D', '1W'];
        const rows: CommunityPost[] = snap.docs.map((d) => {
          const data = d.data();
          const rawTf = typeof data.timeframe === 'string' ? data.timeframe : undefined;
          const timeframe =
            rawTf && validOutlookTfs.includes(rawTf as OutlookTimeframe)
              ? (rawTf as OutlookTimeframe)
              : undefined;
          return {
            id: String(data.id ?? d.id),
            authorId: String(data.authorId),
            channelPlatform: data.channelPlatform as SocialPlatform,
            symbol: String(data.symbol),
            timeframe,
            headline: typeof data.headline === 'string' ? data.headline : undefined,
            body: String(data.body),
            bias: data.bias as CommunityPost['bias'],
            imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : undefined,
            scheduledPublishAt:
              typeof data.scheduledPublishAt === 'number'
                ? data.scheduledPublishAt
                : undefined,
            isScheduled: Boolean(data.isScheduled),
            notifyTelegram: data.notifyTelegram !== false,
            telegramTarget: data.telegramTarget as TelegramTargetChannel | undefined,
            likes: Number(data.likesCount ?? 0),
            liked: false,
            timestamp: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        });
        setFirestorePosts(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );

    return () => unsub();
  }, []);

  // 4b. Public High-Impact Economic Calendar Listener
  useEffect(() => {
    const path = 'economicEvents';
    const q = query(collection(db, path), orderBy('scheduledAt', 'asc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: EconomicEvent[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            currency: data.currency as EventCurrency,
            impact: data.impact as 'HIGH' | 'MEDIUM',
            title: String(data.title),
            scheduledAt: String(data.scheduledAt),
            forecast:
              typeof data.forecast === 'string' ? data.forecast : undefined,
            previous:
              typeof data.previous === 'string' ? data.previous : undefined,
            actual:
              typeof data.actual === 'string' ? data.actual : undefined,
            actualTone:
              data.actualTone === 'BEAT' ||
              data.actualTone === 'MISS' ||
              data.actualTone === 'INLINE'
                ? (data.actualTone as EconomicEventTone)
                : undefined,
            pauseTrading: Boolean(data.pauseTrading),
            notifyTelegram: data.notifyTelegram !== false,
            includeWebsiteLink: data.includeWebsiteLink === true,
            updatedAt: toMillis(data.updatedAt),
            source: 'OWNER',
          };
        });
        setFirestoreEvents(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );

    return () => unsub();
  }, []);

  // 4c. Live Q&A Chat Sessions Listener + 1s Countdown Ticker
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const path = 'liveChatSessions';
    const q = query(collection(db, path), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: LiveChatSession[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            ownerId: String(data.ownerId),
            ownerName: String(data.ownerName),
            title: String(data.title),
            topic: String(data.topic),
            durationMinutes: Number(data.durationMinutes ?? 20),
            expiresAtMs: Number(data.expiresAtMs ?? Date.now()),
            extensionCount: Number(data.extensionCount ?? 0),
            status: (data.status as LiveChatStatus) ?? 'LIVE',
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        });
        setLiveChatSessions(rows);

        if (!chatSessHydratedRef.current) {
          chatSessHydratedRef.current = true;
          rows.forEach((s) => seenChatSessionIdsRef.current.add(s.id));
        } else {
          rows.forEach((s) => {
            if (!seenChatSessionIdsRef.current.has(s.id)) {
              seenChatSessionIdsRef.current.add(s.id);
              if (s.status === 'LIVE') {
                pushDeskAlert(
                  {
                    id: `qa_${s.id}`,
                    kind: 'LIVE_QA',
                    title: `Live Q&A Open: ${s.title}`,
                    detail: s.topic,
                    href: '#live-chat',
                    createdAt: Date.now(),
                  },
                  'alert'
                );
              }
            }
          });
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );

    return () => unsub();
  }, [pushDeskAlert]);

  const activeChatSession = useMemo(() => {
    if (liveChatSessions.length === 0) return null;
    return (
      liveChatSessions.find((s) => s.id === selectedChatSessionId) ??
      liveChatSessions.find((s) => s.status === 'LIVE') ??
      liveChatSessions[0]
    );
  }, [liveChatSessions, selectedChatSessionId]);

  useEffect(() => {
    if (!activeChatSession) {
      setLiveChatMessages([]);
      chatMsgHydratedRef.current = null;
      seenChatMsgIdsRef.current.clear();
      return;
    }

    const path = `liveChatSessions/${activeChatSession.id}/messages`;
    const q = query(collection(db, path), orderBy('createdAt', 'asc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: LiveChatMessage[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            sessionId: String(data.sessionId ?? activeChatSession.id),
            senderId: String(data.senderId),
            senderName: String(data.senderName),
            senderRole: (data.senderRole as 'OWNER' | 'TRADER') ?? 'TRADER',
            kind: (data.kind as 'MESSAGE' | 'SYSTEM') ?? 'MESSAGE',
            body: String(data.body),
            replyToAuthor:
              typeof data.replyToAuthor === 'string'
                ? data.replyToAuthor
                : undefined,
            replyToSnippet:
              typeof data.replyToSnippet === 'string'
                ? data.replyToSnippet
                : undefined,
            imageUrl:
              typeof data.imageUrl === 'string' ? data.imageUrl : undefined,
            createdAt: toMillis(data.createdAt),
          };
        });
        setLiveChatMessages(rows);

        if (chatMsgHydratedRef.current !== activeChatSession.id) {
          chatMsgHydratedRef.current = activeChatSession.id;
          seenChatMsgIdsRef.current = new Set(rows.map((r) => r.id));
        } else {
          rows.forEach((m) => {
            if (!seenChatMsgIdsRef.current.has(m.id)) {
              seenChatMsgIdsRef.current.add(m.id);
              if (m.senderId !== firebaseUser?.uid) {
                if (m.senderRole === 'OWNER' && m.kind === 'MESSAGE') {
                  pushDeskAlert(
                    {
                      id: `msg_${m.id}`,
                      kind: 'LIVE_QA',
                      title: `Owner reply in ${activeChatSession.title}`,
                      detail: m.body,
                      href: '#live-chat',
                      createdAt: Date.now(),
                    },
                    'chat'
                  );
                }
              }
            }
          });
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );

    return () => unsub();
  }, [activeChatSession, firebaseUser?.uid, soundAlertsEnabled, pushDeskAlert]);

  // Real-time alert notifications when timer expires, extends, or ends
  useEffect(() => {
    liveChatSessions.forEach((sess) => {
      const prev = prevChatMetaRef.current[sess.id];
      if (prev) {
        if (sess.extensionCount > prev.extensionCount && sess.status === 'LIVE') {
          showToast(
            `Live Q&A "${sess.title}" extended — chat is open again!`
          );
        } else if (prev.status === 'LIVE' && sess.status === 'ENDED') {
          showToast(`Live Q&A "${sess.title}" was ended by the owner.`);
        }
      }
      prevChatMetaRef.current[sess.id] = {
        status: sess.status,
        extensionCount: sess.extensionCount,
      };

      if (sess.status === 'LIVE' && nowMs >= sess.expiresAtMs) {
        const key = `${sess.id}_${sess.expiresAtMs}`;
        if (!expiryAlertedRef.current.has(key)) {
          expiryAlertedRef.current.add(key);
          showToast(
            isAdmin
              ? `Timer reached for "${sess.title}" — extend or end the chat group.`
              : `Timer reached for "${sess.title}" — waiting for owner to extend or end.`
          );
        }
      }
    });
  }, [liveChatSessions, nowMs, isAdmin, showToast]);

  // 5. Authenticated User Followed Channels + Single-Doc VIP Status Listener
  useEffect(() => {
    if (!authReady || !firebaseUser) {
      setVipStatus(null);
      setVipExpiresAtMs(null);
      setVipInviteLink(null);
      setVipTelegramUsername(null);
      setVipWelcomeSentAt(null);
      return;
    }

    const followsPath = `userProfiles/${firebaseUser.uid}/follows`;
    const unsubFollows = onSnapshot(
      query(
        collection(db, 'userProfiles', firebaseUser.uid, 'follows'),
        where('uid', '==', firebaseUser.uid)
      ),
      (snap) => {
        setFollowedChannelIds(new Set(snap.docs.map((d) => d.id)));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, followsPath);
      }
    );

    const vipPath = `vipMembers/${firebaseUser.uid}`;
    const unsubVip = onSnapshot(
      doc(db, 'vipMembers', firebaseUser.uid),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          setVipStatus(d.status as VipStatus);
          setVipExpiresAtMs(
            typeof d.expiresAtMs === 'number' ? d.expiresAtMs : null
          );
          setVipInviteLink(
            typeof d.telegramInviteLink === 'string' &&
              d.telegramInviteLink.trim()
              ? d.telegramInviteLink.trim()
              : null
          );
          setVipTelegramUsername(
            typeof d.telegramUsername === 'string' && d.telegramUsername.trim()
              ? d.telegramUsername.trim()
              : null
          );
          setVipWelcomeSentAt(
            typeof d.telegramWelcomeSentAt === 'number'
              ? d.telegramWelcomeSentAt
              : null
          );
        } else {
          setVipStatus(null);
          setVipExpiresAtMs(null);
          setVipInviteLink(null);
          setVipTelegramUsername(null);
          setVipWelcomeSentAt(null);
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, vipPath);
      }
    );

    const journalPath = `userProfiles/${firebaseUser.uid}/journal`;
    const unsubJournal = onSnapshot(
      query(
        collection(db, 'userProfiles', firebaseUser.uid, 'journal'),
        where('uid', '==', firebaseUser.uid)
      ),
      (snap) => {
        const map: Record<string, TraderJournalEntry> = {};
        snap.docs.forEach((d) => {
          const data = d.data();
          const tradeId = String(data.tradeId ?? d.id);
          map[tradeId] = {
            uid: String(data.uid),
            tradeId,
            symbol: String(data.symbol),
            side: data.side as OrderSide,
            timeframe: data.timeframe as Timeframe,
            bookmarked: Boolean(data.bookmarked),
            taken: Boolean(data.taken),
            outcome: (data.outcome as JournalOutcome) ?? 'OPEN',
            personalPips:
              typeof data.personalPips === 'number' ? data.personalPips : undefined,
            lotSize: typeof data.lotSize === 'string' ? data.lotSize : undefined,
            note: typeof data.note === 'string' ? data.note : undefined,
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        });
        setJournalEntries(map);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, journalPath);
      }
    );

    return () => {
      unsubFollows();
      unsubVip();
      unsubJournal();
    };
  }, [authReady, firebaseUser]);

  // 5a. Fetch VIP Payloads strictly for Owner or Active Approved VIP Members
  useEffect(() => {
    if (!authReady || !firebaseUser || (!isAdmin && !isEffectiveVip)) {
      setVipPayloads({});
      return;
    }

    const vipTrades = firestoreTrades.filter((t) => Boolean(t.isVip));
    if (vipTrades.length === 0) {
      setVipPayloads({});
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const entries = await Promise.all(
          vipTrades.map(async (t) => {
            const snap = await getDoc(doc(db, 'vipPayloads', t.id));
            if (!snap.exists()) return null;
            const d = snap.data();
            const payload: VipPayload = {
              id: String(d.id ?? t.id),
              tradeId: String(d.tradeId ?? t.id),
              entryPrice: String(d.entryPrice),
              stopLoss: String(d.stopLoss),
              tp1:
                typeof d.tp1 === 'string' && d.tp1.trim() ? d.tp1 : undefined,
              tp2:
                typeof d.tp2 === 'string' && d.tp2.trim() ? d.tp2 : undefined,
              notes: String(d.notes),
              snapshotUrl:
                typeof d.snapshotUrl === 'string' ? d.snapshotUrl : undefined,
              outcomeImageUrl:
                typeof d.outcomeImageUrl === 'string'
                  ? d.outcomeImageUrl
                  : undefined,
              timeline: Array.isArray(d.timeline)
                ? d.timeline
                    .filter(
                      (item): item is Record<string, unknown> =>
                        Boolean(item) && typeof item === 'object'
                    )
                    .map((item) => ({
                      id: String(item.id ?? ''),
                      tradeId: String(item.tradeId ?? t.id),
                      authorId: String(item.authorId ?? t.authorId),
                      kind: (item.kind as TradeTimelineKind) ?? 'PUBLISHED',
                      status: (item.status as TradeStatus) ?? t.status,
                      note: String(item.note ?? ''),
                      ...(typeof item.pips === 'number' ? { pips: item.pips } : {}),
                      ...(typeof item.partialPips === 'number'
                        ? { partialPips: item.partialPips }
                        : {}),
                      ...(typeof item.movedToBreakeven === 'boolean'
                        ? { movedToBreakeven: item.movedToBreakeven }
                        : {}),
                      ...(typeof item.imageUrl === 'string' && item.imageUrl
                        ? { imageUrl: item.imageUrl }
                        : {}),
                      createdAt: toMillis(item.createdAt),
                    }))
                : undefined,
              updatedAt: toMillis(d.updatedAt),
            };
            return payload;
          })
        );

        if (!cancelled) {
          const map: Record<string, VipPayload> = {};
          entries.forEach((p) => {
            if (p) map[p.tradeId] = p;
          });
          setVipPayloads(map);
        }
      } catch (err) {
        if (!cancelled) {
          handleFirestoreError(err, OperationType.GET, 'vipPayloads');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser, isAdmin, isEffectiveVip, firestoreTrades]);

  // 5c. Incrementally check which newly seen Firestore trades the user has liked (eliminates N+1)
  useEffect(() => {
    if (!authReady || !firebaseUser || firestoreTrades.length === 0) {
      if (!firebaseUser) setLikedTradeIds(new Set());
      return;
    }

    const unchecked = firestoreTrades.filter(
      (t) => !checkedTradeLikesRef.current.has(t.id)
    );
    if (unchecked.length === 0) return;

    let cancelled = false;
    (async () => {
      try {
        const checks = await Promise.all(
          unchecked.map(async (t) => {
            const snap = await getDoc(
              doc(db, 'sharedTrades', t.id, 'likes', firebaseUser.uid)
            );
            return { id: t.id, exists: snap.exists() };
          })
        );
        if (!cancelled) {
          checks.forEach((c) => checkedTradeLikesRef.current.add(c.id));
          setLikedTradeIds((prev) => {
            const next = new Set(prev);
            checks.forEach((c) => {
              if (c.exists) next.add(c.id);
              else next.delete(c.id);
            });
            return next;
          });
        }
      } catch (err) {
        if (!cancelled) {
          handleFirestoreError(err, OperationType.GET, 'sharedTrades/*/likes');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser, firestoreTrades]);

  // 5d. Incrementally check which newly seen Market Outlook posts the user has liked (eliminates N+1)
  useEffect(() => {
    if (!authReady || !firebaseUser || firestorePosts.length === 0) {
      if (!firebaseUser) setLikedPostIds(new Set());
      return;
    }

    const unchecked = firestorePosts.filter(
      (p) => !checkedPostLikesRef.current.has(p.id)
    );
    if (unchecked.length === 0) return;

    let cancelled = false;
    (async () => {
      try {
        const checks = await Promise.all(
          unchecked.map(async (p) => {
            const snap = await getDoc(
              doc(db, 'deskPosts', p.id, 'likes', firebaseUser.uid)
            );
            return { id: p.id, exists: snap.exists() };
          })
        );
        if (!cancelled) {
          checks.forEach((c) => checkedPostLikesRef.current.add(c.id));
          setLikedPostIds((prev) => {
            const next = new Set(prev);
            checks.forEach((c) => {
              if (c.exists) next.add(c.id);
              else next.delete(c.id);
            });
            return next;
          });
        }
      } catch (err) {
        if (!cancelled) {
          handleFirestoreError(err, OperationType.GET, 'deskPosts/*/likes');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser, firestorePosts]);

  // 6. Owner-Only Private Listeners (ownerDrafts, alertSubscribers, vipMembers, alertDispatches, backend config)
  useEffect(() => {
    if (!authReady || !isAdmin || !firebaseUser) {
      setOwnerDrafts([]);
      setAlertSubscribers([]);
      setVipMembers([]);
      setVipInvites([]);
      setAlertDispatches([]);
      setScheduledCampaigns([]);
      setCampaignMessages({});
      setAlertConfigStatus(null);
      return;
    }

    const draftsPath = 'ownerDrafts';
    const unsubDrafts = onSnapshot(
      query(collection(db, draftsPath), orderBy('updatedAt', 'desc')),
      (snap) => {
        const rows: OwnerDraft[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            authorId: String(data.authorId),
            symbol: String(data.symbol),
            side: data.side as OrderSide,
            orderType:
              data.orderType === 'LIMIT' ||
              data.orderType === 'MARKET' ||
              data.orderType === 'OFF'
                ? (data.orderType as OrderType)
                : undefined,
            timeframe: data.timeframe as Timeframe,
            entryPrice:
              typeof data.entryPrice === 'string' ? data.entryPrice : undefined,
            stopLoss: typeof data.stopLoss === 'string' ? data.stopLoss : undefined,
            tp1: typeof data.tp1 === 'string' ? data.tp1 : undefined,
            tp2: typeof data.tp2 === 'string' ? data.tp2 : undefined,
            riskPct: typeof data.riskPct === 'string' ? data.riskPct : undefined,
            setupType: data.setupType as SetupType,
            notes: String(data.notes),
            privateNote:
              typeof data.privateNote === 'string' ? data.privateNote : undefined,
            snapshotUrl:
              typeof data.snapshotUrl === 'string' ? data.snapshotUrl : undefined,
            outcomeImageUrl:
              typeof data.outcomeImageUrl === 'string'
                ? data.outcomeImageUrl
                : undefined,
            isVip: Boolean(data.isVip),
            telegramTarget:
              data.telegramTarget === 'VIP_ONLY' ||
              data.telegramTarget === 'FREE_ONLY' ||
              data.telegramTarget === 'BOTH' ||
              data.telegramTarget === 'AUTO'
                ? (data.telegramTarget as TelegramTargetChannel)
                : undefined,
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        });
        setOwnerDrafts(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, draftsPath);
      }
    );

    const subsPath = 'alertSubscribers';
    const unsubSubs = onSnapshot(
      query(collection(db, subsPath), orderBy('createdAt', 'desc')),
      (snap) => {
        const rows: AlertSubscriber[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            email: String(data.email),
            createdAt: toMillis(data.createdAt),
          };
        });
        setAlertSubscribers(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, subsPath);
      }
    );

    const vipPath = 'vipMembers';
    const unsubVips = onSnapshot(
      query(collection(db, vipPath), orderBy('createdAt', 'desc')),
      (snap) => {
        const rows: VipMember[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            uid: String(data.uid ?? d.id),
            email: String(data.email),
            displayName: String(data.displayName),
            traderHandle: String(data.traderHandle),
            status: data.status as VipStatus,
            requestNote:
              typeof data.requestNote === 'string' ? data.requestNote : undefined,
            renewalRequestedAt:
              data.renewalRequestedAt !== undefined
                ? toMillis(data.renewalRequestedAt)
                : undefined,
            expiresAtMs:
              typeof data.expiresAtMs === 'number' ? data.expiresAtMs : undefined,
            inviteCodeId:
              typeof data.inviteCodeId === 'string' ? data.inviteCodeId : undefined,
            telegramUsername:
              typeof data.telegramUsername === 'string'
                ? data.telegramUsername
                : undefined,
            telegramUserId:
              typeof data.telegramUserId === 'string'
                ? data.telegramUserId
                : undefined,
            telegramInviteLink:
              typeof data.telegramInviteLink === 'string'
                ? data.telegramInviteLink
                : undefined,
            telegramInviteLinkMode:
              data.telegramInviteLinkMode === 'JOIN_REQUEST'
                ? 'JOIN_REQUEST'
                : undefined,
            telegramWelcomeSentAt:
              typeof data.telegramWelcomeSentAt === 'number'
                ? data.telegramWelcomeSentAt
                : undefined,
            telegramRemovalStatus:
              data.telegramRemovalStatus === 'PENDING' ||
              data.telegramRemovalStatus === 'REMOVED' ||
              data.telegramRemovalStatus === 'FAILED'
                ? data.telegramRemovalStatus
                : undefined,
            telegramRemovalError:
              typeof data.telegramRemovalError === 'string'
                ? data.telegramRemovalError
                : undefined,
            telegramInviteRevoked:
              typeof data.telegramInviteRevoked === 'boolean'
                ? data.telegramInviteRevoked
                : undefined,
            telegramJoinRequestCleared:
              typeof data.telegramJoinRequestCleared === 'boolean'
                ? data.telegramJoinRequestCleared
                : undefined,
            telegramNotificationSent:
              typeof data.telegramNotificationSent === 'boolean'
                ? data.telegramNotificationSent
                : undefined,
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        });
        setVipMembers(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, vipPath);
      }
    );

    const invitesPath = 'vipInvites';
    const unsubInvites = onSnapshot(
      query(collection(db, invitesPath), orderBy('createdAt', 'desc')),
      (snap) => {
        const rows: VipInvite[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            code: String(data.code ?? d.id),
            durationDays: Number(data.durationDays ?? 30),
            expiresAtMs:
              typeof data.expiresAtMs === 'number' ? data.expiresAtMs : undefined,
            used: Boolean(data.used),
            usedByUid:
              typeof data.usedByUid === 'string' ? data.usedByUid : undefined,
            usedByHandle:
              typeof data.usedByHandle === 'string' ? data.usedByHandle : undefined,
            usedAt: data.usedAt ? toMillis(data.usedAt) : undefined,
            createdBy: String(data.createdBy),
            createdAt: toMillis(data.createdAt),
          };
        });
        setVipInvites(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, invitesPath);
      }
    );

    const dispatchesPath = 'alertDispatches';
    const unsubDispatches = onSnapshot(
      query(collection(db, dispatchesPath), orderBy('createdAt', 'desc')),
      (snap) => {
        const rows: AlertDispatch[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            tradeId: typeof data.tradeId === 'string' ? data.tradeId : undefined,
            symbol: String(data.symbol),
            headline: String(data.headline),
            telegramStatus: data.telegramStatus as AlertDispatch['telegramStatus'],
            emailStatus: data.emailStatus as AlertDispatch['emailStatus'],
            recipientCount: Number(data.recipientCount ?? 0),
            createdAt: toMillis(data.createdAt),
          };
        });
        setAlertDispatches(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, dispatchesPath);
      }
    );

    const campaignsPath = 'scheduledCampaigns';
    const unsubCampaigns = onSnapshot(
      query(
        collection(db, campaignsPath),
        orderBy('createdAt', 'desc'),
        limit(20)
      ),
      (snap) => {
        const rows: ScheduledCampaign[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            authorId: String(data.authorId),
            name: String(data.name ?? 'Scheduled Broadcast'),
            category:
              data.category === 'MOTIVATION' ||
              data.category === 'MARKET_NOTE' ||
              data.category === 'WEEKLY_RECAP'
                ? (data.category as CampaignCategory)
                : 'BROKER_RECOMMENDATION',
            enabled: Boolean(data.enabled),
            executionMode:
              data.executionMode === 'APP_AUTO' ? 'APP_AUTO' : 'EXTERNAL_24_7',
            frequency:
              data.frequency === 'DAILY' || data.frequency === 'EVERY_N_DAYS'
                ? (data.frequency as CampaignFrequency)
                : 'WEEKLY',
            intervalDays: Number(data.intervalDays ?? 7),
            dayOfWeek: Number(data.dayOfWeek ?? 0),
            timeOfDay: String(data.timeOfDay ?? '09:00'),
            timezone: String(data.timezone ?? 'UTC'),
            nextIndex: Number(data.nextIndex ?? 0),
            nextRunAtMs: Number(data.nextRunAtMs ?? 0),
            lastSentAtMs:
              typeof data.lastSentAtMs === 'number' ? data.lastSentAtMs : undefined,
            lastSentTitle:
              typeof data.lastSentTitle === 'string' ? data.lastSentTitle : undefined,
            totalSentCount: Number(data.totalSentCount ?? 0),
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        });
        setScheduledCampaigns(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, campaignsPath);
      }
    );

    let cancelled = false;
    (async () => {
      try {
        const token = await firebaseUser.getIdToken();
        const resp = await fetch('/api/alert-config-status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (resp.ok && !cancelled) {
          const json = (await resp.json()) as TelegramAlertConfigStatus;
          setAlertConfigStatus(json);
          if (typeof json.cloudinaryConfigured === 'boolean') {
            setCloudinaryConfigured(json.cloudinaryConfigured);
          }
        }
      } catch {
        // Non-blocking background check
      }
    })();

    return () => {
      cancelled = true;
      unsubDrafts();
      unsubSubs();
      unsubVips();
      unsubInvites();
      unsubDispatches();
      unsubCampaigns();
    };
  }, [authReady, isAdmin, firebaseUser]);

  const campaignIdsKey = useMemo(
    () =>
      scheduledCampaigns
        .map((c) => c.id)
        .sort()
        .join(','),
    [scheduledCampaigns]
  );

  // 6b. Owner-Only Listeners for Rotation Messages inside each Campaign
  useEffect(() => {
    if (!authReady || !isAdmin || !firebaseUser || !campaignIdsKey) {
      setCampaignMessages({});
      return;
    }
    const ids = campaignIdsKey.split(',').filter(Boolean);
    const unsubs = ids.map((cId) => {
      const msgPath = `scheduledCampaigns/${cId}/messages`;
      return onSnapshot(
        query(collection(db, msgPath), orderBy('sortOrder', 'asc'), limit(50)),
        (snap) => {
          const rows: ScheduledCampaignMessage[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: String(data.id ?? d.id),
              campaignId: String(data.campaignId ?? cId),
              authorId: String(data.authorId),
              title: String(data.title ?? ''),
              body: String(data.body ?? ''),
              ctaLabel: typeof data.ctaLabel === 'string' ? data.ctaLabel : undefined,
              ctaUrl: typeof data.ctaUrl === 'string' ? data.ctaUrl : undefined,
              imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : undefined,
              sortOrder: Number(data.sortOrder ?? 0),
              active: data.active !== false,
              createdAt: toMillis(data.createdAt),
              updatedAt: toMillis(data.updatedAt),
            };
          });
          setCampaignMessages((prev) => ({ ...prev, [cId]: rows }));
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, msgPath);
        }
      );
    });

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, isAdmin, firebaseUser, campaignIdsKey]);

  const hasTelegramTrackedTrades = useMemo(
    () => firestoreTrades.some((t) => (t.telegramMessageRefs?.length ?? 0) > 0),
    [firestoreTrades]
  );

  const dispatchTelegramPayloadRef = useRef<
    ((
      payload: Record<string, unknown>,
      logMeta: { tradeId?: string; symbol: string; fallbackHeadline: string },
      options?: { silentWhenUnconfigured?: boolean }
    ) => Promise<{
      formattedMessage: string | null;
      telegramStatus: AlertDispatch['telegramStatus'];
      vipTelegramStatus?: AlertDispatch['telegramStatus'];
      telegramEdited?: boolean;
      emailStatus: AlertDispatch['emailStatus'];
      telegramError?: string;
      vipTelegramError?: string;
      emailError?: string;
      telegramInviteLink?: string;
      telegramWelcomeDmSent?: boolean;
      telegramKicked?: boolean;
      resolvedTelegramUserId?: string;
    } | null>) | null
  >(null);

  const pullTelegramReactions = useCallback(async (force = false) => {
    try {
      const resp = await fetch(`/api/telegram-reactions${force ? '?refresh=1' : ''}`);
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        ok?: boolean;
        configured?: boolean;
        mode?: string;
        lastPolledAt?: number;
        error?: string | null;
        botUsername?: string | null;
        vipJoinedMembers?: Array<{
          userId: number;
          userChatId?: number;
          username?: string;
          inviteLink?: string;
          memberUid?: string;
          chatId: number | string;
          joinedAt: number;
          pendingJoinRequest?: boolean;
          welcomeDmSentAt?: number;
        }>;
        reactionsByRef?: Record<
          string,
          {
            totalCount: number;
            summary: string;
            breakdown?: Array<{ emoji: string; count: number }>;
          }
        >;
      };
      if (!data.ok) return;
      if (typeof data.botUsername === 'string' && data.botUsername.trim()) {
        setTelegramBotUsername(data.botUsername.trim().replace(/^@+/, ''));
      }
      setTelegramReactionSyncMeta({
        configured: Boolean(data.configured),
        mode: data.mode ?? 'polling',
        lastPolledAt: Number(data.lastPolledAt ?? 0),
        error: data.error ?? null,
      });
      if (data.reactionsByRef && typeof data.reactionsByRef === 'object') {
        setTelegramReactionsMap((prev) => {
          const next = { ...prev };
          for (const [refKey, val] of Object.entries(data.reactionsByRef!)) {
            if (val && typeof val.totalCount === 'number') {
              next[refKey] = {
                totalCount: val.totalCount,
                summary: typeof val.summary === 'string' ? val.summary : '',
                breakdown: Array.isArray(val.breakdown) ? val.breakdown : undefined,
              };
            }
          }
          return next;
        });
      }

      if (
        isAdminRef.current &&
        Array.isArray(data.vipJoinedMembers) &&
        data.vipJoinedMembers.length > 0
      ) {
        for (const rec of data.vipJoinedMembers) {
          if (!rec || typeof rec.userId !== 'number') continue;
          const tgIdStr = String(rec.userId);
          const cleanRecUsername =
            typeof rec.username === 'string'
              ? rec.username.trim().replace(/^@+/, '').toLowerCase()
              : '';
          const matchedMember = vipMembersRef.current.find((m) => {
            if (rec.memberUid && m.uid === rec.memberUid) return true;
            if (
              rec.inviteLink &&
              m.telegramInviteLink &&
              m.telegramInviteLink === rec.inviteLink
            ) {
              return true;
            }
            if (
              cleanRecUsername &&
              m.telegramUsername &&
              m.telegramUsername.trim().replace(/^@+/, '').toLowerCase() ===
                cleanRecUsername
            ) {
              return true;
            }
            return false;
          });
          if (matchedMember) {
            const isLinkedTelegramAccount =
              Boolean(matchedMember.telegramUserId) &&
              matchedMember.telegramUserId === tgIdStr;
            const needsServerDmSync =
              isLinkedTelegramAccount &&
              typeof rec.welcomeDmSentAt === 'number' &&
              rec.welcomeDmSentAt > 0 &&
              !matchedMember.telegramWelcomeSentAt;

            if (
              needsServerDmSync ||
              (isLinkedTelegramAccount &&
                !matchedMember.telegramUsername &&
                cleanRecUsername)
            ) {
              void updateDoc(doc(db, 'vipMembers', matchedMember.uid), {
                ...(needsServerDmSync
                  ? { telegramWelcomeSentAt: rec.welcomeDmSentAt }
                  : {}),
                ...(!matchedMember.telegramUsername && cleanRecUsername
                  ? { telegramUsername: `@${cleanRecUsername}`.slice(0, 60) }
                  : {}),
                updatedAt: serverTimestamp(),
              }).catch((err) => {
                handleFirestoreError(
                  err,
                  OperationType.UPDATE,
                  `vipMembers/${matchedMember.uid}`
                );
              });
            }

            const isExpiredMember = Boolean(
              matchedMember.status === 'EXPIRED' ||
                (matchedMember.status === 'APPROVED' &&
                  matchedMember.expiresAtMs &&
                  matchedMember.expiresAtMs > 0 &&
                  Date.now() >= matchedMember.expiresAtMs)
            );
            const isStillActiveVip =
              matchedMember.status === 'APPROVED' && !isExpiredMember;

            const shouldApproveJoinReq =
              isStillActiveVip &&
              isLinkedTelegramAccount &&
              Boolean(rec.pendingJoinRequest);
            const shouldSendDelayedDm =
              isStillActiveVip &&
              isLinkedTelegramAccount &&
              !matchedMember.telegramWelcomeSentAt &&
              !rec.welcomeDmSentAt;
            const actionLockKey = shouldApproveJoinReq
              ? `${matchedMember.uid}:${tgIdStr}:join_${rec.joinedAt}`
              : `${matchedMember.uid}:${tgIdStr}:welcome`;

            if (
              (shouldApproveJoinReq || shouldSendDelayedDm) &&
              !delayedWelcomeLockRef.current.has(actionLockKey) &&
              dispatchTelegramPayloadRef.current
            ) {
              delayedWelcomeLockRef.current.add(actionLockKey);
              const daysLeft =
                matchedMember.expiresAtMs && matchedMember.expiresAtMs > 0
                  ? Math.max(
                      1,
                      Math.ceil(
                        (matchedMember.expiresAtMs - Date.now()) / 86_400_000
                      )
                    )
                  : 0;
              void dispatchTelegramPayloadRef
                .current(
                  {
                    alertType: 'VIP_APPROVED',
                    memberUid: matchedMember.uid,
                    displayName:
                      matchedMember.displayName ||
                      matchedMember.traderHandle ||
                      'VIP Member',
                    email: matchedMember.email,
                    telegramUsername:
                      matchedMember.telegramUsername ||
                      (cleanRecUsername ? `@${cleanRecUsername}` : undefined),
                    telegramUserId: tgIdStr,
                    telegramInviteLink: matchedMember.telegramInviteLink,
                    reuseInviteLink:
                      !shouldApproveJoinReq &&
                      Boolean(matchedMember.telegramInviteLink),
                    approveJoinRequest: shouldApproveJoinReq,
                    durationDays: daysLeft,
                    expiresAtMs: matchedMember.expiresAtMs ?? 0,
                    targetChannel: 'VIP_ONLY',
                  },
                  {
                    symbol: 'VIP',
                    fallbackHeadline: shouldApproveJoinReq
                      ? `VIP Auto-Added: ${matchedMember.displayName}`
                      : `VIP Welcome DM: ${matchedMember.displayName}`,
                  },
                  { silentWhenUnconfigured: true }
                )
                .then((res) => {
                  if (res?.telegramWelcomeDmSent && !matchedMember.telegramWelcomeSentAt) {
                    return updateDoc(doc(db, 'vipMembers', matchedMember.uid), {
                      telegramWelcomeSentAt: Date.now(),
                      ...(res.telegramInviteLink && !matchedMember.telegramInviteLink
                        ? {
                            telegramInviteLink: res.telegramInviteLink.slice(0, 200),
                            telegramInviteLinkMode: 'JOIN_REQUEST',
                          }
                        : {}),
                      updatedAt: serverTimestamp(),
                    });
                  }
                  return undefined;
                })
                .catch(() => {
                  delayedWelcomeLockRef.current.delete(actionLockKey);
                });
            } else if (
              (matchedMember.status === 'REVOKED' || isExpiredMember) &&
              isLinkedTelegramAccount &&
              rec.pendingJoinRequest &&
              dispatchTelegramPayloadRef.current
            ) {
              const declineLockKey = `${matchedMember.uid}:${tgIdStr}:decline_${rec.joinedAt}`;
              if (!delayedWelcomeLockRef.current.has(declineLockKey)) {
                delayedWelcomeLockRef.current.add(declineLockKey);
                void dispatchTelegramPayloadRef
                  .current(
                    {
                      alertType: isExpiredMember ? 'VIP_EXPIRED' : 'VIP_REVOKE',
                      memberUid: matchedMember.uid,
                      displayName:
                        matchedMember.displayName ||
                        matchedMember.traderHandle ||
                        'VIP Member',
                      email: matchedMember.email,
                      telegramUsername:
                        matchedMember.telegramUsername ||
                        (cleanRecUsername ? `@${cleanRecUsername}` : undefined),
                      telegramUserId: tgIdStr,
                      telegramInviteLink: matchedMember.telegramInviteLink,
                      declineJoinRequest: true,
                      durationDays: 0,
                      expiresAtMs: matchedMember.expiresAtMs ?? Date.now(),
                      targetChannel: 'VIP_ONLY',
                    },
                    {
                      symbol: 'VIP',
                      fallbackHeadline: `VIP Join Declined: ${matchedMember.displayName}`,
                    },
                    { silentWhenUnconfigured: true }
                  )
                  .catch(() => {
                    delayedWelcomeLockRef.current.delete(declineLockKey);
                  });
              }
            }
          }
        }
      }
    } catch {
      // Non-blocking Telegram reaction sync
    }
  }, []);

  const needsUserVipBotSync = Boolean(
    firebaseUser && !isAdmin && isEffectiveVip && !vipWelcomeSentAt
  );

  useEffect(() => {
    if (!hasTelegramTrackedTrades && !isAdmin && !firebaseUser) return;
    if (
      typeof document === 'undefined' ||
      document.visibilityState === 'visible'
    ) {
      void pullTelegramReactions(needsUserVipBotSync);
    }
    if (!hasTelegramTrackedTrades && !isAdmin && !needsUserVipBotSync) return;
    const timer = setInterval(
      () => {
        if (
          typeof document !== 'undefined' &&
          document.visibilityState === 'hidden'
        ) {
          return;
        }
        void pullTelegramReactions(needsUserVipBotSync);
      },
      needsUserVipBotSync ? 14_000 : 22_000
    );
    return () => clearInterval(timer);
  }, [
    hasTelegramTrackedTrades,
    isAdmin,
    firebaseUser,
    needsUserVipBotSync,
    pullTelegramReactions,
  ]);

  // Resolve Firestore trades with VIP payloads and live Telegram reactions
  const resolvedFirestoreTrades = useMemo(() => {
    const canUnlock = isAdmin || isEffectiveVip;
    return firestoreTrades.map((t) => {
      const refs = t.telegramMessageRefs ?? [];
      let matchedRefs = 0;
      let liveTotal = 0;
      const emojiTotals: Record<string, number> = {};
      for (const ref of refs) {
        const entry = telegramReactionsMap[ref];
        if (!entry) continue;
        matchedRefs += 1;
        liveTotal += entry.totalCount;
        if (Array.isArray(entry.breakdown) && entry.breakdown.length > 0) {
          for (const item of entry.breakdown) {
            if (item.emoji && item.count > 0) {
              emojiTotals[item.emoji] = (emojiTotals[item.emoji] ?? 0) + item.count;
            }
          }
        } else if (entry.summary) {
          for (const part of entry.summary.split(' · ')) {
            const spaceIdx = part.lastIndexOf(' ');
            if (spaceIdx > 0) {
              const em = part.slice(0, spaceIdx).trim();
              const cnt = parseInt(part.slice(spaceIdx + 1), 10);
              if (em && Number.isFinite(cnt) && cnt > 0) {
                emojiTotals[em] = (emojiTotals[em] ?? 0) + cnt;
              }
            }
          }
        }
      }

      const liveSummary = Object.entries(emojiTotals)
        .filter(([, cnt]) => cnt > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([em, cnt]) => `${em} ${cnt}`)
        .join(' · ')
        .slice(0, 120);

      const tgFields =
        matchedRefs > 0
          ? {
              telegramReactionCount: liveTotal,
              telegramReactionSummary: liveSummary || undefined,
            }
          : {};

      if (!t.isVip) {
        return { ...t, ...tgFields, isUnlocked: true, liked: likedTradeIds.has(t.id) };
      }
      const payload = vipPayloads[t.id];
      if (canUnlock && payload) {
        return {
          ...t,
          ...tgFields,
          entryPrice: payload.entryPrice,
          stopLoss: payload.stopLoss,
          tp1: payload.tp1,
          tp2: payload.tp2,
          notes: payload.notes,
          snapshotUrl: payload.snapshotUrl ?? t.snapshotUrl,
          outcomeImageUrl: payload.outcomeImageUrl ?? t.outcomeImageUrl,
          isUnlocked: true,
          liked: likedTradeIds.has(t.id),
        };
      }
      return {
        ...t,
        ...tgFields,
        ...maskVipTradeFieldsForPublic(t),
        isUnlocked: false,
        liked: likedTradeIds.has(t.id),
      };
    });
  }, [firestoreTrades, vipPayloads, isAdmin, isEffectiveVip, likedTradeIds, telegramReactionsMap]);

  // Live Telegram reactions are dynamically merged into resolvedFirestoreTrades
  // avoiding runaway Firestore updateDoc loops that cause emoji reactions to flicker.

  const displayedTrades = resolvedFirestoreTrades;



  const activeQuoteSymbolsKey = useMemo(() => {
    const syms = Array.from(
      new Set(
        displayedTrades
          .filter(
            (t) =>
              !(t.isVip && !t.isUnlocked) &&
              (t.status === 'ACTIVE' ||
                t.status === 'IN_PROFIT' ||
                t.status === 'TP1_HIT')
          )
          .map((t) => t.symbol.trim().toUpperCase())
      )
    ).sort();
    return syms.join(',');
  }, [displayedTrades]);

  useEffect(() => {
    if (!activeQuoteSymbolsKey) {
      setLiveQuotes({});
      return;
    }
    const symbolList = activeQuoteSymbolsKey.split(',').filter(Boolean);
    let cancelled = false;

    const pull = async () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      try {
        const res = await fetchLiveQuotes(symbolList);
        if (!cancelled && res.quotes) {
          setLiveQuotes((prev) => ({ ...prev, ...res.quotes }));
        }
      } catch {
        // Non-blocking background quote refresh
      }
    };

    void pull();
    const timer = setInterval(pull, 12_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void pull();
      }
    };
    const onFocus = () => {
      void pull();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
    };
  }, [activeQuoteSymbolsKey]);

  const tradeTimelines = useMemo(() => {
    const combined: Record<string, TradeTimelineEvent[]> = {
      ...publicTimelines,
    };
    Object.entries(vipPayloads).forEach(([tradeId, payload]) => {
      combined[tradeId] = mergeTradeTimelineEvents(
        publicTimelines[tradeId],
        payload.timeline,
        isAdmin || isEffectiveVip
      );
    });
    return combined;
  }, [publicTimelines, vipPayloads, isAdmin, isEffectiveVip]);

  const subscribePublicTradeTimeline = useCallback((tradeId: string) => {
    const path = `sharedTrades/${tradeId}/timeline`;
    const q = query(collection(db, 'sharedTrades', tradeId, 'timeline'), orderBy('createdAt', 'asc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: TradeTimelineEvent[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            tradeId: String(data.tradeId ?? tradeId),
            authorId: String(data.authorId ?? ''),
            kind: (data.kind as TradeTimelineKind) ?? 'PUBLISHED',
            status: (data.status as TradeStatus) ?? 'ACTIVE',
            note: String(data.note ?? ''),
            pips: typeof data.pips === 'number' ? data.pips : undefined,
            partialPips:
              typeof data.partialPips === 'number' ? data.partialPips : undefined,
            movedToBreakeven:
              typeof data.movedToBreakeven === 'boolean'
                ? data.movedToBreakeven
                : undefined,
            imageUrl:
              typeof data.imageUrl === 'string' ? data.imageUrl : undefined,
            createdAt: toMillis(data.createdAt),
          };
        });
        setPublicTimelines((prev) => ({ ...prev, [tradeId]: rows }));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const resp = await fetch('/api/telegram-stats');
        if (resp.ok && !cancelled) {
          const json = (await resp.json()) as {
            freeConfigured: boolean;
            freeMemberCount: number | null;
            freeTitle?: string | null;
            freeUsername?: string | null;
          };
          setLiveTelegramStats(json);
        }
      } catch {
        // Non-blocking public stats check
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const displayedChannels = useMemo(() => {
    const base =
      firestoreChannels.length > 0 ? firestoreChannels : INITIAL_SOCIALS;
    return base.map((ch) => {
      const liveTgCount =
        ch.platform === 'Telegram' &&
        typeof liveTelegramStats?.freeMemberCount === 'number'
          ? liveTelegramStats.freeMemberCount
          : ch.followers;
      return {
        ...ch,
        followers: liveTgCount,
        isFollowing: followedChannelIds.has(ch.id),
      };
    });
  }, [firestoreChannels, followedChannelIds, liveTelegramStats]);

  const displayedPosts = useMemo(() => {
    return firestorePosts.map((p) => ({
      ...p,
      liked: likedPostIds.has(p.id),
    }));
  }, [firestorePosts, likedPostIds]);

  const refreshEconomicCalendar = useCallback(async (force = false) => {
    setCalendarSyncMeta((prev) => ({ ...prev, loading: true }));
    try {
      const res = await fetchAutoEconomicCalendar(force);
      setAutoEvents(
        res.events.map((ev) => ({
          ...ev,
          source: 'AUTO',
        }))
      );
      setCalendarSyncMeta({
        syncedAt: res.syncedAt,
        provider: res.provider,
        loading: false,
      });
    } catch {
      setCalendarSyncMeta((prev) => ({
        ...prev,
        provider: prev.syncedAt > 0 ? prev.provider : 'Manual Calendar',
        loading: false,
      }));
    }
  }, []);

  useEffect(() => {
    let lastPull = 0;
    const runPull = (force = false) => {
      if (
        !force &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      const now = Date.now();
      if (!force && now - lastPull < 60_000) return;
      lastPull = now;
      void refreshEconomicCalendar(force);
    };

    runPull(false);
    const interval = setInterval(() => runPull(false), 3 * 60_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        runPull(false);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [refreshEconomicCalendar]);

  const displayedEvents = useMemo(() => {
    const ownerById = new Map<string, EconomicEvent>();
    firestoreEvents.forEach((ev) => ownerById.set(ev.id, ev));

    const matchedOwnerIds = new Set<string>();
    const normalizeTitle = (s: string) =>
      s.toLowerCase().replace(/[^a-z0-9]/g, '');

    const mergedAuto: EconomicEvent[] = autoEvents.map((autoEv) => {
      let ownerMatch = ownerById.get(autoEv.id);
      if (!ownerMatch) {
        const autoMs = new Date(autoEv.scheduledAt).getTime();
        const autoKey = normalizeTitle(autoEv.title);
        ownerMatch = firestoreEvents.find((fe) => {
          if (fe.currency !== autoEv.currency) return false;
          const feMs = new Date(fe.scheduledAt).getTime();
          if (Math.abs(feMs - autoMs) > 35 * 60_000) return false;
          return normalizeTitle(fe.title) === autoKey;
        });
      }
      if (!ownerMatch) return autoEv;
      matchedOwnerIds.add(ownerMatch.id);
      return {
        ...autoEv,
        ...ownerMatch,
        actual: autoEv.actual ?? ownerMatch.actual,
        actualTone: autoEv.actualTone ?? ownerMatch.actualTone,
        forecast: autoEv.forecast || ownerMatch.forecast,
        previous: autoEv.previous || ownerMatch.previous,
        reference: autoEv.reference,
        pauseTrading: ownerMatch.pauseTrading,
        source: ownerMatch.source ?? 'OWNER',
      };
    });

    const manualOnly = firestoreEvents.filter(
      (ev) => !matchedOwnerIds.has(ev.id)
    );

    return [...mergedAuto, ...manualOnly].sort((a, b) =>
      a.scheduledAt.localeCompare(b.scheduledAt)
    );
  }, [autoEvents, firestoreEvents]);

  useEffect(() => {
    const checkUpcomingEvents = () => {
      const now = Date.now();
      displayedEvents.forEach((event) => {
        const scheduledAt = new Date(event.scheduledAt).getTime();
        if (
          event.impact !== 'HIGH' ||
          event.actual ||
          !Number.isFinite(scheduledAt) ||
          scheduledAt <= now ||
          scheduledAt - now > 15 * 60_000 ||
          firedEconomicAlertIdsRef.current.has(event.id)
        ) {
          return;
        }

        firedEconomicAlertIdsRef.current.add(event.id);
        pushDeskAlert({
          id: `economic_${event.id}`,
          kind: 'ECONOMIC',
          symbol: event.currency,
          title: `High-impact event soon: ${event.currency}`,
          detail: `${event.title} is scheduled in 15 minutes or less.`,
          href: '#top',
          createdAt: now,
        });
      });
    };

    checkUpcomingEvents();
    const interval = setInterval(checkUpcomingEvents, 30_000);
    return () => clearInterval(interval);
  }, [displayedEvents, pushDeskAlert]);

  const handleOpenAuth = (mode: 'login' | 'signup') => {
    setAuthError(null);
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      setAuthModalOpen(false);
      if (cred.user.emailVerified && cred.user.email === ADMIN_EMAIL) {
        showToast('Signed in with Owner Authority');
      } else {
        showToast('Signed in to fbm forex');
      }
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      const isTelegram =
        typeof navigator !== 'undefined' &&
        /telegram/i.test(navigator.userAgent || '');
      if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `This domain (${window.location.hostname}) is not yet authorized in Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          isTelegram
            ? 'Telegram blocked the sign-in window. Tap the top menu (⋮ or ↗) and select "Open in Safari" or "Open in Chrome".'
            : 'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.'
        );
      } else if (code === 'auth/popup-closed-by-user' && isTelegram) {
        setAuthError(
          'Google blocks sign-in inside Telegram\'s in-app browser. Tap the top menu (⋮ or ↗) and choose "Open in Safari" or "Open in Chrome".'
        );
      } else {
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Google sign-in could not be completed.'
        );
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setIsShareOpen(false);
    setViewMode('public');
    showToast('Signed out');
  };

  const handleUpdateHandle = async (
    displayName: string,
    traderHandle: string
  ) => {
    if (!firebaseUser) return;
    const path = `userProfiles/${firebaseUser.uid}`;
    try {
      await updateDoc(doc(db, 'userProfiles', firebaseUser.uid), {
        displayName: displayName.slice(0, 60),
        traderHandle: traderHandle.slice(0, 40),
        updatedAt: serverTimestamp(),
      });
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              displayName,
              traderHandle,
              updatedAt: Date.now(),
            }
          : prev
      );
      showToast('Profile updated');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleRequestVipAccess = async () => {
    if (!firebaseUser || !profile) {
      handleOpenAuth('signup');
      return;
    }
    if (!telegramAccount) {
      showToast('Connect your Telegram account before requesting VIP access.');
      handleOpenAuth('login');
      return;
    }
    if (!firebaseUser.emailVerified || !firebaseUser.email) {
      showToast('A verified email account is required to request VIP access.');
      return;
    }
    const isRenewalRequest =
      vipStatus === 'REVOKED' ||
      vipStatus === 'EXPIRED' ||
      (vipStatus === 'APPROVED' &&
        Boolean(vipExpiresAtMs && vipExpiresAtMs > 0 && nowMs >= vipExpiresAtMs));
    if (vipStatus !== null && !isRenewalRequest) {
      showToast(
        vipStatus === 'PENDING'
          ? 'Your VIP request is already awaiting owner review.'
          : isEffectiveVip
          ? 'Your VIP membership is already active.'
          : 'Your VIP renewal request cannot be submitted yet.'
      );
      return;
    }

    const path = `vipMembers/${firebaseUser.uid}`;
    try {
      if (isRenewalRequest) {
        await updateDoc(doc(db, 'vipMembers', firebaseUser.uid), {
          renewalRequestedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        showToast('VIP renewal request sent to the owner for approval.');
        return;
      }

      await setDoc(doc(db, 'vipMembers', firebaseUser.uid), {
        uid: firebaseUser.uid,
        email: firebaseUser.email.slice(0, 160),
        displayName: profile.displayName.slice(0, 60),
        traderHandle: profile.traderHandle.slice(0, 40),
        telegramUserId: telegramAccount.telegramUserId,
        ...(telegramAccount.username
          ? { telegramUsername: `@${telegramAccount.username}`.slice(0, 60) }
          : {}),
        status: 'PENDING',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast('VIP access request sent to the fbm forex owner.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleRedeemVipCode = async (rawCode: string) => {
    if (!firebaseUser || !profile) {
      handleOpenAuth('signup');
      throw new Error('Sign in with Google first to redeem a VIP invite code.');
    }
    if (!telegramAccount) {
      throw new Error('Connect your Telegram account before redeeming a VIP code.');
    }
    if (!firebaseUser.emailVerified || !firebaseUser.email) {
      throw new Error('A verified email account is required to redeem a VIP code.');
    }

    const cleanCode = rawCode.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{4,32}$/.test(cleanCode)) {
      throw new Error('Enter a valid invite code.');
    }

    const inviteRef = doc(db, 'vipInvites', cleanCode);
    const inviteSnap = await getDoc(inviteRef);
    if (!inviteSnap.exists()) {
      throw new Error('VIP invite code not found.');
    }
    const inv = inviteSnap.data();
    if (inv.used) {
      throw new Error('This VIP invite code has already been redeemed.');
    }
    if (
      typeof inv.expiresAtMs === 'number' &&
      inv.expiresAtMs > 0 &&
      Date.now() >= inv.expiresAtMs
    ) {
      throw new Error('This VIP invite code has expired.');
    }

    const durationDays = Number(inv.durationDays ?? 30);
    const expiresAtMs =
      durationDays === 0
        ? 0
        : Date.now() + durationDays * 86_400_000 - 15_000;

    const vipRef = doc(db, 'vipMembers', firebaseUser.uid);
    const existingVipSnap = await getDoc(vipRef);
    const batch = writeBatch(db);
    batch.update(inviteRef, {
      used: true,
      usedByUid: firebaseUser.uid,
      usedByHandle: profile.traderHandle.slice(0, 40),
      usedAt: serverTimestamp(),
    });
    if (existingVipSnap.exists()) {
      batch.update(vipRef, {
        email: firebaseUser.email.slice(0, 160),
        displayName: profile.displayName.slice(0, 60),
        traderHandle: profile.traderHandle.slice(0, 40),
        status: 'APPROVED',
        expiresAtMs,
        inviteCodeId: cleanCode,
        telegramUserId: telegramAccount.telegramUserId,
        ...(telegramAccount.username
          ? { telegramUsername: `@${telegramAccount.username}`.slice(0, 60) }
          : { telegramUsername: deleteField() }),
        telegramInviteLink: deleteField(),
        telegramInviteLinkMode: deleteField(),
        telegramWelcomeSentAt: deleteField(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(vipRef, {
        uid: firebaseUser.uid,
        email: firebaseUser.email.slice(0, 160),
        displayName: profile.displayName.slice(0, 60),
        traderHandle: profile.traderHandle.slice(0, 40),
        status: 'APPROVED',
        expiresAtMs,
        inviteCodeId: cleanCode,
        telegramUserId: telegramAccount.telegramUserId,
        ...(telegramAccount.username
          ? { telegramUsername: `@${telegramAccount.username}`.slice(0, 60) }
          : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    showToast('VIP invite code redeemed! VIP setups unlocked.');
  };

  const handleOpenShareModal = () => {
    if (!isAdmin) return;
    setIsShareOpen(true);
  };

  const dispatchTelegramPayload = useCallback(
    async (
      payload: Record<string, unknown>,
      logMeta: { tradeId?: string; symbol: string; fallbackHeadline: string },
      options?: {
        silentWhenUnconfigured?: boolean;
        suppressOutcomeToast?: boolean;
      }
    ): Promise<{
      formattedMessage: string | null;
      telegramStatus: AlertDispatch['telegramStatus'];
      vipTelegramStatus?: AlertDispatch['telegramStatus'];
      telegramEdited?: boolean;
      emailStatus: AlertDispatch['emailStatus'];
      telegramError?: string;
      vipTelegramError?: string;
      emailError?: string;
      telegramInviteLink?: string;
      telegramWelcomeDmSent?: boolean;
      telegramKicked?: boolean;
      resolvedTelegramUserId?: string;
      websiteRevoked?: boolean;
      telegramRemoved?: boolean;
      telegramRemovalStatus?: VipMember['telegramRemovalStatus'];
      telegramInviteRevoked?: boolean;
      telegramJoinRequestCleared?: boolean;
      telegramNotificationSent?: boolean;
      telegramRevocationResultSaved?: boolean;
      telegramRevocationResultError?: string;
      telegramNotificationError?: string;
      telegramRetryable?: boolean;
    } | null> => {
      if (!firebaseUser || !isAdmin) return null;

      try {
        const token = await firebaseUser.getIdToken();
        const resp = await fetch('/api/dispatch-alerts', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            ...payload,
            siteUrl: window.location.origin,
          }),
        });

        const rawText = await resp.text();
        let data: {
          ok?: boolean;
          headline?: string;
          formattedMessage?: string;
          telegramConfigured?: boolean;
          vipTelegramConfigured?: boolean;
          emailConfigured?: boolean;
          telegramStatus?: AlertDispatch['telegramStatus'];
          vipTelegramStatus?: AlertDispatch['telegramStatus'];
          emailStatus?: AlertDispatch['emailStatus'];
          telegramError?: string;
          vipTelegramError?: string;
          emailError?: string;
          recipientCount?: number;
          telegramMessageRefs?: string[];
          telegramEdited?: boolean;
          telegramInviteLink?: string;
          telegramWelcomeDmSent?: boolean;
          telegramKicked?: boolean;
          resolvedTelegramUserId?: string;
          websiteRevoked?: boolean;
          telegramRemoved?: boolean;
          telegramRemovalStatus?: VipMember['telegramRemovalStatus'];
          telegramInviteRevoked?: boolean;
          telegramJoinRequestCleared?: boolean;
          telegramNotificationSent?: boolean;
          telegramRevocationResultSaved?: boolean;
          telegramRevocationResultError?: string;
          telegramNotificationError?: string;
          telegramRetryable?: boolean;
          telegramOriginalMessageRefsPersisted?: boolean;
          webPushStatus?: 'sent' | 'partial' | 'not_configured' | 'failed' | 'skipped';
          webPushSentCount?: number;
          webPushFailedCount?: number;
          error?: string;
        } = {};
        if (rawText.trim()) {
          try {
            data = JSON.parse(rawText) as typeof data;
          } catch {
            showToast(
              `Telegram server error (${resp.status}): ${rawText.slice(0, 120)}`
            );
            return null;
          }
        }

        if (!resp.ok || !data.ok) {
          showToast(
            data.error ||
              `Failed to dispatch Telegram alert (HTTP ${resp.status}).`
          );
          return null;
        }

        if (
          typeof data.telegramConfigured === 'boolean' &&
          typeof data.emailConfigured === 'boolean'
        ) {
          setAlertConfigStatus((prev) => ({
            ...prev,
            telegramConfigured: Boolean(data.telegramConfigured),
            vipTelegramConfigured:
              typeof data.vipTelegramConfigured === 'boolean'
                ? data.vipTelegramConfigured
                : prev?.vipTelegramConfigured,
            emailConfigured: Boolean(data.emailConfigured),
            cloudinaryConfigured: prev?.cloudinaryConfigured ?? cloudinaryConfigured,
          }));
        }

        if (
          logMeta.tradeId &&
          Array.isArray(data.telegramMessageRefs) &&
          data.telegramMessageRefs.length > 0
        ) {
          const validNewRefs = data.telegramMessageRefs.filter(
            (r): r is string =>
              typeof r === 'string' && /^(free|vip):\d{1,20}$/.test(r)
          );
          if (validNewRefs.length > 0) {
            const existingRefs =
              firestoreTradesRef.current.find((t) => t.id === logMeta.tradeId)
                ?.telegramMessageRefs ?? [];
            const mergedRefs = Array.from(
              new Set([...existingRefs, ...validNewRefs])
            ).slice(-10);
            try {
              await updateDoc(doc(db, 'sharedTrades', logMeta.tradeId), {
                telegramMessageRefs: mergedRefs,
                updatedAt: serverTimestamp(),
              });
            } catch (linkErr) {
              console.error(
                'Unable to persist Telegram trade message references:',
                linkErr
              );
              showToast(
                'Telegram message references could not be saved to this trade.'
              );
            }
          }
        }

        if (data.telegramOriginalMessageRefsPersisted === false) {
          console.error(
            `Original Telegram setup reference persistence failed for trade ${logMeta.tradeId ?? 'unknown'}.`
          );
          showToast(
            'Telegram setup was sent, but its original message reference could not be saved. Automatic replies are paused.'
          );
        }

        const telegramStatus = data.telegramStatus ?? 'not_configured';
        const vipTelegramStatus = data.vipTelegramStatus;
        const emailStatus = data.emailStatus ?? 'skipped';

        const dispatchId = `dsp_${Date.now()}_${firebaseUser.uid.slice(0, 6)}`;
        const cleanSymbol = (logMeta.symbol.trim() || 'FBM').slice(0, 20);
        const safeSymbol = cleanSymbol.length >= 2 ? cleanSymbol : 'FBM';
        const rawHeadline = (data.headline || logMeta.fallbackHeadline).trim();
        const safeHeadline = (rawHeadline.length >= 2 ? rawHeadline : 'Telegram alert').slice(
          0,
          160
        );

        const loggedTelegramStatus: AlertDispatch['telegramStatus'] =
          telegramStatus === 'sent' || vipTelegramStatus === 'sent'
            ? 'sent'
            : telegramStatus;

        if (payload.alertType !== 'VIP_REVOKE') {
          await setDoc(doc(db, 'alertDispatches', dispatchId), {
            id: dispatchId,
            ...(logMeta.tradeId
              ? { tradeId: logMeta.tradeId.slice(0, 128) }
              : {}),
            symbol: safeSymbol,
            headline: safeHeadline,
            telegramStatus: loggedTelegramStatus,
            emailStatus,
            recipientCount: Number(data.recipientCount ?? 0),
            createdAt: serverTimestamp(),
          });
        }

        if (!options?.suppressOutcomeToast) {
          if (telegramStatus === 'sent' && vipTelegramStatus === 'sent') {
            showToast(
              data.telegramEdited
                ? `Updated existing VIP & Free Telegram post: ${safeHeadline}`
                : `Sent to VIP & Free Telegram: ${safeHeadline}`
            );
          } else if (vipTelegramStatus === 'sent') {
            showToast(
              data.telegramEdited
                ? `Updated existing VIP Telegram post: ${safeHeadline}`
                : `Sent to VIP Telegram: ${safeHeadline}`
            );
          } else if (telegramStatus === 'sent') {
            showToast(
              data.telegramEdited
                ? `Updated existing Telegram post: ${safeHeadline}`
                : `Telegram alert sent: ${safeHeadline}`
            );
          } else if (data.vipTelegramError || data.telegramError) {
            showToast(`Telegram error: ${data.vipTelegramError || data.telegramError}`);
          } else if (!options?.silentWhenUnconfigured) {
            showToast(
              'Add TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID in AI Studio Secrets for auto-alerts.'
            );
          }
        }

        if (data.webPushStatus === 'failed' || data.webPushStatus === 'partial') {
          showToast(
            `Telegram dispatch completed, but background alerts were ${data.webPushStatus}. Check integration health and retry if needed.`
          );
        }

        return {
          formattedMessage: data.formattedMessage ?? null,
          telegramStatus,
          vipTelegramStatus,
          telegramEdited: data.telegramEdited,
          emailStatus,
          telegramError: data.telegramError,
          vipTelegramError: data.vipTelegramError,
          emailError: data.emailError,
          telegramInviteLink: data.telegramInviteLink,
          telegramWelcomeDmSent: data.telegramWelcomeDmSent,
          telegramKicked: data.telegramKicked,
          resolvedTelegramUserId: data.resolvedTelegramUserId,
          websiteRevoked: data.websiteRevoked,
          telegramRemoved: data.telegramRemoved,
          telegramRemovalStatus: data.telegramRemovalStatus,
          telegramInviteRevoked: data.telegramInviteRevoked,
          telegramJoinRequestCleared: data.telegramJoinRequestCleared,
          telegramNotificationSent: data.telegramNotificationSent,
          telegramRevocationResultSaved: data.telegramRevocationResultSaved,
          telegramRevocationResultError: data.telegramRevocationResultError,
          telegramNotificationError: data.telegramNotificationError,
          telegramRetryable: data.telegramRetryable,
        };
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Unable to reach Telegram alert server.'
        );
        return null;
      }
    },
    [firebaseUser, isAdmin, cloudinaryConfigured, showToast]
  );
  dispatchTelegramPayloadRef.current = dispatchTelegramPayload;

  const dispatchTradeAlertResult = useCallback(
    async (
      trade: SharedTrade,
      eventKind:
        | 'NEW_TRADE'
        | 'TRADE_UPDATE'
        | 'OUTCOME_UPDATE'
        | 'LIMIT_FILLED'
        | 'NEAR_TP1'
        | 'NEAR_TP2' = 'NEW_TRADE',
      silentWhenUnconfigured = false,
      includeLinks = false,
      movedToBreakeven = false,
      targetChannel?: TelegramTargetChannel,
      extra?: {
        floatingPips?: number;
        nearTpRemainingPips?: number;
        editExistingMessage?: boolean;
        outcomeHint?: TradeAlertOutcomeHint;
        schedulerEventId?: string;
      }
    ) => {
      const effectiveTarget: TelegramTargetChannel =
        targetChannel ?? trade.telegramTarget ?? 'AUTO';
      return dispatchTelegramPayload(
        {
          alertType: 'TRADE',
          tradeId: trade.id,
          eventKind,
          symbol: trade.symbol,
          side: trade.side,
          orderType: trade.orderType ?? 'OFF',
          timeframe: trade.timeframe,
          status: trade.status,
          entryPrice: trade.entryPrice,
          stopLoss: trade.stopLoss,
          tp1: trade.tp1,
          tp2: trade.tp2,
          riskPct: trade.riskPct,
          notes: trade.notes,
          snapshotUrl: isDefaultSignalImageUrl(trade.snapshotUrl)
            ? getDefaultSignalImage(trade.side, trade.symbol, trade.orderType ?? 'OFF')
            : trade.snapshotUrl,
          ...(trade.outcomeImageUrl
            ? { outcomeImageUrl: trade.outcomeImageUrl }
            : {}),
          movedToBreakeven,
          includeLinks,
          isVip: Boolean(trade.isVip),
          targetChannel: effectiveTarget,
          resultPips: trade.resultPips,
          partialPips: trade.partialPips,
          ...(extra?.floatingPips !== undefined
            ? { floatingPips: extra.floatingPips }
            : {}),
          ...(extra?.nearTpRemainingPips !== undefined
            ? { nearTpRemainingPips: extra.nearTpRemainingPips }
            : {}),
          ...(extra?.outcomeHint ? { outcomeHint: extra.outcomeHint } : {}),
          ...(extra?.schedulerEventId
            ? { schedulerEventId: extra.schedulerEventId }
            : {}),
          ...(extra?.editExistingMessage && trade.telegramMessageRefs?.length
            ? {
                editExistingMessage: true,
                existingMessageRefs: trade.telegramMessageRefs,
              }
            : {}),
        },
        {
          tradeId: trade.id,
          symbol: trade.symbol,
          fallbackHeadline: `${trade.side} ${trade.symbol}`,
        },
        { silentWhenUnconfigured }
      );
    },
    [dispatchTelegramPayload]
  );

  const handleBroadcastTradeAlert = useCallback(
    async (
      trade: SharedTrade,
      eventKind:
        | 'NEW_TRADE'
        | 'TRADE_UPDATE'
        | 'OUTCOME_UPDATE'
        | 'LIMIT_FILLED'
        | 'NEAR_TP1'
        | 'NEAR_TP2' = 'NEW_TRADE',
      silentWhenUnconfigured = false,
      includeLinks = false,
      movedToBreakeven = false,
      targetChannel?: TelegramTargetChannel,
      extra?: {
        floatingPips?: number;
        nearTpRemainingPips?: number;
        editExistingMessage?: boolean;
        outcomeHint?: TradeAlertOutcomeHint;
      }
    ): Promise<string | null> => {
      const res = await dispatchTradeAlertResult(
        trade,
        eventKind,
        silentWhenUnconfigured,
        includeLinks,
        movedToBreakeven,
        targetChannel,
        extra
      );
      return res?.formattedMessage ?? null;
    },
    [dispatchTradeAlertResult]
  );

  const handleBroadcastRecap = useCallback(
    async (input: {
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
    }): Promise<string | null> => {
      const res = await dispatchTelegramPayload(
        {
          alertType: 'RECAP',
          ...input,
        },
        {
          symbol: 'RECAP',
          fallbackHeadline: `${input.periodLabel} Recap: ${
            input.netPips >= 0 ? '+' : ''
          }${input.netPips.toFixed(1)} pips`,
        },
        { silentWhenUnconfigured: false }
      );
      return res?.formattedMessage ?? null;
    },
    [dispatchTelegramPayload]
  );

  const handleRefreshAlertStatus = useCallback(async () => {
    if (!firebaseUser || !isAdmin) return;
    try {
      const token = await firebaseUser.getIdToken();
      const resp = await fetch('/api/alert-config-status?refresh=1', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const json = (await resp.json()) as TelegramAlertConfigStatus;
        setAlertConfigStatus(json);
        if (typeof json.cloudinaryConfigured === 'boolean') {
          setCloudinaryConfigured(json.cloudinaryConfigured);
        }
        if (typeof json.freeMemberCount === 'number') {
          setLiveTelegramStats((prev) => ({
            freeConfigured: json.telegramConfigured,
            freeMemberCount: json.freeMemberCount ?? null,
            freeTitle: json.freeChatTitle ?? prev?.freeTitle,
            freeUsername: prev?.freeUsername ?? null,
          }));
        }
        const freeCountText =
          typeof json.freeMemberCount === 'number'
            ? ` (${json.freeMemberCount.toLocaleString()} subs)`
            : '';
        const vipCountText =
          typeof json.vipMemberCount === 'number'
            ? ` (${json.vipMemberCount.toLocaleString()} subs)`
            : '';
        showToast(
          `Free TG: ${json.telegramConfigured ? 'Connected' : 'Add Secrets'}${freeCountText} · VIP TG: ${
            json.vipTelegramConfigured ? 'Connected' : 'Optional'
          }${vipCountText}`
        );
      } else {
        const errText = await resp.text();
        let errMsg = `Alert status check failed (HTTP ${resp.status})`;
        try {
          const parsed = JSON.parse(errText) as { error?: string };
          if (parsed?.error) errMsg = parsed.error;
        } catch {
          // Keep HTTP status message
        }
        showToast(errMsg);
      }
    } catch {
      showToast('Unable to check Telegram alert configuration status.');
    }
  }, [firebaseUser, isAdmin, showToast]);

  const handleRefreshRegisteredUserCount = useCallback(async () => {
    if (!firebaseUser || !isAdmin) return;
    setRegisteredUserCountLoading(true);
    try {
      const token = await firebaseUser.getIdToken();
      const response = await fetch(
        '/api/alert-config-status?registeredUsers=1',
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const responseBody = await response.text();
      let payload: { registeredUsers?: unknown; error?: unknown };
      try {
        payload = JSON.parse(responseBody) as typeof payload;
      } catch {
        throw new Error('The server returned an invalid Registered Users response.');
      }
      if (!response.ok) {
        throw new Error(
          typeof payload.error === 'string'
            ? payload.error
            : `Registered Users request failed (HTTP ${response.status}).`
        );
      }
      if (
        typeof payload.registeredUsers !== 'number' ||
        !Number.isSafeInteger(payload.registeredUsers) ||
        payload.registeredUsers < 0
      ) {
        throw new Error('The server returned an invalid Registered Users count.');
      }
      setRegisteredUserCount(payload.registeredUsers);
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : 'Unable to load Registered Users count.'
      );
    } finally {
      setRegisteredUserCountLoading(false);
    }
  }, [firebaseUser, isAdmin, showToast]);

  useEffect(() => {
    if (!isAdmin) {
      setRegisteredUserCount(null);
      setRegisteredUserCountLoading(false);
      return;
    }
    if (effectiveViewMode === 'owner') {
      void handleRefreshRegisteredUserCount();
    }
  }, [effectiveViewMode, handleRefreshRegisteredUserCount, isAdmin]);

  const requestMacroAlertAdmin = useCallback(
    async (
      body?: Record<string, unknown>
    ): Promise<
      MacroAlertAdminStatus & {
        manualSend?: { attempted: number; sent: number };
      }
    > => {
      if (!firebaseUser || !isAdmin) {
        throw new Error('Owner authorization is required for macro alert settings.');
      }
      const token = await firebaseUser.getIdToken();
      const response = await fetch('/api/dispatch-alerts?macro=admin', {
        method: body ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const raw = await response.text();
      let payload: MacroAlertAdminStatus & {
        error?: string;
        manualSend?: { attempted: number; sent: number };
      };
      try {
        payload = JSON.parse(raw) as MacroAlertAdminStatus & { error?: string };
      } catch {
        throw new Error(`Macro alert request failed (HTTP ${response.status}).`);
      }
      if (!response.ok) {
        throw new Error(payload.error || `Macro alert request failed (HTTP ${response.status}).`);
      }
      setMacroAlertAdminStatus(payload);
      return payload;
    },
    [firebaseUser, isAdmin]
  );

  const handleRefreshMacroAlertAdmin = useCallback(async () => {
    if (!firebaseUser || !isAdmin) return;
    setMacroAlertAdminLoading(true);
    try {
      await requestMacroAlertAdmin();
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : 'Unable to load macro alert status.'
      );
    } finally {
      setMacroAlertAdminLoading(false);
    }
  }, [firebaseUser, isAdmin, requestMacroAlertAdmin, showToast]);

  const handleSaveMacroAlertSettings = useCallback(
    async (settings: MacroAlertSettings) => {
      setMacroAlertAdminLoading(true);
      try {
        await requestMacroAlertAdmin({ action: 'save_settings', settings });
        showToast('Macro alert settings saved.');
      } catch (error) {
        showToast(
          error instanceof Error
            ? error.message
            : 'Unable to save macro alert settings.'
        );
        throw error;
      } finally {
        setMacroAlertAdminLoading(false);
      }
    },
    [requestMacroAlertAdmin, showToast]
  );

  const handleRetryMacroAlertDelivery = useCallback(
    async (eventId: string, destination: MacroAlertDestination) => {
      setMacroAlertAdminLoading(true);
      try {
        const status = await requestMacroAlertAdmin({
          action: 'retry_delivery',
          eventId,
          destination,
        });
        const delivery = status.deliveries.find(
          (item) =>
            item.eventId === eventId && item.destination === destination
        );
        showToast(
          delivery?.status === 'SENT'
            ? `Macro alert delivered to ${destination}.`
            : `Macro alert retry status: ${delivery?.status || 'unknown'}.`
        );
      } catch (error) {
        showToast(
          error instanceof Error
            ? error.message
            : 'Unable to retry macro alert delivery.'
        );
        throw error;
      } finally {
        setMacroAlertAdminLoading(false);
      }
    },
    [requestMacroAlertAdmin, showToast]
  );

  const handleSendMacroAlertNow = useCallback(
    async (eventId: string) => {
      setMacroAlertAdminLoading(true);
      try {
        const response = await requestMacroAlertAdmin({
          action: 'manual_send',
          eventId,
        });
        const sent = response.manualSend?.sent ?? 0;
        showToast(
          sent > 0
            ? `Manual macro alert sent to ${sent} destination${sent === 1 ? '' : 's'}. Automatic setting unchanged.`
            : 'No new alert was sent. Check delivery status; completed or uncertain sends are not duplicated.'
        );
      } catch (error) {
        showToast(
          error instanceof Error
            ? error.message
            : 'Unable to send this macro alert.'
        );
        throw error;
      } finally {
        setMacroAlertAdminLoading(false);
      }
    },
    [requestMacroAlertAdmin, showToast]
  );

  useEffect(() => {
    if (!firebaseUser || !isAdmin) {
      setMacroAlertAdminStatus(null);
      return;
    }
    void handleRefreshMacroAlertAdmin();
  }, [firebaseUser, isAdmin, handleRefreshMacroAlertAdmin]);

  const handleSetupTelegramWebhook = useCallback(
    async (action: 'SET_WEBHOOK' | 'DELETE_WEBHOOK' = 'SET_WEBHOOK') => {
      if (!firebaseUser || !isAdmin) return;
      try {
        const token = await firebaseUser.getIdToken();
        const resp = await fetch('/api/alert-config-status', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            action,
            siteUrl: window.location.origin,
          }),
        });
        const json = (await resp.json().catch(() => ({}))) as TelegramAlertConfigStatus & {
          ok?: boolean;
          error?: string;
          webhookUrl?: string | null;
        };
        if (!resp.ok || json.ok === false) {
          showToast(json.error || `Webhook setup failed (HTTP ${resp.status})`);
          return;
        }
        setAlertConfigStatus(json);
        if (action === 'DELETE_WEBHOOK') {
          showToast('Telegram webhook removed. Bot switched back to polling mode.');
        } else {
          showToast(
            `Instant 24/7 Telegram webhook active (${json.webhookUrl || 'connected'}).`
          );
        }
      } catch {
        showToast('Unable to update Telegram webhook configuration.');
      }
    },
    [firebaseUser, isAdmin, showToast]
  );

  const handleSendTestAlert = useCallback(
    async (
      targetChannel: TelegramTargetChannel = 'AUTO'
    ): Promise<{
      telegramStatus: AlertDispatch['telegramStatus'];
      vipTelegramStatus?: AlertDispatch['telegramStatus'];
      emailStatus: AlertDispatch['emailStatus'];
      telegramError?: string;
      vipTelegramError?: string;
      emailError?: string;
    } | null> => {
      const res = await dispatchTelegramPayload(
        {
          isTest: true,
          alertType: 'TEST',
          targetChannel,
        },
        {
          symbol: targetChannel === 'VIP_ONLY' ? 'VIP-TEST' : 'SYSTEM',
          fallbackHeadline:
            targetChannel === 'VIP_ONLY'
              ? 'VIP Telegram connection test alert'
              : 'Telegram connection test alert',
        }
      );
      if (!res) return null;
      return {
        telegramStatus: res.telegramStatus,
        vipTelegramStatus: res.vipTelegramStatus,
        emailStatus: res.emailStatus,
        telegramError: res.telegramError,
        vipTelegramError: res.vipTelegramError,
        emailError: res.emailError,
      };
    },
    [dispatchTelegramPayload]
  );

  const handleCreateCampaign = useCallback(
    async (input: {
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
    }) => {
      if (!firebaseUser || !isAdmin) return;
      const campaignId = `cmp_${Date.now()}_${firebaseUser.uid.slice(0, 6)}`;
      const path = `scheduledCampaigns/${campaignId}`;
      const nextRunAtMs = computeNextRunAtMs({
        frequency: input.frequency,
        intervalDays: input.intervalDays,
        dayOfWeek: input.dayOfWeek,
        timeOfDay: input.timeOfDay,
        timezone: input.timezone,
      });

      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'scheduledCampaigns', campaignId), {
          id: campaignId,
          authorId: firebaseUser.uid,
          name: input.name.trim().slice(0, 80),
          category: input.category,
          enabled: true,
          executionMode: input.executionMode,
          frequency: input.frequency,
          intervalDays: Math.min(90, Math.max(1, Math.round(input.intervalDays || 7))),
          dayOfWeek: Math.min(6, Math.max(0, Math.round(input.dayOfWeek))),
          timeOfDay: /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(input.timeOfDay)
            ? input.timeOfDay
            : '09:00',
          timezone: input.timezone.trim().slice(0, 64) || 'UTC',
          nextIndex: 0,
          nextRunAtMs,
          totalSentCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        (input.starterMessages ?? []).forEach((msg, idx) => {
          const msgId = `msg_${Date.now()}_${idx}_${firebaseUser.uid.slice(0, 4)}`;
          const cleanCtaUrl = (msg.ctaUrl || '').trim();
          const cleanImageUrl = (msg.imageUrl || '').trim();
          batch.set(doc(db, 'scheduledCampaigns', campaignId, 'messages', msgId), {
            id: msgId,
            campaignId,
            authorId: firebaseUser.uid,
            title: msg.title.trim().slice(0, 140),
            body: msg.body.trim().slice(0, 1500),
            ...(msg.ctaLabel?.trim()
              ? { ctaLabel: msg.ctaLabel.trim().slice(0, 48) }
              : {}),
            ...(cleanCtaUrl.startsWith('https://')
              ? { ctaUrl: cleanCtaUrl.slice(0, 500) }
              : {}),
            ...(cleanImageUrl.startsWith('https://')
              ? { imageUrl: cleanImageUrl.slice(0, 500) }
              : {}),
            sortOrder: idx * 10,
            active: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });

        await batch.commit();
        showToast(`Created campaign: ${input.name.trim()}`);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [firebaseUser, isAdmin, showToast]
  );

  const handleUpdateCampaign = useCallback(
    async (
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
    ) => {
      if (!firebaseUser || !isAdmin) return;
      const path = `scheduledCampaigns/${campaign.id}`;
      const nextFrequency = updates.frequency ?? campaign.frequency;
      const nextInterval = Math.min(
        90,
        Math.max(1, Math.round(updates.intervalDays ?? campaign.intervalDays ?? 7))
      );
      const nextDow = Math.min(
        6,
        Math.max(0, Math.round(updates.dayOfWeek ?? campaign.dayOfWeek))
      );
      const nextTod =
        updates.timeOfDay && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(updates.timeOfDay)
          ? updates.timeOfDay
          : campaign.timeOfDay;
      const nextTz = (updates.timezone ?? campaign.timezone).trim().slice(0, 64) || 'UTC';
      const nextRunAtMs = computeNextRunAtMs({
        frequency: nextFrequency,
        intervalDays: nextInterval,
        dayOfWeek: nextDow,
        timeOfDay: nextTod,
        timezone: nextTz,
      });

      try {
        await updateDoc(doc(db, 'scheduledCampaigns', campaign.id), {
          ...(updates.name !== undefined
            ? { name: updates.name.trim().slice(0, 80) }
            : {}),
          ...(updates.category !== undefined ? { category: updates.category } : {}),
          ...(updates.enabled !== undefined ? { enabled: updates.enabled } : {}),
          ...(updates.executionMode !== undefined
            ? { executionMode: updates.executionMode }
            : {}),
          frequency: nextFrequency,
          intervalDays: nextInterval,
          dayOfWeek: nextDow,
          timeOfDay: nextTod,
          timezone: nextTz,
          ...(updates.nextIndex !== undefined
            ? { nextIndex: Math.max(0, Math.min(1000, updates.nextIndex)) }
            : {}),
          nextRunAtMs,
          updatedAt: serverTimestamp(),
        });
        showToast('Updated campaign schedule');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [firebaseUser, isAdmin, showToast]
  );

  const handleDeleteCampaign = useCallback(
    async (campaignId: string) => {
      if (!firebaseUser || !isAdmin) return;
      const path = `scheduledCampaigns/${campaignId}`;
      try {
        const batch = writeBatch(db);
        const msgs = campaignMessages[campaignId] ?? [];
        msgs.forEach((m) => {
          batch.delete(doc(db, 'scheduledCampaigns', campaignId, 'messages', m.id));
        });
        batch.delete(doc(db, 'scheduledCampaigns', campaignId));
        await batch.commit();
        showToast('Deleted scheduled campaign');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [firebaseUser, isAdmin, campaignMessages, showToast]
  );

  const handleSaveCampaignMessage = useCallback(
    async (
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
    ) => {
      if (!firebaseUser || !isAdmin) return;
      const cleanCtaLabel = (input.ctaLabel || '').trim().slice(0, 48);
      const cleanCtaUrl = (input.ctaUrl || '').trim();
      const cleanImageUrl = (input.imageUrl || '').trim();
      const hasValidCtaUrl = /^https:\/\/[^\s]+$/i.test(cleanCtaUrl);
      const hasValidImageUrl = /^https:\/\/[^\s]+$/i.test(cleanImageUrl);

      if (existingMsg) {
        const path = `scheduledCampaigns/${campaignId}/messages/${existingMsg.id}`;
        try {
          await updateDoc(doc(db, 'scheduledCampaigns', campaignId, 'messages', existingMsg.id), {
            title: input.title.trim().slice(0, 140),
            body: input.body.trim().slice(0, 1500),
            ctaLabel: cleanCtaLabel ? cleanCtaLabel : deleteField(),
            ctaUrl: hasValidCtaUrl ? cleanCtaUrl.slice(0, 500) : deleteField(),
            imageUrl: hasValidImageUrl ? cleanImageUrl.slice(0, 500) : deleteField(),
            ...(input.active !== undefined ? { active: input.active } : {}),
            updatedAt: serverTimestamp(),
          });
          showToast('Updated rotation message');
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      } else {
        const msgId = `msg_${Date.now()}_${firebaseUser.uid.slice(0, 6)}`;
        const path = `scheduledCampaigns/${campaignId}/messages/${msgId}`;
        const currentList = campaignMessages[campaignId] ?? [];
        const maxOrder = currentList.reduce(
          (max, m) => Math.max(max, m.sortOrder),
          -10
        );
        try {
          await setDoc(doc(db, 'scheduledCampaigns', campaignId, 'messages', msgId), {
            id: msgId,
            campaignId,
            authorId: firebaseUser.uid,
            title: input.title.trim().slice(0, 140),
            body: input.body.trim().slice(0, 1500),
            ...(cleanCtaLabel ? { ctaLabel: cleanCtaLabel } : {}),
            ...(hasValidCtaUrl ? { ctaUrl: cleanCtaUrl.slice(0, 500) } : {}),
            ...(hasValidImageUrl ? { imageUrl: cleanImageUrl.slice(0, 500) } : {}),
            sortOrder: maxOrder + 10,
            active: input.active !== false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          showToast('Added message to rotation pool');
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }
    },
    [firebaseUser, isAdmin, campaignMessages, showToast]
  );

  const handleDeleteCampaignMessage = useCallback(
    async (campaignId: string, msgId: string) => {
      if (!firebaseUser || !isAdmin) return;
      const path = `scheduledCampaigns/${campaignId}/messages/${msgId}`;
      try {
        await deleteDoc(doc(db, 'scheduledCampaigns', campaignId, 'messages', msgId));
        showToast('Removed message from rotation');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [firebaseUser, isAdmin, showToast]
  );

  const handleReorderCampaignMessage = useCallback(
    async (campaignId: string, msgId: string, direction: 'up' | 'down') => {
      if (!firebaseUser || !isAdmin) return;
      const list = [...(campaignMessages[campaignId] ?? [])].sort(
        (a, b) => a.sortOrder - b.sortOrder
      );
      const idx = list.findIndex((m) => m.id === msgId);
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return;

      const a = list[idx];
      const b = list[swapIdx];
      const path = `scheduledCampaigns/${campaignId}/messages/${a.id}`;
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'scheduledCampaigns', campaignId, 'messages', a.id), {
          sortOrder: b.sortOrder === a.sortOrder ? swapIdx * 10 : b.sortOrder,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'scheduledCampaigns', campaignId, 'messages', b.id), {
          sortOrder: a.sortOrder === b.sortOrder ? idx * 10 : a.sortOrder,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [firebaseUser, isAdmin, campaignMessages]
  );

  const handleDispatchCampaignNext = useCallback(
    async (campaign: ScheduledCampaign, isAuto = false): Promise<boolean> => {
      if (!firebaseUser || !isAdmin) return false;
      if (campaignDispatchLockRef.current.has(campaign.id)) return false;

      const allMsgs = campaignMessages[campaign.id] ?? [];
      const activeMsgs = allMsgs.filter((m) => m.active);
      const pool = activeMsgs.length > 0 ? activeMsgs : allMsgs;
      if (pool.length === 0) {
        if (!isAuto) {
          showToast('Add at least 1 message to this rotation pool first.');
        }
        return false;
      }

      campaignDispatchLockRef.current.add(campaign.id);
      try {
        const idx = campaign.nextIndex % pool.length;
        const chosen = pool[idx];
        const recapStatsBlock =
          campaign.category === 'WEEKLY_RECAP'
            ? buildWeeklyRecapStatsBlock(displayedTrades)
            : null;
        const dispatchBody = recapStatsBlock
          ? `${chosen.body.trim()}\n\n${recapStatsBlock}`.slice(0, 1500)
          : chosen.body;

        const res = await dispatchTelegramPayload(
          {
            alertType: 'CAMPAIGN',
            category: campaign.category,
            title: chosen.title,
            body: dispatchBody,
            ctaLabel: chosen.ctaLabel,
            ctaUrl: chosen.ctaUrl,
            imageUrl: chosen.imageUrl,
          },
          {
            symbol:
              campaign.category === 'MOTIVATION'
                ? 'MINDSET'
                : campaign.category === 'WEEKLY_RECAP'
                ? 'RECAP'
                : campaign.category === 'MARKET_NOTE'
                ? 'NOTE'
                : 'BROKER',
            fallbackHeadline: chosen.title,
          },
          { silentWhenUnconfigured: isAuto }
        );

        if (res?.telegramStatus === 'sent') {
          const sentNow = Date.now();
          const nextIdx = (idx + 1) % pool.length;
          const nextRunAtMs = computeNextRunAtMs({
            nowMs: sentNow,
            frequency: campaign.frequency,
            intervalDays: campaign.intervalDays,
            dayOfWeek: campaign.dayOfWeek,
            timeOfDay: campaign.timeOfDay,
            timezone: campaign.timezone,
            afterSend: true,
          });
          await updateDoc(doc(db, 'scheduledCampaigns', campaign.id), {
            nextIndex: nextIdx,
            lastSentAtMs: sentNow,
            lastSentTitle: chosen.title.slice(0, 140),
            totalSentCount: (campaign.totalSentCount || 0) + 1,
            nextRunAtMs,
            updatedAt: serverTimestamp(),
          });
          return true;
        }
        return false;
      } finally {
        campaignDispatchLockRef.current.delete(campaign.id);
      }
    },
    [
      firebaseUser,
      isAdmin,
      campaignMessages,
      displayedTrades,
      dispatchTelegramPayload,
      showToast,
    ]
  );

  // Built-in App Auto-Send runner (active only for campaigns set to APP_AUTO mode)
  useEffect(() => {
    if (!authReady || !isAdmin || !firebaseUser) return;
    if (nowMs - lastCampaignTickCheckRef.current < 15_000) return;
    lastCampaignTickCheckRef.current = nowMs;

    scheduledCampaigns.forEach((campaign) => {
      if (!campaign.enabled || campaign.executionMode !== 'APP_AUTO') return;
      if (nowMs < campaign.nextRunAtMs) return;
      const retryAfter = autoCampaignRetryRef.current[campaign.id] ?? 0;
      if (nowMs < retryAfter) return;

      void handleDispatchCampaignNext(campaign, true).then((ok) => {
        if (!ok) {
          autoCampaignRetryRef.current[campaign.id] = Date.now() + 10 * 60_000;
        }
      });
    });
  }, [authReady, isAdmin, firebaseUser, nowMs, scheduledCampaigns, handleDispatchCampaignNext]);

  const handleShareTrade = async (draft: {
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
  }) => {
    if (!firebaseUser) {
      showToast('Please sign in to save trades.');
      return;
    }
    if (!profile) {
      showToast('Trader profile not loaded yet. Please wait a moment.');
      return;
    }
    if (!isAdmin) {
      showToast('Owner authorization required to publish trades.');
      return;
    }

    const nearTpSettings = getShareTradeNearTpSettings({
      tp1: draft.tp1,
      tp2: draft.tp2,
      autoNearTp1Enabled: Boolean(draft.autoNearTp1Enabled),
      autoNearTp2Enabled: Boolean(draft.autoNearTp2Enabled),
      autoNearTpBufferPips: draft.autoNearTpBufferPips,
    });
    if (nearTpSettings.valid === false) {
      showToast(nearTpSettings.error.message);
      return;
    }

    await runShareTradeIfPipSettingsValid(
      {
        autoProfitPips: draft.autoProfitAlertEnabled
          ? draft.autoProfitPips
          : undefined,
        autoNearTpBufferPips: nearTpSettings.autoNearTpBufferPips,
      },
      (error) => showToast(error.message),
      async () => {
        const cleanTp1 = draft.tp1?.trim().slice(0, 24);
        const cleanTp2 = draft.tp2?.trim().slice(0, 24);
        if (!cleanTp1 && !cleanTp2) {
          showToast('At least TP1 or TP2 is required to publish a trade setup.');
          return;
        }

        const tradeId = `trd_${Date.now()}_${firebaseUser.uid.slice(0, 6)}`;
        const initEventId = `evt_${Date.now()}_${firebaseUser.uid.slice(0, 4)}`;
        const orderTypeVal: OrderType = draft.orderType ?? 'OFF';
        const hasCustomSnap =
          Boolean(draft.snapshotUrl?.trim()) &&
          !isDefaultSignalImageUrl(draft.snapshotUrl);
        const resolvedSnapshotUrl = (
          hasCustomSnap
            ? draft.snapshotUrl!.trim()
            : getDefaultSignalImage(draft.side, draft.symbol, orderTypeVal)
        ).slice(0, 500);
        const cleanNotes = draft.notes.slice(0, 1000);
        const resolvedTarget: TelegramTargetChannel = draft.targetChannel ?? 'AUTO';
        const validProfitPips =
          draft.autoProfitAlertEnabled &&
          typeof draft.autoProfitPips === 'number' &&
          Number.isFinite(draft.autoProfitPips) &&
          draft.autoProfitPips > 0
            ? draft.autoProfitPips
            : undefined;
        const autoFlagsPayload = {
          autoTriggerAlerts: Boolean(draft.autoTriggerAlerts),
          telegramTarget: resolvedTarget,
          autoProfitAlertEnabled: Boolean(draft.autoProfitAlertEnabled && validProfitPips),
          ...(validProfitPips !== undefined ? { autoProfitPips: validProfitPips } : {}),
          autoProfitMoveSlBe: Boolean(draft.autoProfitMoveSlBe),
          autoTp1MoveSlBe: draft.autoTp1MoveSlBe !== false,
          autoNearTp1Enabled: nearTpSettings.autoNearTp1Enabled,
          autoNearTp2Enabled: nearTpSettings.autoNearTp2Enabled,
          ...(nearTpSettings.autoNearTpBufferPips !== undefined
            ? {
                autoNearTpBufferPips:
                  nearTpSettings.autoNearTpBufferPips,
              }
            : {}),
        };

        try {
          const batch = writeBatch(db);
          if (draft.isVip) {
            batch.set(doc(db, 'sharedTrades', tradeId), {
              id: tradeId,
              authorId: firebaseUser.uid,
              authorName: profile.traderHandle.slice(0, 60),
              symbol: draft.symbol.slice(0, 20),
              side: draft.side,
              orderType: orderTypeVal,
              timeframe: draft.timeframe,
              entryPrice: VIP_LOCKED_TRADE_VALUE,
              stopLoss: VIP_LOCKED_TRADE_VALUE,
              tp1: VIP_LOCKED_TRADE_VALUE,
              tp2: VIP_LOCKED_TRADE_VALUE,
              riskPct: draft.riskPct.slice(0, 16),
              status: 'ACTIVE',
              setupType: draft.setupType,
              notes: VIP_MASKED_NOTES,
              isVip: true,
              snapshotUrl: null,
              outcomeImageUrl: null,
              likesCount: 0,
              copiedCount: 0,
              timelineCount: 1,
              ...autoFlagsPayload,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, 'vipPayloads', tradeId), {
              id: tradeId,
              tradeId,
              entryPrice: draft.entryPrice.slice(0, 24),
              stopLoss: draft.stopLoss.slice(0, 24),
              ...(cleanTp1 ? { tp1: cleanTp1 } : {}),
              ...(cleanTp2 ? { tp2: cleanTp2 } : {}),
              notes: cleanNotes,
              snapshotUrl: resolvedSnapshotUrl,
              timeline: [
                {
                  id: initEventId,
                  tradeId,
                  authorId: firebaseUser.uid,
                  kind: 'PUBLISHED',
                  status: 'ACTIVE',
                  note: cleanNotes,
                  ...(hasCustomSnap ? { imageUrl: resolvedSnapshotUrl } : {}),
                  createdAt: Date.now(),
                },
              ],
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.set(doc(db, 'sharedTrades', tradeId), {
              id: tradeId,
              authorId: firebaseUser.uid,
              authorName: profile.traderHandle.slice(0, 60),
              symbol: draft.symbol.slice(0, 20),
              side: draft.side,
              orderType: orderTypeVal,
              timeframe: draft.timeframe,
              entryPrice: draft.entryPrice.slice(0, 24),
              stopLoss: draft.stopLoss.slice(0, 24),
              ...(cleanTp1 ? { tp1: cleanTp1 } : {}),
              ...(cleanTp2 ? { tp2: cleanTp2 } : {}),
              riskPct: draft.riskPct.slice(0, 16),
              status: 'ACTIVE',
              setupType: draft.setupType,
              notes: cleanNotes,
              snapshotUrl: resolvedSnapshotUrl,
              isVip: false,
              likesCount: 0,
              copiedCount: 0,
              timelineCount: 1,
              ...autoFlagsPayload,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, 'sharedTrades', tradeId, 'timeline', initEventId), {
              id: initEventId,
              tradeId,
              authorId: firebaseUser.uid,
              kind: 'PUBLISHED',
              status: 'ACTIVE',
              note: cleanNotes,
              ...(hasCustomSnap ? { imageUrl: resolvedSnapshotUrl } : {}),
              createdAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } catch (err) {
          handleFirestoreError(
            err,
            OperationType.CREATE,
            null,
            'Share Trade batch commit failed; Firestore does not identify the rejected document.'
          );
        }

        if (draft.dispatchAlerts) {
          try {
            await handleBroadcastTradeAlert(
              {
                id: tradeId,
                authorId: firebaseUser.uid,
                authorName: profile.traderHandle,
                symbol: draft.symbol,
                side: draft.side,
                orderType: orderTypeVal,
                timeframe: draft.timeframe,
                entryPrice: draft.entryPrice,
                stopLoss: draft.stopLoss,
                ...(cleanTp1 ? { tp1: cleanTp1 } : {}),
                ...(cleanTp2 ? { tp2: cleanTp2 } : {}),
                riskPct: draft.riskPct,
                status: 'ACTIVE',
                setupType: draft.setupType,
                notes: draft.notes,
                snapshotUrl: resolvedSnapshotUrl,
                isVip: draft.isVip,
                isUnlocked: true,
                telegramTarget: resolvedTarget,
                createdAt: Date.now(),
                updatedAt: Date.now(),
                copiedCount: 0,
                likes: 0,
              },
              'NEW_TRADE',
              false,
              Boolean(draft.includeLinks),
              false,
              resolvedTarget
            );
          } catch {
            console.error(
              'Share Trade was saved, but Telegram alert dispatch failed.'
            );
            showToast(
              'Trade was published, but Telegram alert dispatch failed. Check delivery before retrying.'
            );
          }
        } else {
          const label =
            orderTypeVal === 'LIMIT' ? `${draft.side} LIMIT` : draft.side;
          showToast(
            `Published ${draft.isVip ? 'VIP ' : ''}${label} ${draft.symbol} setup`
          );
        }
      }
    );
  };

  const handleUpdateTradeDetails = async (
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
  ) => {
    if (!isAdmin) return;
    const cleanTp1 = updates.tp1?.trim().slice(0, 24);
    const cleanTp2 = updates.tp2?.trim().slice(0, 24);
    if (!cleanTp1 && !cleanTp2) return;

    const path = `sharedTrades/${trade.id}`;
    const resolvedSnapshotUrl = (
      updates.snapshotUrl?.trim() && !isDefaultSignalImageUrl(updates.snapshotUrl)
        ? updates.snapshotUrl.trim()
        : getDefaultSignalImage(trade.side, trade.symbol, updates.orderType)
    ).slice(0, 500);
    const editEventId = `evt_${Date.now()}_${(firebaseUser?.uid ?? 'owner').slice(0, 4)}`;
    const editNote = (updates.notes.trim() || `Updated levels (${updates.entryPrice} / SL ${updates.stopLoss})`).slice(0, 1000);
    const nextCount = (trade.timelineCount ?? 0) + 1;
    const nextTarget: TelegramTargetChannel =
      updates.telegramTarget ?? trade.telegramTarget ?? 'AUTO';
    const nextProfitPips =
      typeof updates.autoProfitPips === 'number' &&
      Number.isFinite(updates.autoProfitPips) &&
      updates.autoProfitPips > 0
        ? updates.autoProfitPips
        : undefined;
    const nextNearBuffer =
      typeof updates.autoNearTpBufferPips === 'number' &&
      Number.isFinite(updates.autoNearTpBufferPips) &&
      updates.autoNearTpBufferPips > 0
        ? updates.autoNearTpBufferPips
        : undefined;
    const autoAlertUpdateFields = {
      telegramTarget: nextTarget,
      autoTriggerAlerts:
        updates.autoTriggerAlerts !== undefined
          ? Boolean(updates.autoTriggerAlerts)
          : Boolean(trade.autoTriggerAlerts),
      autoProfitAlertEnabled:
        updates.autoProfitAlertEnabled !== undefined
          ? Boolean(updates.autoProfitAlertEnabled && nextProfitPips)
          : Boolean(trade.autoProfitAlertEnabled),
      autoProfitPips:
        nextProfitPips !== undefined
          ? nextProfitPips
          : updates.autoProfitAlertEnabled === false
          ? deleteField()
          : trade.autoProfitPips ?? deleteField(),
      autoProfitMoveSlBe:
        updates.autoProfitMoveSlBe !== undefined
          ? Boolean(updates.autoProfitMoveSlBe)
          : Boolean(trade.autoProfitMoveSlBe),
      autoTp1MoveSlBe:
        updates.autoTp1MoveSlBe !== undefined
          ? Boolean(updates.autoTp1MoveSlBe)
          : trade.autoTp1MoveSlBe !== false,
      autoNearTp1Enabled:
        updates.autoNearTp1Enabled !== undefined
          ? Boolean(updates.autoNearTp1Enabled)
          : Boolean(trade.autoNearTp1Enabled),
      autoNearTp2Enabled:
        updates.autoNearTp2Enabled !== undefined
          ? Boolean(updates.autoNearTp2Enabled)
          : Boolean(trade.autoNearTp2Enabled),
      autoNearTpBufferPips:
        nextNearBuffer !== undefined
          ? nextNearBuffer
          : trade.autoNearTpBufferPips ?? deleteField(),
    };
    const nextStatus: TradeStatus = updates.resetToActive ? 'ACTIVE' : trade.status;
    const statusResetFields = updates.resetToActive
      ? {
          status: 'ACTIVE' as TradeStatus,
          resultPips: deleteField(),
          partialPips: deleteField(),
        }
      : {};

    try {
      const batch = writeBatch(db);
      if (updates.isVip) {
        const existingVipTimeline = (vipPayloads[trade.id]?.timeline ?? []).map(
          (ev) => ({
            id: ev.id,
            tradeId: ev.tradeId,
            authorId: ev.authorId,
            kind: ev.kind,
            status: ev.status,
            note: ev.note,
            ...(typeof ev.pips === 'number' ? { pips: ev.pips } : {}),
            ...(typeof ev.partialPips === 'number'
              ? { partialPips: ev.partialPips }
              : {}),
            ...(typeof ev.movedToBreakeven === 'boolean'
              ? { movedToBreakeven: ev.movedToBreakeven }
              : {}),
            ...(typeof ev.imageUrl === 'string' && ev.imageUrl
              ? { imageUrl: ev.imageUrl }
              : {}),
            createdAt: ev.createdAt,
          })
        );
        const nextVipTimeline: TradeTimelineEvent[] = [
          ...existingVipTimeline,
          {
            id: editEventId,
            tradeId: trade.id,
            authorId: firebaseUser?.uid ?? trade.authorId,
            kind: 'LEVELS_EDITED' as TradeTimelineKind,
            status: nextStatus,
            note: editNote,
            ...(updates.outcomeImageUrl
              ? { imageUrl: updates.outcomeImageUrl.slice(0, 500) }
              : {}),
            createdAt: Date.now(),
          },
        ].slice(-30);
        batch.update(doc(db, 'sharedTrades', trade.id), {
          orderType: updates.orderType,
          setupType: updates.setupType,
          entryPrice: VIP_LOCKED_TRADE_VALUE,
          stopLoss: VIP_LOCKED_TRADE_VALUE,
          tp1: VIP_LOCKED_TRADE_VALUE,
          tp2: VIP_LOCKED_TRADE_VALUE,
          riskPct: updates.riskPct.slice(0, 16),
          notes: VIP_MASKED_NOTES,
          snapshotUrl: null,
          outcomeImageUrl: null,
          isVip: true,
          timelineCount: nextCount,
          ...statusResetFields,
          ...autoAlertUpdateFields,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'vipPayloads', trade.id), {
          id: trade.id,
          tradeId: trade.id,
          entryPrice: updates.entryPrice.slice(0, 24),
          stopLoss: updates.stopLoss.slice(0, 24),
          ...(cleanTp1 ? { tp1: cleanTp1 } : {}),
          ...(cleanTp2 ? { tp2: cleanTp2 } : {}),
          notes: updates.notes.slice(0, 1000),
          snapshotUrl: resolvedSnapshotUrl,
          ...(updates.outcomeImageUrl
            ? { outcomeImageUrl: updates.outcomeImageUrl.slice(0, 500) }
            : {}),
          timeline: nextVipTimeline,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(doc(db, 'sharedTrades', trade.id), {
          orderType: updates.orderType,
          setupType: updates.setupType,
          entryPrice: updates.entryPrice.slice(0, 24),
          stopLoss: updates.stopLoss.slice(0, 24),
          tp1: cleanTp1 ? cleanTp1 : deleteField(),
          tp2: cleanTp2 ? cleanTp2 : deleteField(),
          riskPct: updates.riskPct.slice(0, 16),
          notes: updates.notes.slice(0, 1000),
          snapshotUrl: resolvedSnapshotUrl,
          outcomeImageUrl: updates.outcomeImageUrl
            ? updates.outcomeImageUrl.slice(0, 500)
            : deleteField(),
          isVip: false,
          timelineCount: nextCount,
          ...statusResetFields,
          ...autoAlertUpdateFields,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'sharedTrades', trade.id, 'timeline', editEventId), {
          id: editEventId,
          tradeId: trade.id,
          authorId: firebaseUser?.uid ?? trade.authorId,
          kind: 'LEVELS_EDITED',
          status: nextStatus,
          note: editNote,
          ...(updates.outcomeImageUrl
            ? { imageUrl: updates.outcomeImageUrl.slice(0, 500) }
            : {}),
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
      if (updates.resetToActive || (nextStatus !== 'CLOSED_WIN' && nextStatus !== 'CLOSED_LOSS')) {
        clearTradeLocalTriggerAlerts(trade.id);
      }
      showToast(
        updates.resetToActive
          ? `Updated ${trade.symbol} & reset status to Active`
          : `Updated ${trade.symbol} levels & charts`
      );

      if (updates.notifyTelegram !== false) {
        let latestDispatchTrade: SharedTrade = {
          ...trade,
          status: nextStatus,
          ...(updates.resetToActive
            ? { resultPips: undefined, partialPips: undefined }
            : {}),
          orderType: updates.orderType,
          setupType: updates.setupType,
          entryPrice: updates.entryPrice,
          stopLoss: updates.stopLoss,
          tp1: cleanTp1,
          tp2: cleanTp2,
          riskPct: updates.riskPct,
          notes: updates.notes,
          snapshotUrl: resolvedSnapshotUrl,
          isVip: updates.isVip,
          telegramTarget: nextTarget,
        };
        try {
          const latestTradeSnapshot = await getDoc(doc(db, 'sharedTrades', trade.id));
          const latestTradeData = latestTradeSnapshot.data();
          if (latestTradeSnapshot.exists() && latestTradeData) {
            let latestEntry = updates.entryPrice;
            let latestStopLoss = updates.stopLoss;
            let latestTp1 = cleanTp1;
            let latestTp2 = cleanTp2;
            let latestNotes = updates.notes;
            let latestSnapshot = resolvedSnapshotUrl;
            let latestIsVip =
              typeof latestTradeData.isVip === 'boolean'
                ? latestTradeData.isVip
                : updates.isVip;

            if (latestIsVip) {
              const latestVipSnapshot = await getDoc(doc(db, 'vipPayloads', trade.id));
              const latestVipData = latestVipSnapshot.data();
              if (latestVipSnapshot.exists() && latestVipData) {
                latestEntry =
                  typeof latestVipData.entryPrice === 'string'
                    ? latestVipData.entryPrice
                    : latestEntry;
                latestStopLoss =
                  typeof latestVipData.stopLoss === 'string'
                    ? latestVipData.stopLoss
                    : latestStopLoss;
                latestTp1 =
                  typeof latestVipData.tp1 === 'string'
                    ? latestVipData.tp1
                    : latestTp1;
                latestTp2 =
                  typeof latestVipData.tp2 === 'string'
                    ? latestVipData.tp2
                    : latestTp2;
                latestNotes =
                  typeof latestVipData.notes === 'string'
                    ? latestVipData.notes
                    : latestNotes;
                latestSnapshot =
                  typeof latestVipData.snapshotUrl === 'string'
                    ? latestVipData.snapshotUrl
                    : latestSnapshot;
              }
            } else {
              latestEntry =
                typeof latestTradeData.entryPrice === 'string'
                  ? latestTradeData.entryPrice
                  : latestEntry;
              latestStopLoss =
                typeof latestTradeData.stopLoss === 'string'
                  ? latestTradeData.stopLoss
                  : latestStopLoss;
              latestTp1 =
                typeof latestTradeData.tp1 === 'string'
                  ? latestTradeData.tp1
                  : latestTp1;
              latestTp2 =
                typeof latestTradeData.tp2 === 'string'
                  ? latestTradeData.tp2
                  : latestTp2;
              latestNotes =
                typeof latestTradeData.notes === 'string'
                  ? latestTradeData.notes
                  : latestNotes;
              latestSnapshot =
                typeof latestTradeData.snapshotUrl === 'string'
                  ? latestTradeData.snapshotUrl
                  : latestSnapshot;
            }

            latestDispatchTrade = {
              ...latestDispatchTrade,
              status:
                typeof latestTradeData.status === 'string'
                  ? (latestTradeData.status as TradeStatus)
                  : nextStatus,
              orderType:
                latestTradeData.orderType === 'OFF' ||
                latestTradeData.orderType === 'MARKET' ||
                latestTradeData.orderType === 'LIMIT'
                  ? latestTradeData.orderType
                  : updates.orderType,
              setupType:
                typeof latestTradeData.setupType === 'string'
                  ? (latestTradeData.setupType as SetupType)
                  : updates.setupType,
              timeframe:
                latestTradeData.timeframe === '5m' ||
                latestTradeData.timeframe === '15m' ||
                latestTradeData.timeframe === '1H' ||
                latestTradeData.timeframe === '4H' ||
                latestTradeData.timeframe === '1D'
                  ? latestTradeData.timeframe
                  : trade.timeframe,
              symbol:
                typeof latestTradeData.symbol === 'string'
                  ? latestTradeData.symbol
                  : trade.symbol,
              entryPrice: latestEntry,
              stopLoss: latestStopLoss,
              tp1: latestTp1,
              tp2: latestTp2,
              riskPct:
                typeof latestTradeData.riskPct === 'string'
                  ? latestTradeData.riskPct
                  : updates.riskPct,
              notes: latestNotes,
              snapshotUrl: latestSnapshot,
              isVip: latestIsVip,
              telegramTarget:
                latestTradeData.telegramTarget === 'AUTO' ||
                latestTradeData.telegramTarget === 'FREE_ONLY' ||
                latestTradeData.telegramTarget === 'VIP_ONLY' ||
                latestTradeData.telegramTarget === 'BOTH'
                  ? latestTradeData.telegramTarget
                  : nextTarget,
            };
          }
        } catch (readErr) {
          console.error(
            'Unable to reload latest trade data before Telegram edit; using successfully saved edit values.',
            readErr
          );
        }
        await handleBroadcastTradeAlert(
          latestDispatchTrade,
          'TRADE_UPDATE',
          true,
          Boolean(updates.includeLinks),
          false,
          nextTarget,
          {
            editExistingMessage:
              updates.editExistingTelegram ?? Boolean(trade.telegramMessageRefs?.length),
          }
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleUpdateStatus = async (
    trade: SharedTrade,
    status: TradeStatus,
    resultPips?: number,
    notifyTelegram = true,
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
  ): Promise<{
    dbUpdated: boolean;
    telegramDelivered: boolean;
    unconfigured?: boolean;
    telegramRetryable?: boolean;
  }> => {
    if (!isAdmin || !firebaseUser) {
      return { dbUpdated: false, telegramDelivered: false };
    }
    const path = `sharedTrades/${trade.id}`;
    const cleanNote = options?.notes?.trim().slice(0, 1000);
    const nextOrderType = options?.orderType ?? trade.orderType;
    const isLimitFillTransition =
      options?.orderType === 'MARKET' && trade.orderType === 'LIMIT' && status === 'ACTIVE';
    const shouldMoveSl = Boolean(
      options?.moveSlToBreakeven &&
        trade.entryPrice &&
        trade.entryPrice !== 'VIP_LOCKED'
    );
    const nextStopLoss = shouldMoveSl ? trade.entryPrice.slice(0, 24) : trade.stopLoss;
    const nextNotes = cleanNote || trade.notes;
    const hasOutcomeImgOption = options?.outcomeImageUrl !== undefined;
    const cleanOutcomeImg = hasOutcomeImgOption
      ? options?.outcomeImageUrl?.trim().slice(0, 500) || ''
      : (trade.outcomeImageUrl ?? '');
    const sanitizePips = (val: number | undefined): number | undefined => {
      if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
      return Math.max(-100000, Math.min(100000, Number(val.toFixed(1))));
    };
    const safeResultPips = sanitizePips(resultPips);
    const nextPartialPips =
      status === 'ACTIVE' ? undefined : sanitizePips(options?.partialPips);

    const timelineKind: TradeTimelineKind =
      isLimitFillTransition
        ? 'RUNNING'
        : status === 'IN_PROFIT'
        ? 'RUNNING'
        : status === 'TP1_HIT'
        ? 'TP1_HIT'
        : status === 'CLOSED_WIN'
        ? 'CLOSED_WIN'
        : status === 'CLOSED_LOSS'
        ? 'CLOSED_LOSS'
        : 'REOPENED';

    const fallbackTimelineNote =
      isLimitFillTransition
        ? 'Limit entry filled. Trade is now active.'
        : status === 'IN_PROFIT'
        ? shouldMoveSl
          ? 'Trade running in profit. Stop Loss moved to breakeven.'
          : 'Trade running in profit.'
        : status === 'TP1_HIT'
        ? 'TP1 hit.'
        : status === 'CLOSED_WIN'
        ? 'Trade closed in profit.'
        : status === 'CLOSED_LOSS'
        ? 'Stop loss hit — trade closed.'
        : 'Trade reopened as active.';
    const timelineNote = (cleanNote || fallbackTimelineNote).slice(0, 1000);
    const timelineEventId = `evt_${Date.now()}_${firebaseUser.uid.slice(0, 4)}`;
    const nextTimelineCount = Math.min(500, Math.max(1, (trade.timelineCount ?? 0) + 1));
    const ownerCompletion =
      isOwnerCompletion(status, options?.outcomeHint);
    const ownerCompletionEventId = ownerCompletion
      ? `owner_${trade.id}_${trade.autoTriggerCycle ?? 0}_${status}_${options?.outcomeHint ?? 'MILESTONE'}_${trade.updatedAt}`
      : undefined;

    try {
      if (ownerCompletion) {
        const tradeRef = doc(db, 'sharedTrades', trade.id);
        const tombstoneRef = doc(db, 'deletedTradeIds', trade.id);
        const vipRef = doc(db, 'vipPayloads', trade.id);
        const deliveryRef = doc(
          db,
          'tradeAlertDeliveries',
          ownerCompletionEventId!
        );
        const timelineRef = doc(
          db,
          'sharedTrades',
          trade.id,
          'timeline',
          timelineEventId
        );
        const tradeUpdate = {
            status,
            ...(options?.orderType ? { orderType: options.orderType } : {}),
            resultPips:
              safeResultPips !== undefined ? safeResultPips : deleteField(),
            partialPips:
              nextPartialPips !== undefined
                ? nextPartialPips
                : deleteField(),
            timelineCount: nextTimelineCount,
            ...(shouldMoveSl && !trade.isVip
              ? { stopLoss: nextStopLoss }
              : {}),
            ...(cleanNote && !trade.isVip ? { notes: cleanNote } : {}),
            ...(hasOutcomeImgOption && !trade.isVip
              ? {
                  outcomeImageUrl: cleanOutcomeImg
                    ? cleanOutcomeImg
                    : deleteField(),
                }
              : {}),
            updatedAt: serverTimestamp(),
          };
          const ownerDeliveryPayload = {
            alertType: 'TRADE',
            tradeId: trade.id,
            eventKind: 'OUTCOME_UPDATE',
            symbol: trade.symbol,
            side: trade.side,
            orderType: nextOrderType ?? 'OFF',
            timeframe: trade.timeframe,
            status,
            entryPrice: trade.entryPrice,
            stopLoss: nextStopLoss,
            ...(trade.tp1 ? { tp1: trade.tp1 } : {}),
            ...(trade.tp2 ? { tp2: trade.tp2 } : {}),
            riskPct: trade.riskPct,
            notes: nextNotes,
            ...(isDefaultSignalImageUrl(trade.snapshotUrl)
              ? {
                  snapshotUrl: getDefaultSignalImage(
                    trade.side,
                    trade.symbol,
                    nextOrderType ?? 'OFF'
                  ),
                }
              : trade.snapshotUrl
                ? { snapshotUrl: trade.snapshotUrl }
                : {}),
            ...(cleanOutcomeImg
              ? { outcomeImageUrl: cleanOutcomeImg }
              : {}),
            movedToBreakeven: shouldMoveSl,
            includeLinks: Boolean(options?.includeLinks),
            isVip: Boolean(trade.isVip),
            targetChannel: trade.telegramTarget ?? 'AUTO',
            ...(safeResultPips !== undefined
              ? { resultPips: safeResultPips }
              : {}),
            ...(nextPartialPips !== undefined
              ? { partialPips: nextPartialPips }
              : {}),
            ...(options?.floatingPips !== undefined
              ? { floatingPips: options.floatingPips }
              : {}),
            ...(options?.nearTpRemainingPips !== undefined
              ? { nearTpRemainingPips: options.nearTpRemainingPips }
              : {}),
            ...(options?.outcomeHint
              ? { outcomeHint: options.outcomeHint }
              : {}),
            schedulerEventId: ownerCompletionEventId!,
            siteUrl: window.location.origin,
          };
        const deliveryRecord = {
            eventId: ownerCompletionEventId!,
            tradeId: trade.id,
            symbol: trade.symbol,
            trigger:
              status === 'TP1_HIT'
                ? 'TP1_HIT'
                : options?.outcomeHint === 'FULL_TP_HIT'
                  ? 'TP2_HIT'
                  : 'TP2_HIT',
            eventKind: 'OUTCOME_UPDATE',
            status: 'PENDING',
            attempts: 0,
            retryable: false,
            payload: ownerDeliveryPayload,
            quotePrice: 0,
            quoteUpdatedAt: 0,
            createdAt: Timestamp.fromMillis(Date.now()),
            updatedAt: serverTimestamp(),
            expiresAt: Timestamp.fromMillis(
              Date.now() + 30 * 24 * 60 * 60 * 1000
            ),
          };
        const vipTimelineEvent: TradeTimelineEvent = {
              id: timelineEventId,
              tradeId: trade.id,
              authorId: firebaseUser.uid,
              kind: timelineKind,
              status,
              note: timelineNote,
              ...(safeResultPips !== undefined
                ? { pips: safeResultPips }
                : {}),
              ...(nextPartialPips !== undefined
                ? { partialPips: nextPartialPips }
                : {}),
              ...(shouldMoveSl ? { movedToBreakeven: true } : {}),
              ...(hasOutcomeImgOption && cleanOutcomeImg
                ? { imageUrl: cleanOutcomeImg }
                : {}),
              createdAt: Date.now(),
            };
        const vipPayloadUpdate = {
              ...(shouldMoveSl ? { stopLoss: nextStopLoss } : {}),
              ...(cleanNote ? { notes: cleanNote } : {}),
              ...(hasOutcomeImgOption
                ? {
                    outcomeImageUrl: cleanOutcomeImg
                      ? cleanOutcomeImg
                      : deleteField(),
                  }
                : {}),
            };
        const publicTimelineEvent = {
              id: timelineEventId,
              tradeId: trade.id,
              authorId: firebaseUser.uid,
              kind: timelineKind,
              status,
              note: timelineNote,
              ...(safeResultPips !== undefined
                ? { pips: safeResultPips }
                : {}),
              ...(nextPartialPips !== undefined
                ? { partialPips: nextPartialPips }
                : {}),
              ...(shouldMoveSl ? { movedToBreakeven: true } : {}),
              ...(hasOutcomeImgOption && cleanOutcomeImg
                ? { imageUrl: cleanOutcomeImg }
                : {}),
              createdAt: serverTimestamp(),
            };
        const completed = await runOwnerCompletionTransaction(
          (callback) =>
            runTransaction(db, (transaction) =>
              callback(transaction as unknown as CompletionTransaction)
            ),
          {
            tradeRef,
            tombstoneRef,
            vipRef,
            deliveryRef,
            timelineRef,
          },
          {
            tradeId: trade.id,
            expectedStatus: trade.status,
            expectedUpdatedAt: trade.updatedAt,
            isVip: Boolean(trade.isVip),
            tradeUpdate,
            deliveryRecord,
            timelineEvent: publicTimelineEvent,
            vipTimelineEvent,
            vipPayloadUpdate,
            serverTimestampValue: serverTimestamp(),
            toMillis,
          }
        );
        if (!completed) {
          return { dbUpdated: false, telegramDelivered: false };
        }
      } else {
      const batch = writeBatch(db);
      batch.update(doc(db, 'sharedTrades', trade.id), {
        status,
        ...(options?.orderType ? { orderType: options.orderType } : {}),
        resultPips: safeResultPips !== undefined ? safeResultPips : deleteField(),
        partialPips: nextPartialPips !== undefined ? nextPartialPips : deleteField(),
        timelineCount: nextTimelineCount,
        ...(shouldMoveSl && !trade.isVip ? { stopLoss: nextStopLoss } : {}),
        ...(cleanNote && !trade.isVip ? { notes: cleanNote } : {}),
        ...(hasOutcomeImgOption && !trade.isVip
          ? {
              outcomeImageUrl: cleanOutcomeImg
                ? cleanOutcomeImg
                : deleteField(),
            }
          : {}),
        updatedAt: serverTimestamp(),
      });
      if (trade.isVip) {
        const existingVipTimeline = (vipPayloads[trade.id]?.timeline ?? []).map(
          (ev) => ({
            id: ev.id,
            tradeId: ev.tradeId,
            authorId: ev.authorId,
            kind: ev.kind,
            status: ev.status,
            note: ev.note,
            ...(typeof ev.pips === 'number' ? { pips: ev.pips } : {}),
            ...(typeof ev.partialPips === 'number'
              ? { partialPips: ev.partialPips }
              : {}),
            ...(typeof ev.movedToBreakeven === 'boolean'
              ? { movedToBreakeven: ev.movedToBreakeven }
              : {}),
            ...(typeof ev.imageUrl === 'string' && ev.imageUrl
              ? { imageUrl: ev.imageUrl }
              : {}),
            createdAt: ev.createdAt,
          })
        );
        const newVipEvent: TradeTimelineEvent = {
          id: timelineEventId,
          tradeId: trade.id,
          authorId: firebaseUser.uid,
          kind: timelineKind,
          status,
          note: timelineNote,
          ...(safeResultPips !== undefined ? { pips: safeResultPips } : {}),
          ...(nextPartialPips !== undefined
            ? { partialPips: nextPartialPips }
            : {}),
          ...(shouldMoveSl ? { movedToBreakeven: true } : {}),
          ...(hasOutcomeImgOption && cleanOutcomeImg
            ? { imageUrl: cleanOutcomeImg }
            : {}),
          createdAt: Date.now(),
        };
        batch.update(doc(db, 'vipPayloads', trade.id), {
          ...(shouldMoveSl ? { stopLoss: nextStopLoss } : {}),
          ...(cleanNote ? { notes: cleanNote } : {}),
          ...(hasOutcomeImgOption
            ? {
                outcomeImageUrl: cleanOutcomeImg
                  ? cleanOutcomeImg
                  : deleteField(),
              }
            : {}),
          timeline: [...existingVipTimeline, newVipEvent].slice(-30),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(
          doc(db, 'sharedTrades', trade.id, 'timeline', timelineEventId),
          {
            id: timelineEventId,
            tradeId: trade.id,
            authorId: firebaseUser.uid,
            kind: timelineKind,
            status,
            note: timelineNote,
            ...(safeResultPips !== undefined ? { pips: safeResultPips } : {}),
            ...(nextPartialPips !== undefined
              ? { partialPips: nextPartialPips }
              : {}),
            ...(shouldMoveSl ? { movedToBreakeven: true } : {}),
            ...(hasOutcomeImgOption && cleanOutcomeImg
              ? { imageUrl: cleanOutcomeImg }
              : {}),
            createdAt: serverTimestamp(),
          }
        );
      }
      await batch.commit();
      }
      if (status === 'ACTIVE' && !options?.preserveTriggerLocks) {
        clearTradeLocalTriggerAlerts(trade.id);
      }
      showToast(
        isLimitFillTransition
          ? `${trade.symbol} Limit order filled — now active`
          : status === 'ACTIVE'
          ? `Reset ${trade.symbol} to Active — waiting for live price`
          : status === 'IN_PROFIT'
          ? 'Updated running position in profit'
          : 'Updated trade outcome'
      );

      if (notifyTelegram) {
        const entryNumCheck = parseFloat(trade.entryPrice.replace(/,/g, ''));
        const slNumCheck = parseFloat(nextStopLoss.replace(/,/g, ''));
        const isAlreadyAtBe =
          Number.isFinite(entryNumCheck) &&
          Number.isFinite(slNumCheck) &&
          Math.abs(entryNumCheck - slNumCheck) <=
            Math.max(1e-6, Math.abs(entryNumCheck) * 1e-5);
        const dispatchExtra = buildOwnerCompletionDispatchExtra({
          outcomeHint: options?.outcomeHint,
          floatingPips: options?.floatingPips,
          nearTpRemainingPips: options?.nearTpRemainingPips,
          schedulerEventId: ownerCompletionEventId,
        });
        const dispatchRes = await dispatchTradeAlertResult(
          {
            ...trade,
            orderType: nextOrderType,
            status,
            stopLoss: nextStopLoss,
            notes: nextNotes,
            outcomeImageUrl: cleanOutcomeImg || undefined,
            resultPips: safeResultPips,
            partialPips: nextPartialPips,
          },
          options?.dispatchEventKind ??
            (isLimitFillTransition ? 'LIMIT_FILLED' : 'OUTCOME_UPDATE'),
          true,
          Boolean(options?.includeLinks),
          shouldMoveSl || (Boolean(options?.dispatchEventKind) && isAlreadyAtBe),
          trade.telegramTarget ?? 'AUTO',
          dispatchExtra
        );
        const sent = Boolean(
          dispatchRes &&
            (dispatchRes.telegramStatus === 'sent' ||
              dispatchRes.vipTelegramStatus === 'sent')
        );
        const unconfigured = Boolean(
          dispatchRes &&
            dispatchRes.telegramStatus === 'not_configured' &&
            dispatchRes.vipTelegramStatus !== 'sent' &&
            dispatchRes.vipTelegramStatus !== 'failed'
        );
        return {
          dbUpdated: true,
          telegramDelivered: sent,
          unconfigured,
          telegramRetryable: dispatchRes?.telegramRetryable === true,
        };
      }
      return { dbUpdated: true, telegramDelivered: true };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
      return { dbUpdated: false, telegramDelivered: false };
    }
  };

  const handleToggleAutoTrigger = async (trade: SharedTrade) => {
    if (!isAdmin || !firebaseUser) return;
    const path = `sharedTrades/${trade.id}`;
    const nextVal = !trade.autoTriggerAlerts;
    const hasLevels =
      trade.entryPrice !== 'VIP_LOCKED' && trade.stopLoss !== 'VIP_LOCKED';
    const pips = calculateTradePipsSummary(
      trade.symbol,
      trade.side,
      hasLevels ? trade.entryPrice : '',
      hasLevels ? trade.stopLoss : '',
      hasLevels ? trade.tp1 : undefined,
      hasLevels ? trade.tp2 : undefined
    );
    const updateFields: Record<string, unknown> = {
      autoTriggerAlerts: nextVal,
      updatedAt: serverTimestamp(),
    };
    if (nextVal) {
      if (
        !trade.autoProfitAlertEnabled &&
        !trade.autoNearTp1Enabled &&
        !trade.autoNearTp2Enabled
      ) {
        updateFields.autoProfitAlertEnabled = true;
        updateFields.autoProfitPips =
          typeof trade.autoProfitPips === 'number' && trade.autoProfitPips > 0
            ? trade.autoProfitPips
            : pips.suggestedProfitAlertPips;
        updateFields.autoNearTp1Enabled = Boolean(trade.tp1);
        updateFields.autoNearTp2Enabled = Boolean(trade.tp2);
        updateFields.autoNearTpBufferPips =
          typeof trade.autoNearTpBufferPips === 'number' &&
          trade.autoNearTpBufferPips > 0
            ? trade.autoNearTpBufferPips
            : pips.suggestedNearTpBufferPips;
      }
    } else {
      updateFields.autoProfitAlertEnabled = false;
      updateFields.autoNearTp1Enabled = false;
      updateFields.autoNearTp2Enabled = false;
    }
    try {
      await updateDoc(doc(db, 'sharedTrades', trade.id), updateFields);
      if (nextVal) {
        clearTradeLocalTriggerAlerts(trade.id);
      }
      showToast(
        nextVal
          ? `Live auto-alerts enabled for ${trade.symbol} (TP1/TP2/SL/Limit & +${
              (updateFields.autoProfitPips as number | undefined) ??
              trade.autoProfitPips ??
              pips.suggestedProfitAlertPips
            }p profit)`
          : `Live auto-alerts paused for ${trade.symbol}`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };



  // Owner-local trigger chime and desktop notifications
  useEffect(() => {
    if (!authReady || !isAdmin || !firebaseUser) return;

    for (const trade of resolvedFirestoreTrades) {
      if (trade.isVip && !trade.isUnlocked) continue;
      const quote =
        liveQuotes[trade.symbol.trim().toUpperCase()] ?? liveQuotes[trade.symbol];
      if (!isLiveQuoteFresh(quote)) continue;
      const metrics = calculateLiveTradeMetrics(trade, quote?.price);
      if (!metrics?.trigger) continue;

      const eventKey = `${trade.id}:${metrics.trigger}`;

      if (!firedTriggerKeysRef.current.has(eventKey)) {
        firedTriggerKeysRef.current.add(eventKey);

        const triggerTitle =
          metrics.trigger === 'TP1_HIT'
            ? `TP1 Reached · ${trade.symbol}`
            : metrics.trigger === 'TP2_HIT'
            ? typeof trade.tp2 === 'string' &&
              Number.isFinite(Number(trade.tp2.replace(/,/g, '').trim())) &&
              Number(trade.tp2.replace(/,/g, '').trim()) > 0
              ? `TP2 Reached · ${trade.symbol}`
              : `Full Target Reached · ${trade.symbol}`
            : metrics.trigger === 'SL_HIT'
            ? `Stop Loss Touched · ${trade.symbol}`
            : metrics.trigger === 'NEAR_TP2'
            ? `Approaching TP2 · ${trade.symbol}`
            : metrics.trigger === 'NEAR_TP1'
            ? `Approaching TP1 · ${trade.symbol}`
            : metrics.trigger === 'PROFIT_TARGET'
            ? `Running in Profit · ${trade.symbol}`
            : `Limit Entry Filled · ${trade.symbol}`;

        const triggerBody =
          metrics.trigger === 'NEAR_TP1' && metrics.distanceToTp1Pips !== null
            ? `${trade.side} ${trade.symbol} is ${metrics.distanceToTp1Pips.toFixed(1)} ${metrics.unitSuffix} from TP1 (+${metrics.floatingPips.toFixed(1)} ${metrics.unitSuffix} floating).`
            : metrics.trigger === 'NEAR_TP2' && metrics.distanceToTp2Pips !== null
            ? `${trade.side} ${trade.symbol} is ${metrics.distanceToTp2Pips.toFixed(1)} ${metrics.unitSuffix} from TP2 (+${metrics.floatingPips.toFixed(1)} ${metrics.unitSuffix} floating).`
            : `${trade.side} ${trade.symbol} (${trade.timeframe}) hit ${metrics.formattedPrice} (${
                metrics.floatingPips >= 0 ? '+' : ''
              }${metrics.floatingPips.toFixed(1)} ${metrics.unitSuffix}).`;

        pushDeskAlert(
          {
            id: `trig_${trade.id}_${metrics.trigger}_${Date.now()}`,
            kind: 'UPDATE',
            symbol: trade.symbol,
            title: triggerTitle,
            detail: triggerBody,
            href: '#trades',
            createdAt: Date.now(),
          },
          'alert'
        );

        if (typeof document !== 'undefined') {
          if (document.visibilityState !== 'visible') {
            const baseTitle =
              'fbm forex — Curated Forex Trade Setups & Social Desk';
            document.title = `🔔 ${triggerTitle} | fbm forex`;
            const restoreTitle = () => {
              if (document.visibilityState === 'visible') {
                document.title = baseTitle;
                document.removeEventListener('visibilitychange', restoreTitle);
              }
            };
            document.addEventListener('visibilitychange', restoreTitle);
          }

          if (
            browserAlertsEnabled &&
            shouldDeliverDeskAlert(
              {
                id: `trigger_check_${trade.id}`,
                kind: 'UPDATE',
                symbol: trade.symbol,
                title: triggerTitle,
                detail: triggerBody,
                href: '#trades',
                createdAt: Date.now(),
              },
              alertPreferences
            ) &&
            typeof Notification !== 'undefined' &&
            Notification.permission === 'granted' &&
            document.visibilityState === 'visible'
          ) {
            try {
              new Notification(triggerTitle, { body: triggerBody });
            } catch {
              // Ignore desktop notification failure
            }
          }
        }
      }
    }
  }, [
    authReady,
    isAdmin,
    firebaseUser,
    resolvedFirestoreTrades,
    liveQuotes,
    browserAlertsEnabled,
    alertPreferences,
    pushDeskAlert,
  ]);

  const handleDeleteTrade = async (trade: SharedTrade) => {
    if (!isAdmin) return;
    const path = `sharedTrades/${trade.id}`;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'sharedTrades', trade.id));
      batch.delete(doc(db, 'vipPayloads', trade.id));
      batch.set(doc(db, 'deletedTradeIds', trade.id), {
        tradeId: trade.id,
        deletedAt: serverTimestamp(),
      });
      await batch.commit();
      showToast('Removed shared trade');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  // Owner-only private drafts handlers
  const handleSaveDraft = async (draft: {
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
  }) => {
    if (!firebaseUser || !isAdmin) return;
    const draftId =
      draft.id ?? `dft_${Date.now()}_${firebaseUser.uid.slice(0, 6)}`;
    const path = `ownerDrafts/${draftId}`;
    const resolvedTarget: TelegramTargetChannel = draft.telegramTarget ?? 'AUTO';

    try {
      if (draft.id) {
        await updateDoc(doc(db, 'ownerDrafts', draftId), {
          symbol: draft.symbol.slice(0, 20),
          side: draft.side,
          orderType: draft.orderType,
          timeframe: draft.timeframe,
          setupType: draft.setupType,
          entryPrice: draft.entryPrice
            ? draft.entryPrice.slice(0, 24)
            : deleteField(),
          stopLoss: draft.stopLoss
            ? draft.stopLoss.slice(0, 24)
            : deleteField(),
          tp1: draft.tp1 ? draft.tp1.slice(0, 24) : deleteField(),
          tp2: draft.tp2 ? draft.tp2.slice(0, 24) : deleteField(),
          riskPct: draft.riskPct ? draft.riskPct.slice(0, 16) : deleteField(),
          notes: draft.notes.slice(0, 1000),
          privateNote: draft.privateNote
            ? draft.privateNote.slice(0, 1000)
            : deleteField(),
          snapshotUrl: draft.snapshotUrl
            ? draft.snapshotUrl.slice(0, 500)
            : deleteField(),
          outcomeImageUrl: draft.outcomeImageUrl
            ? draft.outcomeImageUrl.slice(0, 500)
            : deleteField(),
          isVip: Boolean(draft.isVip),
          telegramTarget: resolvedTarget,
          updatedAt: serverTimestamp(),
        });
        showToast('Updated private draft');
      } else {
        await setDoc(doc(db, 'ownerDrafts', draftId), {
          id: draftId,
          authorId: firebaseUser.uid,
          symbol: draft.symbol.slice(0, 20),
          side: draft.side,
          orderType: draft.orderType,
          timeframe: draft.timeframe,
          setupType: draft.setupType,
          ...(draft.entryPrice
            ? { entryPrice: draft.entryPrice.slice(0, 24) }
            : {}),
          ...(draft.stopLoss ? { stopLoss: draft.stopLoss.slice(0, 24) } : {}),
          ...(draft.tp1 ? { tp1: draft.tp1.slice(0, 24) } : {}),
          ...(draft.tp2 ? { tp2: draft.tp2.slice(0, 24) } : {}),
          ...(draft.riskPct ? { riskPct: draft.riskPct.slice(0, 16) } : {}),
          notes: draft.notes.slice(0, 1000),
          ...(draft.privateNote
            ? { privateNote: draft.privateNote.slice(0, 1000) }
            : {}),
          ...(draft.snapshotUrl
            ? { snapshotUrl: draft.snapshotUrl.slice(0, 500) }
            : {}),
          ...(draft.outcomeImageUrl
            ? { outcomeImageUrl: draft.outcomeImageUrl.slice(0, 500) }
            : {}),
          isVip: Boolean(draft.isVip),
          telegramTarget: resolvedTarget,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        showToast('Saved private draft');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const handlePublishDraft = async (
    draft: OwnerDraft,
    notifyTelegram = true,
    includeLinks = false,
    targetChannelOverride?: TelegramTargetChannel
  ) => {
    if (!firebaseUser || !profile || !isAdmin) return;
    const cleanTp1 = draft.tp1?.trim().slice(0, 24);
    const cleanTp2 = draft.tp2?.trim().slice(0, 24);
    if (!draft.entryPrice || !draft.stopLoss || (!cleanTp1 && !cleanTp2)) return;

    const tradeId = `trd_${Date.now()}_${firebaseUser.uid.slice(0, 6)}`;
    const initEventId = `evt_${Date.now()}_${firebaseUser.uid.slice(0, 4)}`;
    const path = `sharedTrades/${tradeId}`;
    const isVip = Boolean(draft.isVip);
    const resolvedTarget: TelegramTargetChannel =
      targetChannelOverride ?? draft.telegramTarget ?? 'AUTO';
    const orderTypeVal: OrderType = draft.orderType ?? 'OFF';
    const hasCustomSnap =
      Boolean(draft.snapshotUrl?.trim()) &&
      !isDefaultSignalImageUrl(draft.snapshotUrl);
    const resolvedSnapshotUrl = (
      hasCustomSnap
        ? draft.snapshotUrl!.trim()
        : getDefaultSignalImage(draft.side, draft.symbol, orderTypeVal)
    ).slice(0, 500);
    const cleanNotes = (draft.notes.trim() || 'Manage Your Risk').slice(0, 1000);

    const draftPips = calculateTradePipsSummary(
      draft.symbol,
      draft.side,
      draft.entryPrice,
      draft.stopLoss,
      cleanTp1,
      cleanTp2
    );
    const draftAutoFlags = {
      autoTriggerAlerts: true,
      autoProfitAlertEnabled: true,
      autoProfitPips: draftPips.suggestedProfitAlertPips,
      autoProfitMoveSlBe: false,
      autoNearTp1Enabled: Boolean(cleanTp1),
      autoNearTp2Enabled: Boolean(cleanTp2),
      autoNearTpBufferPips: draftPips.suggestedNearTpBufferPips,
    };

    try {
      const batch = writeBatch(db);
      if (isVip) {
        batch.set(doc(db, 'sharedTrades', tradeId), {
          id: tradeId,
          authorId: firebaseUser.uid,
          authorName: profile.traderHandle.slice(0, 60),
          symbol: draft.symbol.slice(0, 20),
          side: draft.side,
          orderType: orderTypeVal,
          timeframe: draft.timeframe,
          entryPrice: VIP_LOCKED_TRADE_VALUE,
          stopLoss: VIP_LOCKED_TRADE_VALUE,
          tp1: VIP_LOCKED_TRADE_VALUE,
          tp2: VIP_LOCKED_TRADE_VALUE,
          riskPct: (draft.riskPct || 'Off').slice(0, 16),
          status: 'ACTIVE',
          setupType: draft.setupType,
          notes: VIP_MASKED_NOTES,
          isVip: true,
          snapshotUrl: null,
          outcomeImageUrl: null,
          telegramTarget: resolvedTarget,
          ...draftAutoFlags,
          likesCount: 0,
          copiedCount: 0,
          timelineCount: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'vipPayloads', tradeId), {
          id: tradeId,
          tradeId,
          entryPrice: draft.entryPrice.slice(0, 24),
          stopLoss: draft.stopLoss.slice(0, 24),
          ...(cleanTp1 ? { tp1: cleanTp1 } : {}),
          ...(cleanTp2 ? { tp2: cleanTp2 } : {}),
          notes: cleanNotes,
          snapshotUrl: resolvedSnapshotUrl,
          ...(draft.outcomeImageUrl
            ? { outcomeImageUrl: draft.outcomeImageUrl.slice(0, 500) }
            : {}),
          timeline: [
            {
              id: initEventId,
              tradeId,
              authorId: firebaseUser.uid,
              kind: 'PUBLISHED',
              status: 'ACTIVE',
              note: cleanNotes,
              ...(hasCustomSnap ? { imageUrl: resolvedSnapshotUrl } : {}),
              createdAt: Date.now(),
            },
          ],
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(doc(db, 'sharedTrades', tradeId), {
          id: tradeId,
          authorId: firebaseUser.uid,
          authorName: profile.traderHandle.slice(0, 60),
          symbol: draft.symbol.slice(0, 20),
          side: draft.side,
          orderType: orderTypeVal,
          timeframe: draft.timeframe,
          entryPrice: draft.entryPrice.slice(0, 24),
          stopLoss: draft.stopLoss.slice(0, 24),
          ...(cleanTp1 ? { tp1: cleanTp1 } : {}),
          ...(cleanTp2 ? { tp2: cleanTp2 } : {}),
          riskPct: (draft.riskPct || 'Off').slice(0, 16),
          status: 'ACTIVE',
          setupType: draft.setupType,
          notes: cleanNotes,
          snapshotUrl: resolvedSnapshotUrl,
          ...(draft.outcomeImageUrl
            ? { outcomeImageUrl: draft.outcomeImageUrl.slice(0, 500) }
            : {}),
          isVip: false,
          telegramTarget: resolvedTarget,
          ...draftAutoFlags,
          likesCount: 0,
          copiedCount: 0,
          timelineCount: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'sharedTrades', tradeId, 'timeline', initEventId), {
          id: initEventId,
          tradeId,
          authorId: firebaseUser.uid,
          kind: 'PUBLISHED',
          status: 'ACTIVE',
          note: cleanNotes,
          ...(hasCustomSnap ? { imageUrl: resolvedSnapshotUrl } : {}),
          createdAt: serverTimestamp(),
        });
      }
      batch.delete(doc(db, 'ownerDrafts', draft.id));
      await batch.commit();
      showToast(`Published ${isVip ? 'VIP ' : ''}${draft.symbol} live`);

      if (notifyTelegram) {
        await handleBroadcastTradeAlert(
          {
            id: tradeId,
            authorId: firebaseUser.uid,
            authorName: profile.traderHandle,
            symbol: draft.symbol,
            side: draft.side,
            orderType: orderTypeVal,
            timeframe: draft.timeframe,
            entryPrice: draft.entryPrice,
            stopLoss: draft.stopLoss,
            ...(cleanTp1 ? { tp1: cleanTp1 } : {}),
            ...(cleanTp2 ? { tp2: cleanTp2 } : {}),
            riskPct: draft.riskPct || 'Off',
            status: 'ACTIVE',
            setupType: draft.setupType,
            notes: draft.notes,
            snapshotUrl: resolvedSnapshotUrl,
            outcomeImageUrl: draft.outcomeImageUrl,
            isVip,
            isUnlocked: true,
            telegramTarget: resolvedTarget,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            copiedCount: 0,
            likes: 0,
          },
          'NEW_TRADE',
          true,
          includeLinks,
          false,
          resolvedTarget
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const handleDeleteDraft = async (draftId: string) => {
    if (!isAdmin) return;
    const path = `ownerDrafts/${draftId}`;
    try {
      await deleteDoc(doc(db, 'ownerDrafts', draftId));
      showToast('Deleted private draft');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  // Owner-only VIP Member management handlers
  const handleUpdateVipTelegramInfo = async (
    uid: string,
    telegramUsername: string
  ) => {
    if (!isAdmin) return;
    const path = `vipMembers/${uid}`;
    const cleanUser = telegramUsername.trim().replace(/^@+/, '').slice(0, 58);
    try {
      await updateDoc(doc(db, 'vipMembers', uid), {
        telegramUsername: cleanUser ? `@${cleanUser}`.slice(0, 60) : '',
        updatedAt: serverTimestamp(),
      });
      showToast('Saved VIP member Telegram details');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleUpdateVipStatus = async (
    uid: string,
    status: VipStatus,
    durationDays?: number,
    telegramUsernameOverride?: string
  ) => {
    if (!isAdmin) return;
    const path = `vipMembers/${uid}`;
    const member = vipMembersRef.current.find((m) => m.uid === uid);
    const cleanTgUser = (
      telegramUsernameOverride ??
      member?.telegramUsername ??
      ''
    )
      .trim()
      .replace(/^@+/, '')
      .slice(0, 58);
    const formattedTgUser = cleanTgUser ? `@${cleanTgUser}`.slice(0, 60) : undefined;
    const cleanTgId = (member?.telegramUserId ?? '')
      .trim()
      .replace(/[^\d]/g, '')
      .slice(0, 32);

    const expiresAtMs =
      status === 'APPROVED'
        ? durationDays && durationDays > 0
          ? Date.now() + durationDays * 86_400_000
          : 0
        : undefined;
    const memberLabel =
      member?.displayName || member?.traderHandle || 'VIP Member';

    if (status === 'REVOKED') {
      const res = await dispatchTelegramPayload(
        {
          alertType: 'VIP_REVOKE',
          memberUid: uid,
          displayName: memberLabel,
          email: member?.email,
          telegramUsername: formattedTgUser,
          telegramUserId: cleanTgId || undefined,
          telegramInviteLink: member?.telegramInviteLink,
          durationDays: 0,
          expiresAtMs: member?.expiresAtMs ?? Date.now(),
          targetChannel: 'VIP_ONLY',
        },
        {
          symbol: 'VIP',
          fallbackHeadline: `VIP Revoked: ${memberLabel}`,
        },
        {
          silentWhenUnconfigured: true,
          suppressOutcomeToast: true,
        }
      );
      if (!res?.websiteRevoked) return;

      if (!res.telegramRemoved) {
        showToast(
          `Website VIP access revoked, but Telegram removal failed. ${
            res.vipTelegramError ||
            'Retry Telegram removal from the owner dashboard.'
          }`
        );
        return;
      }

      const followUpIssues = [
        !res.telegramInviteRevoked
          ? 'The VIP invite link still needs revoking.'
          : '',
        !res.telegramJoinRequestCleared
          ? 'A pending join request may still need declining.'
          : '',
        res.telegramNotificationSent === false
          ? res.telegramNotificationError || 'The member notification was not delivered.'
          : '',
        res.telegramRevocationResultSaved === false
          ? res.telegramRevocationResultError ||
            'The Telegram result could not be saved; retry from the owner dashboard.'
          : '',
        res.vipTelegramError || '',
      ].filter(Boolean);
      showToast(
        `Website VIP access revoked and Telegram removal confirmed for ${memberLabel}.${
          followUpIssues.length ? ` ${followUpIssues.join(' ')}` : ''
        }`
      );
      return;
    }

    try {
      const vipStatusUpdate =
        status === 'APPROVED'
          ? buildVipApprovalDocumentUpdate(
              {
                expiresAtMs: expiresAtMs ?? 0,
                telegramUsername: formattedTgUser,
                telegramUserId: cleanTgId || undefined,
              },
              deleteField()
            )
          : {
              status,
              ...(expiresAtMs !== undefined ? { expiresAtMs } : {}),
              ...(formattedTgUser ? { telegramUsername: formattedTgUser } : {}),
              ...(cleanTgId ? { telegramUserId: cleanTgId } : {}),
            };
      await updateDoc(doc(db, 'vipMembers', uid), {
        ...vipStatusUpdate,
        updatedAt: serverTimestamp(),
      });

      if (status === 'APPROVED') {
        const res = await dispatchTelegramPayload(
          buildVipApprovalDispatchPayload({
            memberUid: uid,
            displayName: memberLabel,
            email: member?.email,
            telegramUsername: formattedTgUser,
            telegramUserId: cleanTgId || undefined,
            telegramInviteLink: member?.telegramInviteLink,
            durationDays: durationDays ?? 0,
            expiresAtMs: expiresAtMs ?? 0,
          }),
          {
            symbol: 'VIP',
            fallbackHeadline: `VIP Welcome: ${memberLabel}`,
          },
          { silentWhenUnconfigured: true }
        );

        if (
          res &&
          (res.telegramInviteLink || res.telegramWelcomeDmSent)
        ) {
          await updateDoc(doc(db, 'vipMembers', uid), {
            ...(res.telegramInviteLink
              ? {
                  telegramInviteLink: res.telegramInviteLink.slice(0, 200),
                  telegramInviteLinkMode: 'JOIN_REQUEST',
                }
              : {}),
            ...(res.telegramWelcomeDmSent
              ? { telegramWelcomeSentAt: Date.now() }
              : {}),
            updatedAt: serverTimestamp(),
          });
        }

        const planLabel =
          durationDays && durationDays > 0
            ? `${durationDays} days`
            : 'Lifetime VIP';
        const telegramResult = res?.telegramInviteLink
          ? res.telegramWelcomeDmSent
            ? 'fresh membership invite and private welcome sent'
            : 'fresh membership invite ready'
          : res?.vipTelegramError
          ? `Telegram access needs attention: ${res.vipTelegramError}`
          : 'Telegram invite could not be confirmed';
        showToast(`Approved ${memberLabel} (${planLabel}) — ${telegramResult}`);
      } else if (status === 'EXPIRED') {
        const res = await dispatchTelegramPayload(
          {
            alertType: 'VIP_EXPIRED',
            memberUid: uid,
            displayName: memberLabel,
            email: member?.email,
            telegramUsername: formattedTgUser,
            telegramUserId: cleanTgId || undefined,
            telegramInviteLink: member?.telegramInviteLink,
            durationDays: 0,
            expiresAtMs: member?.expiresAtMs ?? Date.now(),
            targetChannel: 'VIP_ONLY',
          },
          {
            symbol: 'VIP',
            fallbackHeadline: `VIP Expired: ${memberLabel}`,
          },
          { silentWhenUnconfigured: true }
        );

        if (res?.telegramKicked) {
          await updateDoc(doc(db, 'vipMembers', uid), {
            telegramWelcomeSentAt: deleteField(),
            telegramInviteLink: deleteField(),
            telegramInviteLinkMode: deleteField(),
            updatedAt: serverTimestamp(),
          });
        }

        showToast(
          res?.telegramKicked
            ? `VIP expired for ${memberLabel} — removed from website & Telegram VIP channel`
            : res?.vipTelegramError
              ? `Website VIP expired (${res.vipTelegramError})`
              : 'VIP member updated to EXPIRED'
        );
      } else {
        showToast(`VIP member updated to ${status}`);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleRefreshVipInviteLink = async (uid: string) => {
    if (!isAdmin) return;
    const member = vipMembersRef.current.find((m) => m.uid === uid);
    if (!member || member.status !== 'APPROVED') return;
    const path = `vipMembers/${uid}`;
    const memberLabel = member.displayName || member.traderHandle || 'VIP Member';
    const daysLeft =
      member.expiresAtMs && member.expiresAtMs > 0
        ? Math.max(1, Math.ceil((member.expiresAtMs - Date.now()) / 86_400_000))
        : 0;
    try {
      const res = await dispatchTelegramPayload(
        {
          alertType: 'VIP_APPROVED',
          memberUid: uid,
          displayName: memberLabel,
          email: member.email,
          telegramUsername: member.telegramUsername,
          telegramUserId: member.telegramUserId,
          telegramInviteLink: member.telegramInviteLink,
          reuseInviteLink: false,
          approveJoinRequest: true,
          durationDays: daysLeft,
          expiresAtMs: member.expiresAtMs ?? 0,
          targetChannel: 'VIP_ONLY',
        },
        {
          symbol: 'VIP',
          fallbackHeadline: `VIP Link Refreshed: ${memberLabel}`,
        },
        { silentWhenUnconfigured: false }
      );
      if (res?.telegramInviteLink) {
        await updateDoc(doc(db, 'vipMembers', uid), {
          telegramInviteLink: res.telegramInviteLink.slice(0, 200),
          telegramInviteLinkMode: 'JOIN_REQUEST',
          ...(res.telegramWelcomeDmSent
            ? { telegramWelcomeSentAt: Date.now() }
            : {}),
          updatedAt: serverTimestamp(),
        });
        showToast(
          res.vipTelegramError
            ? `Fresh invite issued for ${memberLabel}, but Telegram needs attention: ${res.vipTelegramError}`
            : res.telegramWelcomeDmSent
            ? `Fresh membership invite created & sent to ${memberLabel}`
            : member.telegramUserId || res.resolvedTelegramUserId
            ? `Fresh membership invite saved for ${memberLabel}; share it with them`
            : `Fresh invite saved for ${memberLabel}; if Telegram still says expired, add their numeric TG ID under Edit TG and reissue`
        );
      } else if (res?.vipTelegramError) {
        showToast(`Could not create VIP link: ${res.vipTelegramError}`);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  // Owner background expiration sweep: removes expired VIP members from website & Telegram VIP channel
  useEffect(() => {
    if (!authReady || !isAdmin || !firebaseUser || vipMembers.length === 0) {
      return;
    }
    const expiredMembers = vipMembers.filter(
      (m) =>
        (m.status === 'APPROVED' || m.status === 'EXPIRED') &&
        typeof m.expiresAtMs === 'number' &&
        m.expiresAtMs > 0 &&
        nowMs >= m.expiresAtMs &&
        !(
          m.status === 'EXPIRED' &&
          m.telegramRemovalStatus === 'REMOVED' &&
          m.telegramNotificationSent === true &&
          m.telegramInviteRevoked === true
        )
    );
    if (expiredMembers.length === 0) return;

    expiredMembers.forEach((m) => {
      const lockKey = `owner_exp_${m.uid}_${m.expiresAtMs}`;
      if (vipExpireSweepLockRef.current.has(lockKey)) return;
      if ((vipExpireRetryAtRef.current.get(lockKey) ?? 0) > nowMs) return;
      vipExpireSweepLockRef.current.add(lockKey);

      void (async () => {
        try {
          const res = await dispatchTelegramPayload(
            {
              alertType: 'VIP_EXPIRED',
              memberUid: m.uid,
              displayName: m.displayName || m.traderHandle || 'VIP Member',
              email: m.email,
              telegramUsername: m.telegramUsername,
              telegramUserId: m.telegramUserId,
              telegramInviteLink: m.telegramInviteLink,
              durationDays: 0,
              expiresAtMs: m.expiresAtMs,
              targetChannel: 'VIP_ONLY',
            },
            {
              symbol: 'VIP',
              fallbackHeadline: `VIP Expired: ${m.displayName || m.traderHandle}`,
            },
            { silentWhenUnconfigured: true }
          );
          if (res?.telegramKicked) {
            await updateDoc(doc(db, 'vipMembers', m.uid), {
              status: 'EXPIRED',
              telegramWelcomeSentAt: deleteField(),
              telegramInviteLink: deleteField(),
              telegramInviteLinkMode: deleteField(),
              updatedAt: serverTimestamp(),
            });
            vipExpireRetryAtRef.current.delete(lockKey);
            showToast(
              `VIP expired for ${m.displayName} — removed from website & Telegram VIP channel`
            );
          } else {
            vipExpireRetryAtRef.current.set(lockKey, Date.now() + 60_000);
            vipExpireSweepLockRef.current.delete(lockKey);
            showToast(
              `VIP expired for ${m.displayName} — website access is blocked; Telegram removal pending${
                res?.vipTelegramError ? `: ${res.vipTelegramError}` : ''
              }`
            );
          }
        } catch (err) {
          vipExpireRetryAtRef.current.set(lockKey, Date.now() + 60_000);
          vipExpireSweepLockRef.current.delete(lockKey);
          console.warn('Auto VIP expiration sweep error:', err);
        }
      })();
    });
  }, [
    authReady,
    isAdmin,
    firebaseUser,
    vipMembers,
    nowMs,
    dispatchTelegramPayload,
    showToast,
  ]);

  const handleDeleteVipMember = async (uid: string) => {
    if (!isAdmin) return;
    const path = `vipMembers/${uid}`;
    const member = vipMembersRef.current.find((m) => m.uid === uid);
    try {
      let kickedRes:
        | {
            telegramKicked?: boolean;
            vipTelegramError?: string;
          }
        | null = null;
      if (
        member &&
        (member.status === 'APPROVED' ||
          member.telegramUserId ||
          member.telegramInviteLink ||
          member.telegramUsername)
      ) {
        kickedRes = await dispatchTelegramPayload(
          {
            alertType: 'VIP_REVOKE',
            memberUid: uid,
            displayName: member.displayName || member.traderHandle || 'VIP Member',
            email: member.email,
            telegramUsername: member.telegramUsername,
            telegramUserId: member.telegramUserId,
            telegramInviteLink: member.telegramInviteLink,
            declineJoinRequest: true,
            durationDays: 0,
            expiresAtMs: member.expiresAtMs ?? Date.now(),
            targetChannel: 'VIP_ONLY',
          },
          {
            symbol: 'VIP',
            fallbackHeadline: `VIP Removed: ${member.displayName || member.traderHandle}`,
          },
          { silentWhenUnconfigured: true }
        );
      }

      const needsTelegramRemoval = Boolean(
        member &&
          (member.status === 'APPROVED' ||
            member.telegramUserId ||
            member.telegramInviteLink ||
            member.telegramUsername)
      );
      if (needsTelegramRemoval && !kickedRes?.telegramKicked) {
        await updateDoc(doc(db, 'vipMembers', uid), {
          status: 'REVOKED',
          updatedAt: serverTimestamp(),
        });
        showToast(
          `Website access revoked, but Telegram removal could not be confirmed${
            kickedRes?.vipTelegramError ? `: ${kickedRes.vipTelegramError}` : ''
          }. The record was kept so you can retry.`
        );
        return;
      }

      await deleteDoc(doc(db, 'vipMembers', uid));
      showToast(
        kickedRes?.telegramKicked
          ? 'Removed VIP member from website & Telegram VIP channel'
          : kickedRes?.vipTelegramError
          ? `Removed from website (${kickedRes.vipTelegramError})`
          : 'Removed VIP member record'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const handleCreateVipInvite = async (
    durationDays: number,
    customCode?: string
  ) => {
    if (!firebaseUser || !isAdmin) return;
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const randSuffix = Array.from({ length: 6 }, () =>
      alphabet[Math.floor(Math.random() * alphabet.length)]
    ).join('');
    const code = (customCode?.trim().toUpperCase() || `FBM-${randSuffix}`).slice(
      0,
      32
    );
    if (!/^[A-Z0-9_-]{4,32}$/.test(code)) {
      throw new Error('Code must be 4–32 uppercase characters.');
    }
    const safeDays = Math.max(0, Math.min(3650, Math.round(durationDays)));
    const path = `vipInvites/${code}`;
    try {
      await setDoc(doc(db, 'vipInvites', code), {
        code,
        durationDays: safeDays,
        used: false,
        createdBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
      });
      showToast(`Created VIP invite code ${code}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleDeleteVipInvite = async (code: string) => {
    if (!isAdmin) return;
    const path = `vipInvites/${code}`;
    try {
      await deleteDoc(doc(db, 'vipInvites', code));
      showToast(`Deleted invite code ${code}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  // Owner-only Economic Calendar handlers
  const handleSaveEconomicEvent = async (ev: {
    currency: EventCurrency;
    impact: 'HIGH' | 'MEDIUM';
    title: string;
    scheduledAt: string;
    forecast?: string;
    previous?: string;
    actual?: string;
    actualTone?: EconomicEventTone;
    pauseTrading: boolean;
    notifyTelegram?: boolean;
    includeWebsiteLink?: boolean;
  }) => {
    if (!firebaseUser || !isAdmin) return;
    const eventId = `evt_${Date.now()}_${firebaseUser.uid.slice(0, 4)}`;
    const path = `economicEvents/${eventId}`;
    try {
      await setDoc(doc(db, 'economicEvents', eventId), {
        id: eventId,
        currency: ev.currency,
        impact: ev.impact,
        title: ev.title.slice(0, 120),
        scheduledAt: ev.scheduledAt.slice(0, 40),
        ...(ev.forecast ? { forecast: ev.forecast.slice(0, 32) } : {}),
        ...(ev.previous ? { previous: ev.previous.slice(0, 32) } : {}),
        ...(ev.actual ? { actual: ev.actual.slice(0, 32) } : {}),
        ...(ev.actual && ev.actualTone ? { actualTone: ev.actualTone } : {}),
        pauseTrading: Boolean(ev.pauseTrading),
        notifyTelegram: ev.notifyTelegram !== false,
        includeWebsiteLink: ev.includeWebsiteLink === true,
        updatedAt: serverTimestamp(),
      });
      showToast(
        ev.notifyTelegram !== false
          ? `Scheduled ${ev.currency} macro event and its release-time alert`
          : `Scheduled ${ev.currency} macro event`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleToggleEventPause = async (
    ev: EconomicEvent,
    notifyTelegram = false
  ) => {
    if (!firebaseUser || !isAdmin) return;
    const existingDoc = firestoreEvents.find((fe) => fe.id === ev.id);
    const nextPause = !ev.pauseTrading;
    const path = `economicEvents/${ev.id}`;
    try {
      if (ev.id.startsWith('auto_') && !nextPause && existingDoc) {
        await deleteDoc(doc(db, 'economicEvents', ev.id));
        showToast(`Removed execution hold on ${ev.currency} ${ev.title}`);
        return;
      }
      if (existingDoc) {
        await updateDoc(doc(db, 'economicEvents', ev.id), {
          pauseTrading: nextPause,
          ...(nextPause
            ? { notifyTelegram: Boolean(notifyTelegram) }
            : {}),
          ...(ev.actual ? { actual: ev.actual.slice(0, 32) } : {}),
          ...(ev.actual && ev.actualTone
            ? { actualTone: ev.actualTone }
            : {}),
          updatedAt: serverTimestamp(),
        });
      } else {
        const safeId = ev.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
        if (!safeId) return;
        await setDoc(doc(db, 'economicEvents', safeId), {
          id: safeId,
          currency: ev.currency,
          impact: ev.impact,
          title: ev.title.slice(0, 120),
          scheduledAt: ev.scheduledAt.slice(0, 40),
          ...(ev.forecast ? { forecast: ev.forecast.slice(0, 32) } : {}),
          ...(ev.previous ? { previous: ev.previous.slice(0, 32) } : {}),
          ...(ev.actual ? { actual: ev.actual.slice(0, 32) } : {}),
          ...(ev.actual && ev.actualTone
            ? { actualTone: ev.actualTone }
            : {}),
          pauseTrading: nextPause,
          notifyTelegram: Boolean(notifyTelegram),
          includeWebsiteLink: ev.includeWebsiteLink === true,
          updatedAt: serverTimestamp(),
        });
      }
      showToast(
        nextPause
          ? `Flagged execution hold for ${ev.currency} ${ev.title}`
          : `Cleared execution hold for ${ev.currency} ${ev.title}`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const handleDeleteEconomicEvent = async (eventId: string) => {
    if (!isAdmin) return;
    const path = `economicEvents/${eventId}`;
    try {
      await deleteDoc(doc(db, 'economicEvents', eventId));
      showToast('Removed macro event');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  // Owner-only Market Outlook (deskPosts) handlers
  const handleCreateDeskPost = async (post: {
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
  }) => {
    if (!firebaseUser) {
      showToast('Please sign in to publish market outlook.');
      return;
    }
    if (!isAdmin) {
      showToast('Owner authorization required to publish market outlook.');
      return;
    }
    const postId = `pst_${Date.now()}_${firebaseUser.uid.slice(0, 6)}`;
    const path = `deskPosts/${postId}`;
    const cleanImg =
      post.imageUrl && /^https:\/\//i.test(post.imageUrl.trim())
        ? post.imageUrl.trim().slice(0, 500)
        : undefined;
    const isScheduledPost = Boolean(
      post.isScheduled &&
        post.scheduledPublishAt &&
        post.scheduledPublishAt > Date.now()
    );
    try {
      await setDoc(doc(db, 'deskPosts', postId), {
        id: postId,
        authorId: firebaseUser.uid,
        channelPlatform: post.channelPlatform,
        symbol: post.symbol.slice(0, 20),
        timeframe: post.timeframe,
        ...(post.headline ? { headline: post.headline.slice(0, 140) } : {}),
        body: post.body.slice(0, 1000),
        ...(post.bias ? { bias: post.bias } : {}),
        ...(cleanImg ? { imageUrl: cleanImg } : {}),
        ...(isScheduledPost
          ? {
              isScheduled: true,
              scheduledPublishAt: post.scheduledPublishAt,
              notifyTelegram: post.notifyTelegram !== false,
              telegramTarget: post.telegramTarget ?? 'FREE_ONLY',
            }
          : {
              isScheduled: false,
            }),
        likesCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (isScheduledPost) {
        showToast(
          `Market outlook scheduled for ${new Date(
            post.scheduledPublishAt!
          ).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          })}`
        );
      } else {
        showToast('Published market outlook');

        if (post.notifyTelegram !== false) {
          await dispatchTelegramPayload(
            {
              alertType: 'DESK_POST',
              channelPlatform: post.channelPlatform,
              symbol: post.symbol,
              timeframe: post.timeframe,
              bias: post.bias,
              headline: post.headline,
              body: post.body,
              imageUrl: cleanImg,
              targetChannel: post.telegramTarget ?? 'FREE_ONLY',
            },
            {
              symbol: post.symbol,
              fallbackHeadline: post.headline || `${post.symbol} Market Outlook`,
            },
            { silentWhenUnconfigured: true }
          );
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleUpdateDeskPost = async (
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
  ) => {
    if (!isAdmin) return;
    const path = `deskPosts/${postId}`;
    const cleanImg =
      updates.imageUrl && /^https:\/\//i.test(updates.imageUrl.trim())
        ? updates.imageUrl.trim().slice(0, 500)
        : undefined;
    const isScheduledPost = Boolean(
      updates.isScheduled &&
        updates.scheduledPublishAt &&
        updates.scheduledPublishAt > Date.now()
    );
    try {
      await updateDoc(doc(db, 'deskPosts', postId), {
        channelPlatform: updates.channelPlatform,
        symbol: updates.symbol.slice(0, 20),
        timeframe: updates.timeframe,
        ...(updates.headline
          ? { headline: updates.headline.slice(0, 140) }
          : { headline: deleteField() }),
        body: updates.body.slice(0, 1000),
        ...(updates.bias ? { bias: updates.bias } : { bias: deleteField() }),
        imageUrl: cleanImg ? cleanImg : deleteField(),
        isScheduled: isScheduledPost,
        scheduledPublishAt: isScheduledPost
          ? updates.scheduledPublishAt
          : deleteField(),
        updatedAt: serverTimestamp(),
      });
      showToast('Updated market outlook');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handlePublishScheduledDeskPost = async (post: CommunityPost) => {
    if (!isAdmin) return;
    const path = `deskPosts/${post.id}`;
    try {
      await updateDoc(doc(db, 'deskPosts', post.id), {
        isScheduled: false,
        updatedAt: serverTimestamp(),
      });
      showToast(`Published scheduled outlook for ${post.symbol}`);

      if (post.notifyTelegram !== false) {
        await dispatchTelegramPayload(
          {
            alertType: 'DESK_POST',
            channelPlatform: post.channelPlatform,
            symbol: post.symbol,
            timeframe: post.timeframe,
            bias: post.bias,
            headline: post.headline,
            body: post.body,
            imageUrl: post.imageUrl,
            targetChannel: post.telegramTarget ?? 'FREE_ONLY',
          },
          {
            symbol: post.symbol,
            fallbackHeadline: post.headline || `${post.symbol} Market Outlook`,
          },
          { silentWhenUnconfigured: true }
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  // Auto-publish scheduled market outlooks when their time arrives
  useEffect(() => {
    if (!isAdmin || !authReady) return;
    const checkScheduledOutlooks = () => {
      const now = Date.now();
      for (const p of firestorePosts) {
        if (p.isScheduled && p.scheduledPublishAt && p.scheduledPublishAt <= now) {
          void handlePublishScheduledDeskPost(p);
        }
      }
    };
    checkScheduledOutlooks();
    const interval = setInterval(checkScheduledOutlooks, 30_000);
    return () => clearInterval(interval);
  }, [isAdmin, authReady, firestorePosts]);

  const handleDeleteDeskPost = async (postId: string) => {
    if (!isAdmin) return;
    const path = `deskPosts/${postId}`;
    try {
      await deleteDoc(doc(db, 'deskPosts', postId));
      showToast('Deleted market outlook');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  // Owner-only social channels & subscribers handlers
  const handleUpdateChannel = async (
    channelId: string,
    updates: {
      handle: string;
      url: string;
      description: string;
      followers: number;
      cadence: string;
    }
  ) => {
    if (!isAdmin) return;
    const target = displayedChannels.find((c) => c.id === channelId);
    if (!target) return;

    const path = `socialChannels/${channelId}`;
    try {
      await setDoc(doc(db, 'socialChannels', channelId), {
        id: target.id,
        platform: target.platform,
        handle: updates.handle.slice(0, 80),
        url: updates.url.slice(0, 300),
        description: updates.description.slice(0, 400),
        followers: Math.max(0, updates.followers),
        cadence: updates.cadence.slice(0, 60),
        updatedAt: serverTimestamp(),
      });
      showToast(`Updated ${target.platform} channel`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const handleSyncDefaultChannels = async () => {
    if (!isAdmin) return;
    const path = 'socialChannels';
    try {
      const batch = writeBatch(db);
      INITIAL_SOCIALS.forEach((ch) => {
        batch.set(doc(db, 'socialChannels', ch.id), {
          id: ch.id,
          platform: ch.platform,
          handle: ch.handle.slice(0, 80),
          url: ch.url.slice(0, 300),
          description: ch.description.slice(0, 400),
          followers: ch.followers,
          cadence: ch.cadence.slice(0, 60),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      showToast('Synced social channels to live database');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const handleDeleteSubscriber = async (subId: string) => {
    if (!isAdmin) return;
    const path = `alertSubscribers/${subId}`;
    try {
      await deleteDoc(doc(db, 'alertSubscribers', subId));
      showToast('Removed subscriber');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  // Public & authenticated visitor interactions
  const handleCopyTradeSetup = async (
    trade: SharedTrade,
    customLotNote?: string
  ) => {
    if (trade.isVip && !trade.isUnlocked) {
      showToast('Request VIP access to unlock and copy these trade levels.');
      return;
    }

    const sideLabel =
      trade.orderType === 'LIMIT'
        ? `${trade.side} Limit`
        : trade.orderType === 'MARKET'
        ? `${trade.side} Market`
        : trade.side;
    const hasRisk = Boolean(
      trade.riskPct && trade.riskPct.toLowerCase() !== 'off'
    );

    const detailsBlock = [
      `Pair: ${trade.symbol} (${trade.timeframe})`,
      `Direction: ${sideLabel}`,
      `${trade.orderType === 'LIMIT' ? 'Limit Entry' : 'Entry Price'}: ${trade.entryPrice}`,
      `Stop Loss: ${trade.stopLoss}`,
      trade.tp1 ? `Take Profit 1: ${trade.tp1}` : null,
      trade.tp2 ? `Take Profit 2: ${trade.tp2}` : null,
      hasRisk ? `Suggested Risk: ${trade.riskPct}` : null,
      customLotNote ? customLotNote : null,
    ]
      .filter(Boolean)
      .join('\n');

    const sections = [
      `FBM FOREX — ${trade.symbol} (${sideLabel})`,
      `Published by @${trade.authorName} on the ${trade.timeframe} timeframe.`,
      detailsBlock,
      trade.notes ? `Trade Notes:\n${trade.notes}` : null,
    ].filter(Boolean);

    if (navigator.clipboard) {
      navigator.clipboard.writeText(sections.join('\n\n')).catch(() => {});
    }
    showToast(`Copied ${trade.symbol} trade levels to clipboard`);

    if (firebaseUser?.emailVerified) {
      const path = `sharedTrades/${trade.id}`;
      try {
        await updateDoc(doc(db, 'sharedTrades', trade.id), {
          copiedCount: trade.copiedCount + 1,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  };

  const handleToggleLikeTrade = async (trade: SharedTrade) => {
    if (!firebaseUser) {
      handleOpenAuth('login');
      showToast('Sign in to like trade setups');
      return;
    }

    const path = `sharedTrades/${trade.id}/likes/${firebaseUser.uid}`;
    const tradeRef = doc(db, 'sharedTrades', trade.id);
    const likeRef = doc(db, 'sharedTrades', trade.id, 'likes', firebaseUser.uid);
    const wasLiked = Boolean(trade.liked);

    checkedTradeLikesRef.current.add(trade.id);
    setLikedTradeIds((prev) => {
      const next = new Set(prev);
      if (wasLiked) next.delete(trade.id);
      else next.add(trade.id);
      return next;
    });

    try {
      const batch = writeBatch(db);
      if (wasLiked) {
        batch.delete(likeRef);
        batch.update(tradeRef, {
          likesCount: Math.max(0, trade.likes - 1),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(likeRef, {
          uid: firebaseUser.uid,
          createdAt: serverTimestamp(),
        });
        batch.update(tradeRef, {
          likesCount: trade.likes + 1,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (err) {
      setLikedTradeIds((prev) => {
        const next = new Set(prev);
        if (wasLiked) next.add(trade.id);
        else next.delete(trade.id);
        return next;
      });
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const handleToggleSaveTrade = async (trade: SharedTrade) => {
    if (!firebaseUser) {
      handleOpenAuth('login');
      showToast('Sign in to bookmark trades to your journal');
      return;
    }
    if (!firebaseUser.emailVerified) {
      showToast('Verified email required to save trades.');
      return;
    }
    const ref = doc(db, 'userProfiles', firebaseUser.uid, 'journal', trade.id);
    const existing = journalEntries[trade.id];
    const path = `userProfiles/${firebaseUser.uid}/journal/${trade.id}`;
    try {
      if (existing) {
        if (existing.bookmarked && !existing.taken) {
          await deleteDoc(ref);
          showToast(`Removed ${trade.symbol} from saved trades`);
        } else {
          await updateDoc(ref, {
            bookmarked: !existing.bookmarked,
            updatedAt: serverTimestamp(),
          });
          showToast(
            existing.bookmarked
              ? `Unbookmarked ${trade.symbol}`
              : `Bookmarked ${trade.symbol}`
          );
        }
      } else {
        await setDoc(ref, {
          uid: firebaseUser.uid,
          tradeId: trade.id,
          symbol: trade.symbol.slice(0, 20),
          side: trade.side,
          timeframe: trade.timeframe,
          bookmarked: true,
          taken: false,
          outcome: 'OPEN',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        showToast(`Saved ${trade.symbol} to your journal`);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const handleSaveJournalEntry = async (
    trade: SharedTrade,
    entry: {
      bookmarked: boolean;
      taken: boolean;
      outcome: JournalOutcome;
      personalPips?: number;
      lotSize?: string;
      note?: string;
    }
  ) => {
    if (!firebaseUser) {
      handleOpenAuth('login');
      return;
    }
    if (!firebaseUser.emailVerified) {
      showToast('Verified email required to log trades.');
      return;
    }
    const ref = doc(db, 'userProfiles', firebaseUser.uid, 'journal', trade.id);
    const existing = journalEntries[trade.id];
    const path = `userProfiles/${firebaseUser.uid}/journal/${trade.id}`;
    const cleanPips =
      typeof entry.personalPips === 'number' && Number.isFinite(entry.personalPips)
        ? Math.max(-10000, Math.min(10000, entry.personalPips))
        : undefined;
    const cleanLot = entry.lotSize?.trim().slice(0, 20) || undefined;
    const cleanNote = entry.note?.trim().slice(0, 600) || undefined;
    try {
      if (existing) {
        await updateDoc(ref, {
          symbol: trade.symbol.slice(0, 20),
          side: trade.side,
          timeframe: trade.timeframe,
          bookmarked: Boolean(entry.bookmarked),
          taken: Boolean(entry.taken),
          outcome: entry.outcome,
          personalPips: cleanPips !== undefined ? cleanPips : deleteField(),
          lotSize: cleanLot ? cleanLot : deleteField(),
          note: cleanNote ? cleanNote : deleteField(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          uid: firebaseUser.uid,
          tradeId: trade.id,
          symbol: trade.symbol.slice(0, 20),
          side: trade.side,
          timeframe: trade.timeframe,
          bookmarked: Boolean(entry.bookmarked),
          taken: Boolean(entry.taken),
          outcome: entry.outcome,
          ...(cleanPips !== undefined ? { personalPips: cleanPips } : {}),
          ...(cleanLot ? { lotSize: cleanLot } : {}),
          ...(cleanNote ? { note: cleanNote } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      showToast(`Saved ${trade.symbol} journal log`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const handleDeleteJournalEntry = async (tradeId: string) => {
    if (!firebaseUser) return;
    const path = `userProfiles/${firebaseUser.uid}/journal/${tradeId}`;
    try {
      await deleteDoc(
        doc(db, 'userProfiles', firebaseUser.uid, 'journal', tradeId)
      );
      showToast('Removed trade from personal journal');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const handleToggleLikePost = async (post: CommunityPost) => {
    if (!firebaseUser) {
      handleOpenAuth('login');
      showToast('Sign in to like market outlook');
      return;
    }

    const path = `deskPosts/${post.id}/likes/${firebaseUser.uid}`;
    const postRef = doc(db, 'deskPosts', post.id);
    const likeRef = doc(db, 'deskPosts', post.id, 'likes', firebaseUser.uid);
    const wasLiked = Boolean(post.liked);

    checkedPostLikesRef.current.add(post.id);
    setLikedPostIds((prev) => {
      const next = new Set(prev);
      if (wasLiked) next.delete(post.id);
      else next.add(post.id);
      return next;
    });

    try {
      const batch = writeBatch(db);
      if (wasLiked) {
        batch.delete(likeRef);
        batch.update(postRef, {
          likesCount: Math.max(0, post.likes - 1),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(likeRef, {
          uid: firebaseUser.uid,
          createdAt: serverTimestamp(),
        });
        batch.update(postRef, {
          likesCount: post.likes + 1,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (err) {
      setLikedPostIds((prev) => {
        const next = new Set(prev);
        if (wasLiked) next.add(post.id);
        else next.delete(post.id);
        return next;
      });
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const handleToggleFollow = async (channelId: string) => {
    if (!firebaseUser) {
      handleOpenAuth('login');
      showToast('Sign in to follow channels');
      return;
    }

    const path = `userProfiles/${firebaseUser.uid}/follows/${channelId}`;
    const isCurrentlyFollowing = followedChannelIds.has(channelId);
    try {
      if (isCurrentlyFollowing) {
        await deleteDoc(
          doc(db, 'userProfiles', firebaseUser.uid, 'follows', channelId)
        );
      } else {
        await setDoc(
          doc(db, 'userProfiles', firebaseUser.uid, 'follows', channelId),
          {
            uid: firebaseUser.uid,
            channelId,
            createdAt: serverTimestamp(),
          }
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  // Timed Live Q&A Chat Handlers
  const handleCreateChatSession = async (input: {
    title: string;
    topic: string;
    durationMinutes: number;
    notifyTelegram?: boolean;
  }) => {
    if (!firebaseUser || !profile || !isAdmin) return;
    const sessionId = `chat_${Date.now()}_${firebaseUser.uid.slice(0, 6)}`;
    const safeMins = Math.max(1, Math.min(240, Math.round(input.durationMinutes)));
    const expiresAtMs = Date.now() + safeMins * 60_000;
    const msgId = `msg_${Date.now()}_${firebaseUser.uid.slice(0, 6)}`;
    const safeHandle = (profile.traderHandle || profile.displayName || 'DeskOwner').trim().slice(0, 60) || 'DeskOwner';
    const path = `liveChatSessions/${sessionId}`;

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'liveChatSessions', sessionId), {
        id: sessionId,
        ownerId: firebaseUser.uid,
        ownerName: safeHandle,
        title: input.title.trim().slice(0, 100),
        topic: input.topic.trim().slice(0, 300),
        durationMinutes: safeMins,
        expiresAtMs,
        extensionCount: 0,
        status: 'LIVE',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'liveChatSessions', sessionId, 'messages', msgId), {
        id: msgId,
        sessionId,
        senderId: firebaseUser.uid,
        senderName: safeHandle,
        senderRole: 'OWNER',
        kind: 'SYSTEM',
        body: `Live Q&A opened for ${safeMins} minute${
          safeMins === 1 ? '' : 's'
        }. Ask your trading questions below.`,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setSelectedChatSessionId(sessionId);
      showToast(`Started ${safeMins}-minute Live Q&A chat group`);

      if (input.notifyTelegram !== false) {
        await dispatchTelegramPayload(
          {
            alertType: 'LIVE_CHAT',
            chatEvent: 'STARTED',
            sessionId,
            title: input.title.trim(),
            topic: input.topic.trim(),
            durationMinutes: safeMins,
          },
          {
            symbol: 'LIVE_QA',
            fallbackHeadline: `Live Q&A (${safeMins}m): ${input.title.trim()}`,
          },
          { silentWhenUnconfigured: true }
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleExtendChatSession = async (
    session: LiveChatSession,
    extraMinutes: number
  ) => {
    if (!firebaseUser || !profile || !isAdmin) return;
    const safeExtra = Math.max(1, Math.min(240, Math.round(extraMinutes)));
    const nextExpiresAtMs =
      Math.max(Date.now(), session.expiresAtMs) + safeExtra * 60_000;
    const nextDuration = Math.min(480, session.durationMinutes + safeExtra);
    const nextExtCount = Math.min(100, session.extensionCount + 1);
    const sysId = `msg_${Date.now()}_${firebaseUser.uid.slice(0, 6)}`;
    const safeHandle = (profile.traderHandle || profile.displayName || 'DeskOwner').trim().slice(0, 60) || 'DeskOwner';
    const path = `liveChatSessions/${session.id}`;

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'liveChatSessions', session.id), {
        durationMinutes: nextDuration,
        expiresAtMs: nextExpiresAtMs,
        extensionCount: nextExtCount,
        status: 'LIVE',
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'liveChatSessions', session.id, 'messages', sysId), {
        id: sysId,
        sessionId: session.id,
        senderId: firebaseUser.uid,
        senderName: safeHandle,
        senderRole: 'OWNER',
        kind: 'SYSTEM',
        body: `Owner extended this live Q&A session by +${safeExtra} minute${
          safeExtra === 1 ? '' : 's'
        }.`,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      showToast(`Extended "${session.title}" by +${safeExtra} min`);

      await dispatchTelegramPayload(
        {
          alertType: 'LIVE_CHAT',
          chatEvent: 'EXTENDED',
          sessionId: session.id,
          title: session.title,
          topic: session.topic,
          extraMinutes: safeExtra,
        },
        {
          symbol: 'LIVE_QA',
          fallbackHeadline: `Live Q&A Extended (+${safeExtra}m): ${session.title}`,
        },
        { silentWhenUnconfigured: true }
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleEndChatSession = async (session: LiveChatSession) => {
    if (!firebaseUser || !profile || !isAdmin) return;
    const sysId = `msg_${Date.now()}_${firebaseUser.uid.slice(0, 6)}`;
    const safeHandle = (profile.traderHandle || profile.displayName || 'DeskOwner').trim().slice(0, 60) || 'DeskOwner';
    const path = `liveChatSessions/${session.id}`;

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'liveChatSessions', session.id), {
        status: 'ENDED',
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'liveChatSessions', session.id, 'messages', sysId), {
        id: sysId,
        sessionId: session.id,
        senderId: firebaseUser.uid,
        senderName: safeHandle,
        senderRole: 'OWNER',
        kind: 'SYSTEM',
        body: 'Owner ended this live Q&A session.',
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      showToast(`Ended "${session.title}"`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleDeleteChatSession = async (sessionId: string) => {
    if (!isAdmin) return;
    const path = `liveChatSessions/${sessionId}`;
    try {
      await deleteDoc(doc(db, 'liveChatSessions', sessionId));
      if (selectedChatSessionId === sessionId) {
        setSelectedChatSessionId(null);
      }
      showToast('Removed Q&A session');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const handleUploadChatImage = useCallback(
    async (file: File): Promise<string> => {
      if (!firebaseUser) {
        handleOpenAuth('login');
        throw new Error('Sign in to upload screenshots.');
      }
      if (!firebaseUser.emailVerified) {
        throw new Error('A verified email account is required to upload images.');
      }
      const token = await firebaseUser.getIdToken();
      return uploadImageToCloudinary(file, 'chat', token);
    },
    [firebaseUser]
  );

  const handleUploadOwnerImage = useCallback(
    async (file: File, purpose: CloudinaryUploadPurpose): Promise<string> => {
      if (!firebaseUser || !isAdmin) {
        throw new Error('Owner authentication required.');
      }
      const token = await firebaseUser.getIdToken();
      return uploadImageToCloudinary(file, purpose, token);
    },
    [firebaseUser, isAdmin]
  );

  const handleUploadModalChartImage = useCallback(
    async (file: File, kind: 'before' | 'after'): Promise<string> => {
      if (!firebaseUser || !isAdmin) {
        throw new Error('Owner authentication required.');
      }
      const token = await firebaseUser.getIdToken();
      return uploadChartImageToStorage(file, kind, token);
    },
    [firebaseUser, isAdmin]
  );

  const handleSendChatMessage = async (
    session: LiveChatSession,
    body: string,
    replyTarget?: LiveChatMessage | null,
    imageUrl?: string
  ) => {
    if (!firebaseUser || !profile) {
      handleOpenAuth('login');
      return;
    }
    if (!firebaseUser.emailVerified) {
      showToast('Verified email required to send chat messages.');
      return;
    }
    if (!isAdmin && (session.status !== 'LIVE' || Date.now() >= session.expiresAtMs)) {
      showToast('Timer reached — waiting for owner to extend or end this chat.');
      return;
    }

    const cleanImageUrl =
      imageUrl && /^https:\/\//i.test(imageUrl.trim())
        ? imageUrl.trim().slice(0, 500)
        : undefined;
    const cleanBody = (body.trim() || (cleanImageUrl ? 'Shared a screenshot' : '')).slice(
      0,
      600
    );
    if (!cleanBody) return;

    const msgId = `msg_${Date.now()}_${firebaseUser.uid.slice(0, 6)}`;
    const safeHandle = (profile.traderHandle || profile.displayName || 'Trader').trim().slice(0, 60) || 'Trader';
    const path = `liveChatSessions/${session.id}/messages/${msgId}`;
    try {
      await setDoc(doc(db, 'liveChatSessions', session.id, 'messages', msgId), {
        id: msgId,
        sessionId: session.id,
        senderId: firebaseUser.uid,
        senderName: safeHandle,
        senderRole: isAdmin ? 'OWNER' : 'TRADER',
        kind: 'MESSAGE',
        body: cleanBody,
        ...(replyTarget
          ? {
              replyToAuthor: replyTarget.senderName.slice(0, 60),
              replyToSnippet: replyTarget.body.slice(0, 140),
            }
          : {}),
        ...(cleanImageUrl ? { imageUrl: cleanImageUrl } : {}),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleDeleteChatMessage = async (
    sessionId: string,
    messageId: string
  ) => {
    if (!isAdmin) return;
    const path = `liveChatSessions/${sessionId}/messages/${messageId}`;
    try {
      await deleteDoc(doc(db, 'liveChatSessions', sessionId, 'messages', messageId));
      showToast('Deleted chat message');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const expiredLiveSessions = useMemo(() => {
    return liveChatSessions.filter(
      (s) => s.status === 'LIVE' && nowMs >= s.expiresAtMs
    );
  }, [liveChatSessions, nowMs]);

  const publicLiveBannerSession = useMemo(() => {
    return liveChatSessions.find((s) => s.status === 'LIVE') ?? null;
  }, [liveChatSessions]);

  const handleSetViewMode = (mode: 'public' | 'owner') => {
    if (mode === 'owner' && !isAdmin) return;
    if (mode !== effectiveViewMode) {
      setViewTransitionDir(mode === 'owner' ? 'forward' : 'back');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    setViewMode(mode);
  };

  const openOwnerStudio = () => {
    if (!isAdmin) return;
    if (effectiveViewMode !== 'owner') {
      setViewTransitionDir('forward');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    setViewMode('owner');
  };

  const openOwnerChatTab = () => {
    if (!isAdmin) return;
    setOwnerStudioTab('livechat');
    if (effectiveViewMode !== 'owner') {
      setViewTransitionDir('forward');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    setViewMode('owner');
  };

  const handleOpenJournal = () => {
    if (effectiveViewMode !== 'public') {
      setViewTransitionDir('back');
    }
    setViewMode('public');
    setExternalTradeFilter('SAVED');
    setTimeout(() => {
      setExternalTradeFilter(null);
      document
        .getElementById('trades')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  return (
    <div
      className={`fbm-app-root${
        firebaseUser && !isAdmin ? ' fbm-subscriber-experience' : ''
      }`}
    >
      <TopBar
        profile={profile}
        authReady={authReady}
        isAdmin={isAdmin}
        viewMode={effectiveViewMode}
        colorMode={colorMode}
        onToggleColorMode={handleToggleColorMode}
        onSetViewMode={handleSetViewMode}
        onOpenAuth={handleOpenAuth}
        onOpenShareTrade={handleOpenShareModal}
        onSignOut={handleSignOut}
      />

      {effectiveViewMode === 'owner' && isAdmin ? (
        <div
          key="view-owner"
          className={
            `fbm-app-content ${
              viewTransitionDir === 'forward'
                ? 'fbm-page-forward'
                : 'fbm-page-back'
            }`
          }
        >
        <Suspense
          fallback={
            <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center text-xs text-[#8B97A8]">
              Loading Owner Studio...
            </div>
          }
        >
          <OwnerStudioView
            ownerEmail={firebaseUser?.email ?? ADMIN_EMAIL}
            liveTrades={resolvedFirestoreTrades}
            drafts={ownerDrafts}
            livePosts={firestorePosts}
            channels={displayedChannels}
            hasFirestoreChannels={firestoreChannels.length > 0}
            subscribers={alertSubscribers}
            vipMembers={vipMembers}
            vipInvites={vipInvites}
            economicEvents={displayedEvents}
            manualEventIds={firestoreEvents.map((e) => e.id)}
            calendarSyncMeta={calendarSyncMeta}
            onRefreshCalendar={() => void refreshEconomicCalendar(true)}
            onToggleEventPause={handleToggleEventPause}
            macroAlertAdminStatus={macroAlertAdminStatus}
            macroAlertAdminLoading={macroAlertAdminLoading}
            onRefreshMacroAlertAdmin={handleRefreshMacroAlertAdmin}
            onSaveMacroAlertSettings={handleSaveMacroAlertSettings}
            onRetryMacroAlertDelivery={handleRetryMacroAlertDelivery}
            onSendMacroAlertNow={handleSendMacroAlertNow}
            alertDispatches={alertDispatches}
            alertConfigStatus={alertConfigStatus}
            registeredUserCount={registeredUserCount}
            registeredUserCountLoading={registeredUserCountLoading}
            onRefreshRegisteredUserCount={handleRefreshRegisteredUserCount}
            liveQuotes={liveQuotes}
            tradeTimelines={tradeTimelines}
            soundAlertsEnabled={soundAlertsEnabled}
            browserAlertsEnabled={browserAlertsEnabled}
            onToggleSoundAlerts={handleToggleSoundAlerts}
            onRequestBrowserAlerts={handleRequestBrowserAlerts}
            onToggleAutoTrigger={handleToggleAutoTrigger}
            onSubscribeTimeline={subscribePublicTradeTimeline}
            onUploadOwnerImage={handleUploadOwnerImage}
            onSwitchToPublic={() => handleSetViewMode('public')}
            onOpenPublishModal={handleOpenShareModal}
            onUpdateTradeDetails={handleUpdateTradeDetails}
            onUpdateTradeStatus={handleUpdateStatus}
            onDeleteTrade={handleDeleteTrade}
            onBroadcastTradeAlert={(trade, includeLinks, targetChannelOverride) =>
              handleBroadcastTradeAlert(
                trade,
                'NEW_TRADE',
                false,
                Boolean(includeLinks),
                false,
                targetChannelOverride ?? trade.telegramTarget ?? 'AUTO'
              )
            }
            onBroadcastRecap={handleBroadcastRecap}
            onSendTestAlert={handleSendTestAlert}
            onRefreshAlertStatus={async () => {
              await handleRefreshAlertStatus();
              await pullTelegramReactions(true);
            }}
            onSetupTelegramWebhook={handleSetupTelegramWebhook}
            telegramReactionSyncMeta={telegramReactionSyncMeta}
                                    onSaveDraft={handleSaveDraft}
            onPublishDraft={handlePublishDraft}
            onDeleteDraft={handleDeleteDraft}
            onCreateDeskPost={handleCreateDeskPost}
            onUpdateDeskPost={handleUpdateDeskPost}
            onPublishScheduledDeskPost={handlePublishScheduledDeskPost}
            onDeleteDeskPost={handleDeleteDeskPost}
            onUpdateVipStatus={handleUpdateVipStatus}
            onUpdateVipTelegramInfo={handleUpdateVipTelegramInfo}
            onRefreshVipInviteLink={handleRefreshVipInviteLink}
            onDeleteVipMember={handleDeleteVipMember}
            onCreateVipInvite={handleCreateVipInvite}
            onDeleteVipInvite={handleDeleteVipInvite}
            onSaveEconomicEvent={handleSaveEconomicEvent}
            onDeleteEconomicEvent={handleDeleteEconomicEvent}
            onUpdateChannel={handleUpdateChannel}
            onSyncDefaultChannels={handleSyncDefaultChannels}
            onDeleteSubscriber={handleDeleteSubscriber}
            activeTab={ownerStudioTab}
            onChangeTab={setOwnerStudioTab}
            chatSessions={liveChatSessions}
            selectedChatSessionId={selectedChatSessionId}
            chatMessages={liveChatMessages}
            nowMs={nowMs}
            onSelectChatSession={setSelectedChatSessionId}
            onCreateChatSession={handleCreateChatSession}
            onExtendChatSession={handleExtendChatSession}
            onEndChatSession={handleEndChatSession}
            onDeleteChatSession={handleDeleteChatSession}
            onSendChatMessage={handleSendChatMessage}
            onDeleteChatMessage={handleDeleteChatMessage}
            scheduledCampaigns={scheduledCampaigns}
            campaignMessages={campaignMessages}
            onCreateCampaign={handleCreateCampaign}
            onUpdateCampaign={handleUpdateCampaign}
            onDeleteCampaign={handleDeleteCampaign}
            onSaveCampaignMessage={handleSaveCampaignMessage}
            onDeleteCampaignMessage={handleDeleteCampaignMessage}
            onReorderCampaignMessage={handleReorderCampaignMessage}
            onDispatchCampaignNext={(c) => handleDispatchCampaignNext(c, false)}
          />
        </Suspense>
        </div>
      ) : (
        <div
          key="view-public"
          className={
            `fbm-app-content fbm-public-home ${
              viewTransitionDir === 'back' ? 'fbm-page-back' : 'fbm-fade-in'
            }`
          }
        >
          <main>
            {publicLiveBannerSession && (
              <div
                role="status"
                className={`border-b ${
                  nowMs >= publicLiveBannerSession.expiresAtMs
                    ? 'bg-[#19140C] border-[#F59E0B]/40'
                    : 'bg-[#0E1726] border-[#24344D]'
                }`}
              >
                <div className="max-w-[1200px] mx-auto px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5">
                    {nowMs >= publicLiveBannerSession.expiresAtMs ? (
                      <AlertTriangle
                        className="w-4 h-4 text-[#F59E0B] shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <Radio
                        className="w-4 h-4 text-[#10B981] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span className="font-semibold text-white">
                      {nowMs >= publicLiveBannerSession.expiresAtMs
                        ? `Live Q&A Timer Reached: ${publicLiveBannerSession.title}`
                        : `Owner Live Q&A: ${publicLiveBannerSession.title}`}
                    </span>
                    <span className="font-mono tabular-nums text-[#C5D0DF]">
                      {nowMs >= publicLiveBannerSession.expiresAtMs
                        ? '00:00 · Awaiting Owner Extend/End'
                        : `${formatRemainingCountdown(
                            publicLiveBannerSession.expiresAtMs - nowMs
                          )} left`}
                    </span>
                  </div>
                  <a
                    href="#live-chat"
                    className="font-semibold text-[#3B82F6] hover:text-white transition-colors whitespace-nowrap"
                  >
                    Open Live Q&amp;A Desk
                  </a>
                </div>
              </div>
            )}

            {firebaseUser && profile && !isAdmin && (
              <SubscriberDashboard
                profile={profile}
                trades={displayedTrades}
                journalEntries={journalEntries}
                vipStatus={vipStatus}
                vipExpiresAtMs={vipExpiresAtMs}
                nowMs={nowMs}
                onManageAccount={() => handleOpenAuth('login')}
                onOpenJournal={handleOpenJournal}
              />
            )}

            <HeroSection
              trades={displayedTrades}
              channels={displayedChannels}
              profile={profile}
              isAdmin={isAdmin}
              deskAlerts={deskAlerts}
              soundAlertsEnabled={soundAlertsEnabled}
              browserAlertsEnabled={browserAlertsEnabled}
              onToggleSoundAlerts={handleToggleSoundAlerts}
              onOpenAlertPreferences={() => setAlertPreferencesOpen(true)}
              onRequestBrowserAlerts={handleRequestBrowserAlerts}
              onMarkAlertsRead={handleMarkAlertsRead}
              onOpenOwnerStudio={openOwnerStudio}
              onOpenAuth={handleOpenAuth}
              onSignOut={handleSignOut}
            />

            <AlertPreferencesModal
              isOpen={alertPreferencesOpen}
              isSignedIn={Boolean(firebaseUser)}
              preferences={alertPreferences}
              loadError={alertPreferencesLoadError}
              pushConfigured={webPushConfigured}
              pushSupported={webPushSupported}
              pushSubscribed={webPushSubscribed}
              pushBusy={webPushBusy}
              pushError={webPushError}
              symbols={Array.from(
                new Set(displayedTrades.map((trade) => trade.symbol))
              )
                .sort()
                .slice(0, 30)}
              onClose={() => setAlertPreferencesOpen(false)}
              onOpenAuth={() => handleOpenAuth('signup')}
              onSave={handleSaveAlertPreferences}
              onEnablePush={handleEnableWebPush}
              onDisablePush={handleDisableWebPush}
            />

            <Suspense
              fallback={
                <section
                  id="market-calendar"
                  aria-label="Session Killzones and Economic Calendar"
                  className="fbm-home-calendar border-b border-[#1E2532] bg-[#0B0F16]"
                >
                  <div role="status" className="max-w-[1200px] mx-auto min-h-[420px] p-6 text-xs text-[#8B97A8]">
                    Loading market calendar…
                  </div>
                </section>
              }
            >
              <SessionNewsStrip
                events={displayedEvents}
                syncMeta={calendarSyncMeta}
                onRefreshCalendar={() => void refreshEconomicCalendar(true)}
              />
            </Suspense>

            <Suspense
              fallback={
                <div role="status" className="max-w-[1200px] mx-auto min-h-[420px] p-6 text-xs text-[#8B97A8]">
                  Loading trade desk…
                </div>
              }
            >
              <SharedTradesView
                trades={displayedTrades}
                isAdmin={isAdmin}
                isSignedIn={Boolean(firebaseUser)}
                vipStatus={vipStatus}
                vipExpiresAtMs={vipExpiresAtMs}
                vipInviteLink={vipInviteLink}
                vipTelegramUsername={vipTelegramUsername}
                vipWelcomeSentAt={vipWelcomeSentAt}
                telegramBotUsername={telegramBotUsername}
                currentUserUid={firebaseUser?.uid ?? null}
                nowMs={nowMs}
                externalFilterTab={externalTradeFilter}
                journalEntries={journalEntries}
                liveQuotes={liveQuotes}
                tradeTimelines={tradeTimelines}
                onSubscribeTimeline={subscribePublicTradeTimeline}
                onRequestVipAccess={handleRequestVipAccess}
                onRedeemVipCode={handleRedeemVipCode}
                onToggleSaveTrade={handleToggleSaveTrade}
                onSaveJournalEntry={handleSaveJournalEntry}
                onDeleteJournalEntry={handleDeleteJournalEntry}
                onOpenAuth={handleOpenAuth}
                onOpenOwnerStudio={openOwnerStudio}
                onCopyTradeSetup={handleCopyTradeSetup}
                onToggleLikeTrade={handleToggleLikeTrade}
              />
            </Suspense>

            <Suspense fallback={null}>
              <BrokerRecommendationBanner />
            </Suspense>

            <Suspense
              fallback={
                <div role="status" className="max-w-[1200px] mx-auto p-6 text-xs text-[#8B97A8]">
                  Loading performance analytics…
                </div>
              }
            >
              <PerformanceView trades={displayedTrades} />
            </Suspense>

            <Suspense fallback={null}>
              <StrategySection />
            </Suspense>

            <Suspense
              fallback={
                <div role="status" className="max-w-[1200px] mx-auto p-6 text-xs text-[#8B97A8]">
                  Loading Live Q&amp;A…
                </div>
              }
            >
              <LiveChatView
                sessions={liveChatSessions}
                selectedSessionId={selectedChatSessionId}
                messages={liveChatMessages}
                nowMs={nowMs}
                isSignedIn={Boolean(firebaseUser)}
                isAdmin={isAdmin}
                cloudinaryConfigured={cloudinaryConfigured}
                currentUserHandle={profile?.traderHandle ?? null}
                soundEnabled={soundAlertsEnabled}
                onToggleSound={handleToggleSoundAlerts}
                onSelectSession={setSelectedChatSessionId}
                onUploadImage={handleUploadChatImage}
                onSendMessage={handleSendChatMessage}
                onDeleteMessage={handleDeleteChatMessage}
                onOpenAuth={handleOpenAuth}
                onOpenOwnerChatTab={openOwnerChatTab}
              />
            </Suspense>

            <Suspense fallback={null}>
              <SocialsView
                channels={displayedChannels}
                posts={displayedPosts}
                liveTelegramSubscribers={liveTelegramStats?.freeMemberCount ?? null}
                liveTelegramTitle={liveTelegramStats?.freeTitle ?? null}
                nowMs={nowMs}
                onToggleFollow={handleToggleFollow}
                onToggleLikePost={handleToggleLikePost}
              />
            </Suspense>
          </main>

          <Footer />
        </div>
      )}

      {isAdmin && (
        <Suspense fallback={null}>
          <ShareTradeModal
            isOpen={isShareOpen}
            vipTelegramConfigured={Boolean(alertConfigStatus?.vipTelegramConfigured)}
            onClose={() => setIsShareOpen(false)}
            onUploadChartImage={handleUploadModalChartImage}
            onShare={handleShareTrade}
          />
        </Suspense>
      )}

      {isAdmin && expiredLiveSessions.length > 0 && (
        <Suspense fallback={null}>
          <OwnerChatExpiryAlert
            expiredSessions={expiredLiveSessions}
            onExtendSession={handleExtendChatSession}
            onEndSession={handleEndChatSession}
            onOpenOwnerChatTab={openOwnerChatTab}
          />
        </Suspense>
      )}

      <AuthModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        currentUserEmail={firebaseUser?.email ?? null}
        firebaseUser={firebaseUser}
        isAdmin={isAdmin}
        profile={profile}
        vipStatus={vipStatus}
        vipExpiresAtMs={vipExpiresAtMs}
        vipInviteLink={vipInviteLink}
        vipWelcomeSentAt={vipWelcomeSentAt}
        telegramBotUsername={telegramBotUsername}
        telegramAccount={telegramAccount}
        telegramLinkLoading={telegramLinkLoading}
        telegramLinkError={telegramLinkError}
        nowMs={nowMs}
        authLoading={authLoading}
        authError={authError}
        onClose={() => setAuthModalOpen(false)}
        onGoogleSignIn={handleGoogleSignIn}
        onUpdateHandle={handleUpdateHandle}
        onRequestVipAccess={handleRequestVipAccess}
        onTelegramLinked={(account) => {
          setTelegramAccount(account);
          setTelegramLinkError(null);
          showToast('Telegram account connected successfully.');
        }}
        onRedeemVipCode={handleRedeemVipCode}
        onOpenJournal={handleOpenJournal}
        onSignOut={handleSignOut}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fbm-fade-in fixed ${
            isAdmin && expiredLiveSessions.length > 0 ? 'bottom-64' : 'bottom-5'
          } right-5 z-50 bg-[#151D2B] border border-[#2D3B54] text-white text-xs font-medium px-4 py-2.5 rounded-md shadow-xl`}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
