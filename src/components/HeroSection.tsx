import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowRight,
  Bell,
  BellRing,
  LayoutDashboard,
  Settings2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  DeskAlertFeedItem,
  SharedTrade,
  SocialChannel,
  UserProfile,
} from '../types/trading';

const HERO_MAIN_IMAGE = '/assets/aistudio/IMG_8389_c1d30063.JPG';
const HERO_BADGE_IMAGE =
  '/assets/aistudio/F717EBF7-3A25-4923-9CAB-8B3CC222AA31_15e74a87.PNG';

interface HeroSectionProps {
  trades: SharedTrade[];
  channels: SocialChannel[];
  profile: UserProfile | null;
  isAdmin: boolean;
  deskAlerts?: DeskAlertFeedItem[];
  soundAlertsEnabled?: boolean;
  browserAlertsEnabled?: boolean;
  onToggleSoundAlerts?: () => void;
  onOpenAlertPreferences?: () => void;
  onRequestBrowserAlerts?: () => Promise<void>;
  onMarkAlertsRead?: () => void;
  onOpenOwnerStudio: () => void;
  onOpenAuth: (mode: 'login' | 'signup') => void;
  onSignOut: () => Promise<void>;
}

export const HeroSection: React.FC<HeroSectionProps> = ({
  trades,
  channels,
  profile,
  isAdmin,
  deskAlerts = [],
  soundAlertsEnabled = true,
  browserAlertsEnabled = false,
  onToggleSoundAlerts,
  onOpenAlertPreferences,
  onRequestBrowserAlerts,
  onMarkAlertsRead,
  onOpenOwnerStudio,
  onOpenAuth,
  onSignOut,
}) => {
  const [bannerError, setBannerError] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const alertsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (alertsRef.current && !alertsRef.current.contains(e.target as Node)) {
        setAlertsOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const decided = trades.filter(
    (t) => t.status === 'CLOSED_WIN' || t.status === 'CLOSED_LOSS'
  );
  const pipsScope = trades.filter(
    (t) =>
      t.status === 'TP1_HIT' ||
      t.status === 'CLOSED_WIN' ||
      t.status === 'CLOSED_LOSS'
  );
  const wins = decided.filter((t) => t.status === 'CLOSED_WIN');
  const winRate = decided.length > 0 ? (wins.length / decided.length) * 100 : 0;
  const netPips = pipsScope.reduce(
    (sum, t) => sum + (t.partialPips ?? 0) + (t.resultPips ?? 0),
    0
  );
  const totalReach = channels.reduce((sum, c) => sum + c.followers, 0);
  const unreadCount = deskAlerts.filter((a) => !a.read).length;

  return (
    <section
      id="top"
      className="fbm-home-hero border-b border-[#1E2532] bg-[#090C11]"
    >
      <div className="max-w-[1200px] mx-auto px-6 pt-12 pb-14 lg:pt-16 lg:pb-16 space-y-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="fbm-home-eyebrow flex flex-wrap items-center gap-2 text-xs text-[#8B97A8]">
                <span>FBM FOREX / MARKET DESK</span>
                <span aria-hidden="true">·</span>
                <span>FX &amp; Metals</span>
                {profile && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#C5D0DF]">
                      Signed in as @{profile.traderHandle}
                    </span>
                  </>
                )}
              </div>

              {(onToggleSoundAlerts || deskAlerts.length > 0) && (
                <div className="relative" ref={alertsRef}>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !alertsOpen;
                      setAlertsOpen(next);
                      if (next && unreadCount > 0 && onMarkAlertsRead) {
                        onMarkAlertsRead();
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#C5D0DF] rounded-md transition-colors cursor-pointer"
                  >
                    {unreadCount > 0 ? (
                      <BellRing
                        className="w-3.5 h-3.5 text-[#10B981]"
                        aria-hidden="true"
                      />
                    ) : (
                      <Bell
                        className="w-3.5 h-3.5 text-[#3B82F6]"
                        aria-hidden="true"
                      />
                    )}
                    <span>Desk Alerts</span>
                    {unreadCount > 0 && (
                      <span className="font-mono tabular-nums font-bold text-[#10B981]">
                        {unreadCount}
                      </span>
                    )}
                  </button>

                  {alertsOpen && (
                    <div className="fbm-fade-in absolute left-0 sm:left-auto sm:right-0 mt-2 w-80 bg-[#0D1118] border border-[#253042] rounded-lg shadow-2xl z-30 overflow-hidden">
                      <div className="px-3.5 py-2.5 border-b border-[#1E2532] flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white">
                          Live Desk Alerts
                        </span>
                        <div className="flex items-center gap-2">
                          {onOpenAlertPreferences && (
                            <button
                              type="button"
                              onClick={onOpenAlertPreferences}
                              aria-label="Open alert preferences"
                              title="Alert preferences"
                              className="inline-flex items-center gap-1 text-[11px] text-[#8B97A8] hover:text-white cursor-pointer"
                            >
                              <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
                              Preferences
                            </button>
                          )}
                          {onToggleSoundAlerts && (
                            <button
                              type="button"
                              onClick={onToggleSoundAlerts}
                              className="inline-flex items-center gap-1 text-[11px] text-[#8B97A8] hover:text-white cursor-pointer"
                            >
                              {soundAlertsEnabled ? (
                                <Volume2
                                  className="w-3.5 h-3.5 text-[#10B981]"
                                  aria-hidden="true"
                                />
                              ) : (
                                <VolumeX
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                              )}
                              {soundAlertsEnabled ? 'Sound On' : 'Muted'}
                            </button>
                          )}
                        </div>
                      </div>

                      {onRequestBrowserAlerts &&
                        typeof Notification !== 'undefined' &&
                        !browserAlertsEnabled &&
                        Notification.permission !== 'denied' && (
                          <div className="px-3.5 py-2 bg-[#101622] border-b border-[#1E2532] flex items-center justify-between gap-2">
                            <span className="text-[11px] text-[#A8B4C4]">
                              Get desktop alerts for new calls
                            </span>
                            <button
                              type="button"
                              onClick={onRequestBrowserAlerts}
                              className="px-2 py-1 text-[11px] font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded cursor-pointer whitespace-nowrap"
                            >
                              Enable
                            </button>
                          </div>
                        )}

                      {deskAlerts.length === 0 ? (
                        <div className="px-4 py-6 text-center text-xs text-[#6E7B8F]">
                          New trades, profit updates, and Live Q&amp;A alerts appear here in real time.
                        </div>
                      ) : (
                        <div className="max-h-64 overflow-y-auto divide-y divide-[#18202C]">
                          {deskAlerts.slice(0, 8).map((item) => (
                            <a
                              key={item.id}
                              href={item.href}
                              onClick={() => setAlertsOpen(false)}
                              className="block px-3.5 py-2.5 hover:bg-[#131924] transition-colors space-y-0.5"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-semibold text-white truncate">
                                  {item.title}
                                </span>
                                <span className="text-[10px] font-mono tabular-nums text-[#6E7B8F] shrink-0">
                                  {new Date(item.createdAt).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#8B97A8] line-clamp-2">
                                {item.detail}
                              </p>
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <h1
              className="fbm-home-title font-bold text-white tracking-tight leading-[1.08] max-w-2xl"
              style={{
                fontSize: 'clamp(2.7rem, 5vw, 4.65rem)',
                textWrap: 'balance',
              }}
            >
              Clear thinking. <span>Defined risk.</span> Transparent results.
            </h1>

            <p className="fbm-home-intro text-base leading-relaxed text-[#A8B4C4] max-w-xl">
              Review published forex and metals setups with explicit entry,
              invalidation, and targets—then follow the recorded outcomes in
              the public track record.
            </p>

            <div className="fbm-home-hero-actions pt-2 flex flex-wrap items-center gap-5">
              <a
                href="#trades"
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded-md transition-colors whitespace-nowrap"
              >
                Explore Trade Setups
                <ArrowDownRight className="w-4 h-4" aria-hidden="true" />
              </a>

              {isAdmin ? (
                <button
                  type="button"
                  onClick={onOpenOwnerStudio}
                  className="inline-flex items-center gap-2 px-4 py-3 text-sm font-semibold bg-[#131924] hover:bg-[#1B2434] border border-[#2C3A52] text-white rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <LayoutDashboard
                    className="w-4 h-4 text-[#3B82F6]"
                    aria-hidden="true"
                  />
                  Open Owner Studio
                </button>
              ) : profile ? (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#C5D0DF] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
                >
                  Sign Out
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpenAuth('signup')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#C5D0DF] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
                >
                  Create Free Account
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-5">
            <div
              data-keep-dark="true"
              className="relative h-full min-h-[280px] lg:min-h-[380px] max-h-[440px] rounded-lg overflow-hidden border border-[#1E2532] bg-black"
            >
              {!bannerError && (
                <img
                  src={HERO_MAIN_IMAGE}
                  alt="fbm forex candlesticks"
                  referrerPolicy="no-referrer"
                  onError={() => setBannerError(true)}
                  className="w-full h-full object-cover object-center"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#090C11] via-[#090C11]/35 to-transparent" />

              <div className="absolute bottom-0 left-0 right-0 p-5 flex items-center gap-3.5">
                <div className="w-16 h-11 rounded-md overflow-hidden border border-[#2B374B] bg-[#222224] shrink-0 flex items-center justify-center">
                  {!avatarError ? (
                    <img
                      src={HERO_BADGE_IMAGE}
                      alt="FBM forex logo"
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarError(true)}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-xs font-bold text-white">FBM</span>
                  )}
                </div>
                <div>
                  <div className="text-sm font-semibold text-white">
                    fbm forex Desk
                  </div>
                  <div className="text-xs text-[#A8B4C4]">
                    Lead Strategist &amp; Trade Publisher
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="fbm-home-metrics grid grid-cols-2 lg:grid-cols-4 border border-[#1E2532] bg-[#0D1118] rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-[#1E2532]">
          <div className="p-5">
            <div className="text-xs text-[#8B97A8]">Shared Setups</div>
            <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-white">
              {trades.length}
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs text-[#8B97A8]">Verified Win Rate</div>
            <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-[#10B981]">
              {decided.length > 0 ? `${winRate.toFixed(0)}%` : '—'}
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs text-[#8B97A8]">Net Pips Captured</div>
            <div
              className={`mt-1.5 text-2xl font-mono font-bold tabular-nums ${
                netPips >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
              }`}
            >
              {netPips > 0 ? '+' : ''}
              {netPips.toFixed(1)}
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs text-[#8B97A8]">
              {totalReach > 0 ? 'Community Followers' : 'Official Channels'}
            </div>
            <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-white">
              {totalReach > 0 ? totalReach.toLocaleString() : channels.length}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
