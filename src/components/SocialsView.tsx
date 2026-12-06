import React from 'react';
import {
  ArrowUpRight,
  Check,
  Heart,
  MessageSquare,
  Send,
  UserPlus,
} from 'lucide-react';
import { CommunityPost, SocialChannel } from '../types/trading';
import { isSafeHttpsImageUrl } from '../utils/forexMath';

interface SocialsViewProps {
  channels: SocialChannel[];
  posts: CommunityPost[];
  liveTelegramSubscribers?: number | null;
  liveTelegramTitle?: string | null;
  nowMs?: number;
  onToggleFollow: (channelId: string) => void;
  onToggleLikePost: (post: CommunityPost) => void;
}

export const SocialsView: React.FC<SocialsViewProps> = ({
  channels,
  posts,
  liveTelegramSubscribers,
  liveTelegramTitle,
  nowMs,
  onToggleFollow,
  onToggleLikePost,
}) => {
  const followingCount = channels.filter((c) => c.isFollowing).length;
  const telegramChannel = channels.find((c) => c.platform === 'Telegram');
  const currentTimeMs = nowMs ?? Date.now();
  const hasLiveTelegramCount = typeof liveTelegramSubscribers === 'number';

  return (
    <section
      id="socials"
      className="scroll-mt-16 border-b border-[#1E2532] bg-[#0B0F16]"
    >
      <div className="max-w-[1200px] mx-auto px-6 py-16 lg:py-20 space-y-12">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Follow fbm forex Channels
            </h2>
            <p className="mt-1.5 text-sm text-[#A8B4C4]">
              Follow our official accounts for real-time trade updates, session breakdowns, and community Q&amp;A.
            </p>
          </div>
          <div className="text-xs text-[#8B97A8] font-mono tabular-nums">
            Following {followingCount} of {channels.length} channels
          </div>
        </div>

        <div
          className={`grid grid-cols-1 ${
            channels.length <= 2
              ? 'md:grid-cols-2'
              : 'md:grid-cols-2 lg:grid-cols-3'
          } gap-5`}
        >
          {channels.map((ch) => (
            <div
              key={ch.id}
              className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-white">{ch.platform}</h3>
                  <div className="mt-0.5 text-xs font-mono text-[#3B82F6]">
                    {ch.handle}
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-[#A8B4C4]">
                  {ch.description}
                </p>
              </div>

              <div className="pt-3 border-t border-[#18202C] flex items-center justify-between gap-3">
                <div className="text-xs text-[#8B97A8]">
                  {ch.followers > 0 && (
                    <>
                      <span className="font-mono font-semibold tabular-nums text-white">
                        {ch.followers.toLocaleString()}
                      </span>{' '}
                      {ch.platform === 'Telegram' ? 'subscribers' : 'followers'}
                      {ch.platform === 'Telegram' && hasLiveTelegramCount && (
                        <span className="text-[#10B981] font-medium ml-1">
                          (Live)
                        </span>
                      )}
                      <span className="mx-1.5" aria-hidden="true">
                        ·
                      </span>
                    </>
                  )}
                  <span>{ch.cadence}</span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={ch.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Visit ${ch.platform}`}
                    className="p-1.5 text-[#8B97A8] hover:text-white bg-[#131924] border border-[#1E2532] rounded transition-colors"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>

                  <button
                    type="button"
                    onClick={() => onToggleFollow(ch.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      ch.isFollowing
                        ? 'bg-[#10B981]/15 border border-[#10B981] text-[#10B981]'
                        : 'bg-[#3B82F6] hover:bg-[#2563EB] text-white'
                    }`}
                  >
                    {ch.isFollowing ? (
                      <>
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        Following
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                        Follow
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-4">
            <h3 className="text-base font-semibold text-white">
              Recent Market Outlook
            </h3>
            {posts.length === 0 ? (
              <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-10 text-center text-xs text-[#8B97A8]">
                No market outlook published yet. Macro notes, timeframe context, and bias updates appear here once posted.
              </div>
            ) : (
              <div className="divide-y divide-[#18202C] border border-[#1E2532] bg-[#0D1118] rounded-lg">
                {posts.map((post) => {
                  const mins = Math.max(
                    1,
                    Math.floor((currentTimeMs - post.timestamp) / 60000)
                  );
                  const timeStr =
                    mins < 60
                      ? `${mins}m ago`
                      : mins < 1440
                      ? `${Math.floor(mins / 60)}h ago`
                      : `${Math.floor(mins / 1440)}d ago`;

                  return (
                    <article key={post.id} className="p-5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#8B97A8]">
                          <span className="font-semibold text-white">
                            {post.channelPlatform}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[#3B82F6]">
                            {post.symbol}
                          </span>
                          {post.timeframe && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-[#C5D0DF] bg-[#131924] border border-[#1E2532] px-1.5 py-0.5 rounded text-[11px]">
                                {post.timeframe}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              post.bias === 'Bullish'
                                ? 'text-[#10B981]'
                                : post.bias === 'Bearish'
                                ? 'text-[#EF4444]'
                                : 'text-[#8B97A8]'
                            }
                          >
                            {post.bias} Bias
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{timeStr}</span>
                        </div>

                        <a
                          href="#trades"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#3B82F6] hover:text-white transition-colors"
                        >
                          View Setup
                          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </a>
                      </div>

                      <h4 className="text-sm font-semibold text-white">
                        {post.headline}
                      </h4>
                      <p className="text-xs leading-relaxed text-[#A8B4C4] whitespace-pre-wrap">
                        {post.body}
                      </p>

                      {isSafeHttpsImageUrl(post.imageUrl) && (
                        <a
                          href={post.imageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block rounded-md overflow-hidden border border-[#1E2532] bg-[#090C11] hover:border-[#3B82F6] transition-colors"
                        >
                          <img
                            src={post.imageUrl}
                            alt={`${post.symbol} desk chart`}
                            loading="lazy"
                            className="w-full max-h-64 object-cover"
                          />
                        </a>
                      )}

                      <div className="pt-1 flex items-center gap-5">
                        <button
                          type="button"
                          onClick={() => onToggleLikePost(post)}
                          className={`inline-flex items-center gap-1.5 text-xs transition-colors cursor-pointer ${
                            post.liked
                              ? 'text-[#EF4444]'
                              : 'text-[#8B97A8] hover:text-white'
                          }`}
                        >
                          <Heart
                            className={`w-3.5 h-3.5 ${
                              post.liked ? 'fill-current' : ''
                            }`}
                            aria-hidden="true"
                          />
                          <span className="font-mono tabular-nums">
                            {post.likes}
                          </span>
                        </button>

                        <span className="inline-flex items-center gap-1.5 text-xs text-[#6E7B8F]">
                          <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                          Market Outlook
                        </span>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 space-y-5">
            <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-6 space-y-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#3B82F6]">
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Telegram-Only Automated Alerts</span>
              </div>
              <h3 className="text-base font-semibold text-white">
                Join Official fbm forex Telegram
              </h3>
              <p className="text-xs leading-relaxed text-[#A8B4C4]">
                All automated notifications are delivered straight to our Telegram
                channel—including new trade setups, TP/SL updates, market outlook,
                macro alerts, and timed Live Q&amp;A sessions.
              </p>

              {(telegramChannel || hasLiveTelegramCount) && (
                <div className="pt-3 border-t border-[#18202C] space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-mono font-semibold text-white truncate">
                      {liveTelegramTitle || telegramChannel?.handle || '@fbmforex'}
                    </span>
                    {(hasLiveTelegramCount ||
                      (telegramChannel && telegramChannel.followers > 0)) && (
                      <span className="text-[#C5D0DF] font-mono tabular-nums shrink-0">
                        {(
                          liveTelegramSubscribers ??
                          telegramChannel?.followers ??
                          0
                        ).toLocaleString()}{' '}
                        subscribers
                        {hasLiveTelegramCount && (
                          <span className="text-[#10B981] ml-1">· Live</span>
                        )}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#8B97A8]">
                    {telegramChannel?.cadence ?? 'Live trade alerts'} · Instant push notifications
                  </p>
                </div>
              )}

              <a
                href={telegramChannel?.url ?? 'https://t.me/fbmforex'}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded-md transition-colors whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                Open Telegram Channel
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>

            <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-6 space-y-3.5">
              <div className="text-xs font-semibold text-[#10B981]">
                Recommended Broker · Exness
              </div>
              <h3 className="text-base font-semibold text-white">
                Trade fbm forex Setups on Exness
              </h3>
              <p className="text-xs leading-relaxed text-[#A8B4C4]">
                Built for tight entries on Gold (XAUUSD), EURUSD, and BTCUSD with
                fast execution and instant 24/7 payouts.
              </p>
              <div className="pt-2 border-t border-[#18202C] text-[11px] text-[#8B97A8] leading-relaxed">
                0.0-pip Raw Spreads · Instant Withdrawals · Swap-Free Gold &amp; Majors
              </div>
              <a
                href="https://one.exnessonelink.com/a/swx16of88w"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold bg-[#10B981] hover:bg-[#059669] text-white rounded-md transition-colors whitespace-nowrap"
              >
                Open Exness Account
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
              <p className="text-[11px] text-[#6E7B8F]">
                Partner referral link · Trading leveraged CFDs carries risk.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
