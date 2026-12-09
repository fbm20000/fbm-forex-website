import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ImagePlus,
  LayoutDashboard,
  Lock,
  MessageSquare,
  Radio,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { LiveChatMessage, LiveChatSession } from '../types/trading';
import { isSafeHttpsImageUrl } from '../utils/forexMath';
import { formatRemainingCountdown } from '../utils/time';
import { searchEndedLiveChatSessions } from '../utils/liveChatArchive';

interface LiveChatViewProps {
  sessions: LiveChatSession[];
  selectedSessionId: string | null;
  messages: LiveChatMessage[];
  nowMs: number;
  isSignedIn: boolean;
  isAdmin: boolean;
  cloudinaryConfigured: boolean;
  currentUserHandle: string | null;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  onSelectSession: (sessionId: string) => void;
  onUploadImage: (file: File) => Promise<string>;
  onSendMessage: (
    session: LiveChatSession,
    body: string,
    replyTarget?: LiveChatMessage | null,
    imageUrl?: string
  ) => Promise<void>;
  onDeleteMessage: (sessionId: string, messageId: string) => Promise<void>;
  onOpenAuth: (mode: 'login' | 'signup') => void;
  onOpenOwnerChatTab: () => void;
}

export const LiveChatView: React.FC<LiveChatViewProps> = ({
  sessions,
  selectedSessionId,
  messages,
  nowMs,
  isSignedIn,
  isAdmin,
  cloudinaryConfigured,
  currentUserHandle,
  soundEnabled = true,
  onToggleSound,
  onSelectSession,
  onUploadImage,
  onSendMessage,
  onDeleteMessage,
  onOpenAuth,
  onOpenOwnerChatTab,
}) => {
  const [draftBody, setDraftBody] = useState('');
  const [pendingImageUrl, setPendingImageUrl] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [replyTarget, setReplyTarget] = useState<LiveChatMessage | null>(null);
  const [archiveSearch, setArchiveSearch] = useState('');
  const [archiveLimit, setArchiveLimit] = useState(12);
  const listEndRef = useRef<HTMLDivElement>(null);
  const archivedSessions = useMemo(
    () => searchEndedLiveChatSessions(sessions, archiveSearch),
    [sessions, archiveSearch]
  );

  const activeSession = useMemo(() => {
    if (sessions.length === 0) return null;
    return (
      sessions.find((s) => s.id === selectedSessionId) ??
      sessions.find((s) => s.status === 'LIVE') ??
      sessions[0]
    );
  }, [sessions, selectedSessionId]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length, activeSession?.id]);

  useEffect(() => {
    if (!lightboxImageUrl) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setLightboxImageUrl(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxImageUrl]);

  const remainingMs = activeSession
    ? Math.max(0, activeSession.expiresAtMs - nowMs)
    : 0;
  const isLive = activeSession?.status === 'LIVE';
  const isTimeReached = Boolean(activeSession && isLive && remainingMs <= 0);
  const isEnded = activeSession?.status === 'ENDED';
  const isClosingSoon = Boolean(
    activeSession && isLive && remainingMs > 0 && remainingMs <= 60_000
  );

  const canSend = Boolean(
    activeSession &&
      isSignedIn &&
      (isAdmin || (isLive && remainingMs > 0))
  );

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    setUploadingImage(true);
    try {
      const url = await onUploadImage(file);
      setPendingImageUrl(url);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to upload screenshot.';
      setUploadError(
        msg === 'CLOUDINARY_NOT_CONFIGURED'
          ? 'Image uploads require Cloudinary keys in AI Studio Secrets.'
          : msg
      );
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || !canSend || uploadingImage) return;
    const clean = draftBody.trim().slice(0, 600);
    if (!clean && !pendingImageUrl) return;
    setSending(true);
    setUploadError(null);
    try {
      await onSendMessage(
        activeSession,
        clean || 'Shared a chart screenshot',
        replyTarget,
        pendingImageUrl ?? undefined
      );
      setDraftBody('');
      setPendingImageUrl(null);
      setReplyTarget(null);
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      id="live-chat"
      className="scroll-mt-16 border-b border-[#1E2532] bg-[#0B0F16]"
    >
      <div className="max-w-[1200px] mx-auto px-6 py-16 lg:py-20 space-y-7">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Live Owner Q&amp;A Desk
            </h2>
            <p className="mt-1.5 text-sm text-[#A8B4C4] max-w-2xl">
              Join time-boxed live chat groups opened by the fbm forex owner to ask
              questions on active setups, market structure, and risk sizing.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
            {onToggleSound && (
              <button
                type="button"
                onClick={onToggleSound}
                aria-label={soundEnabled ? 'Mute desk chimes' : 'Unmute desk chimes'}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                  soundEnabled
                    ? 'bg-[#131924] border-[#243044] text-[#C5D0DF] hover:text-white'
                    : 'bg-[#0D1118] border-[#1E2532] text-[#6E7B8F] hover:text-white'
                }`}
              >
                {soundEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-[#10B981]" aria-hidden="true" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{soundEnabled ? 'Sound On' : 'Muted'}</span>
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={onOpenOwnerChatTab}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#131924] hover:bg-[#1B2434] border border-[#2C3A52] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <LayoutDashboard
                  className="w-4 h-4 text-[#3B82F6]"
                  aria-hidden="true"
                />
                {activeSession ? 'Manage Live Chat in Studio' : 'Create Timed Chat Group'}
              </button>
            )}
          </div>
        </div>

        {sessions.some((session) => session.status === 'ENDED') && (
          <section
            aria-labelledby="live-chat-archive-title"
            className="mb-4 border border-[#1E2532] bg-[#0D1118] rounded-lg p-4 space-y-3"
          >
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3
                  id="live-chat-archive-title"
                  className="text-sm font-semibold text-white"
                >
                  Q&amp;A Archive
                </h3>
                <p className="mt-1 text-[11px] text-[#8B97A8]">
                  Search ended sessions by title or topic to revisit their transcripts.
                </p>
              </div>
              <label className="w-full sm:w-64">
                <span className="sr-only">Search Q&amp;A archive</span>
                <input
                  type="search"
                  value={archiveSearch}
                  onChange={(event) => {
                    setArchiveSearch(event.target.value);
                    setArchiveLimit(12);
                  }}
                  placeholder="Search title or topic"
                  aria-label="Search Q&A archive by title or topic"
                  className="w-full bg-[#090C11] border border-[#243044] focus:border-[#3B82F6] rounded-md px-3 py-2 text-xs text-white placeholder-[#6E7B8F] outline-none"
                />
              </label>
            </div>
            <p role="status" aria-live="polite" className="text-[11px] text-[#8B97A8]">
              {archivedSessions.length}{' '}
              {archivedSessions.length === 1 ? 'session' : 'sessions'} found
            </p>
            {archivedSessions.length > 0 ? (
              <ul className="grid gap-2 sm:grid-cols-2">
                {archivedSessions.slice(0, archiveLimit).map((session) => (
                  <li key={session.id}>
                    <button
                      type="button"
                      aria-pressed={session.id === activeSession?.id}
                      onClick={() => onSelectSession(session.id)}
                      className={`w-full h-full rounded-md border p-3 text-left transition-colors ${
                        session.id === activeSession?.id
                          ? 'border-[#3B82F6] bg-[#111B2B]'
                          : 'border-[#1E2532] bg-[#10141C] hover:border-[#3B82F6]/60'
                      }`}
                    >
                      <span className="block text-xs font-semibold text-white">
                        {session.title}
                      </span>
                      <span className="block mt-1 text-[11px] text-[#A8B4C4]">
                        {session.topic}
                      </span>
                      <span className="block mt-2 text-[10px] font-mono text-[#6E7B8F]">
                        {new Date(session.createdAt).toLocaleString()}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[#8B97A8]">
                No ended sessions match that search.
              </p>
            )}
            {archivedSessions.length > archiveLimit && (
              <button
                type="button"
                onClick={() => setArchiveLimit((limit) => limit + 12)}
                className="px-3 py-1.5 text-xs font-medium text-[#C5D0DF] border border-[#243044] hover:border-[#3B82F6] rounded-md"
              >
                Show more archived sessions
              </button>
            )}
          </section>
        )}

        {!activeSession ? (
          <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg p-12 text-center space-y-3">
            <MessageSquare
              className="w-7 h-7 text-[#6E7B8F] mx-auto"
              aria-hidden="true"
            />
            <h3 className="text-base font-semibold text-white">
              No Live Q&amp;A Chat Group Open Right Now
            </h3>
            <p className="text-xs text-[#8B97A8] max-w-md mx-auto leading-relaxed">
              When the owner opens a 5-minute, 15-minute, or 20-minute Q&amp;A
              window, the room and live countdown timer appear here automatically.
            </p>
            {isAdmin && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onOpenOwnerChatTab}
                  className="px-4 py-2.5 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded-md transition-colors cursor-pointer"
                >
                  Open Owner Chat Studio
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Session Selector if multiple rooms exist */}
            {sessions.length > 1 && (
              <div className="flex flex-wrap items-center gap-2">
                {sessions.slice(0, 6).map((sess) => {
                  const sessRemaining = Math.max(0, sess.expiresAtMs - nowMs);
                  const isActiveItem = sess.id === activeSession.id;
                  const sessStateLabel =
                    sess.status === 'ENDED'
                      ? 'Ended'
                      : sessRemaining > 0
                      ? formatRemainingCountdown(sessRemaining)
                      : 'Time Reached';
                  return (
                    <button
                      key={sess.id}
                      type="button"
                      onClick={() => onSelectSession(sess.id)}
                      className={`px-3 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                        isActiveItem
                          ? 'bg-[#1A2332] border-[#2C3A52] text-white'
                          : 'bg-[#0D1118] border-[#1E2532] text-[#8B97A8] hover:text-white'
                      }`}
                    >
                      <span>{sess.title}</span>
                      <span className="ml-2 font-mono tabular-nums text-[11px] text-[#3B82F6]">
                        {sessStateLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Main Live Chat Room Container */}
            <div className="border border-[#1E2532] bg-[#0D1118] rounded-lg overflow-hidden">
              {/* Room Status & Timer Header */}
              <div className="p-5 border-b border-[#1E2532] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    {isEnded ? (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#8B97A8]">
                        <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                        Session Ended
                      </span>
                    ) : isTimeReached ? (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#F59E0B]">
                        <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                        Time Reached · Awaiting Owner
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#10B981]">
                        <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                        Owner Live &amp; Answering
                      </span>
                    )}
                    <span className="text-[#6E7B8F]" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-[#C5D0DF]">
                      Host @{activeSession.ownerName}
                    </span>
                    <span className="text-[#6E7B8F]" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono tabular-nums text-[#8B97A8]">
                      {activeSession.durationMinutes} min total
                      {activeSession.extensionCount > 0
                        ? ` (extended ${activeSession.extensionCount}x)`
                        : ''}
                    </span>
                  </div>

                  <h3 className="text-lg font-bold text-white">
                    {activeSession.title}
                  </h3>
                  <p className="text-xs text-[#A8B4C4] leading-relaxed">
                    {activeSession.topic}
                  </p>
                </div>

                {/* Countdown Display */}
                <div className="flex items-center gap-3 px-4 py-3 border border-[#1E2532] bg-[#090C11] rounded-md shrink-0">
                  <Clock
                    className={`w-4 h-4 ${
                      isEnded
                        ? 'text-[#6E7B8F]'
                        : isTimeReached || isClosingSoon
                        ? 'text-[#F59E0B]'
                        : 'text-[#10B981]'
                    }`}
                    aria-hidden="true"
                  />
                  <div>
                    <div className="text-[11px] text-[#8B97A8]">
                      {isEnded
                        ? 'Chat Status'
                        : isTimeReached
                        ? 'Timer Alert'
                        : 'Time Remaining'}
                    </div>
                    <div
                      className={`text-xl font-mono font-bold tabular-nums ${
                        isEnded
                          ? 'text-[#8B97A8]'
                          : isTimeReached || isClosingSoon
                          ? 'text-[#F59E0B]'
                          : 'text-white'
                      }`}
                    >
                      {isEnded ? 'ENDED' : formatRemainingCountdown(remainingMs)}
                    </div>
                  </div>
                </div>
              </div>

              {/* User-Facing Timer Alert Banners */}
              {isTimeReached && (
                <div
                  role="alert"
                  className="px-5 py-3.5 bg-[#19140C] border-b border-[#F59E0B]/40 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 text-xs text-[#FCD34D]">
                    <AlertTriangle
                      className="w-4 h-4 text-[#F59E0B] shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      <strong>Time Reached Alert:</strong> The scheduled Q&amp;A
                      timer has expired. New questions are paused while the owner
                      decides whether to extend or end this session.
                    </span>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={onOpenOwnerChatTab}
                      className="px-3 py-1.5 text-xs font-semibold bg-[#F59E0B] hover:bg-[#D97706] text-[#090C11] rounded cursor-pointer whitespace-nowrap"
                    >
                      Extend or End Session
                    </button>
                  )}
                </div>
              )}

              {isClosingSoon && (
                <div
                  role="status"
                  className="px-5 py-2.5 bg-[#141824] border-b border-[#253042] flex items-center gap-2 text-xs text-[#F59E0B]"
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Closing alert: Less than 1 minute remaining in this live Q&amp;A
                    group unless extended by the owner.
                  </span>
                </div>
              )}

              {isEnded && (
                <div
                  role="status"
                  className="px-5 py-3 bg-[#11151E] border-b border-[#1E2532] flex items-center gap-2 text-xs text-[#A8B4C4]"
                >
                  <CheckCircle2
                    className="w-4 h-4 text-[#8B97A8] shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    This live Q&amp;A session has been ended by the owner. You can
                    read the full transcript below.
                  </span>
                </div>
              )}

              {/* Message Feed */}
              <div
                role="region"
                aria-label={`${activeSession.title} Q&A transcript`}
                className="h-[380px] overflow-y-auto p-5 space-y-3 bg-[#090C11]"
              >
                {messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center space-y-2">
                    <p className="text-sm text-[#8B97A8]">
                      No questions posted yet in this session.
                    </p>
                    <p className="text-xs text-[#6E7B8F]">
                      Ask about entry confirmations, invalidation levels, or risk
                      management while the timer is active.
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    if (msg.kind === 'SYSTEM') {
                      return (
                        <div
                          key={msg.id}
                          className="py-2 text-center text-xs text-[#F59E0B] border-y border-[#18202C]"
                        >
                          <span>{msg.body}</span>
                          <span className="ml-2 font-mono text-[11px] text-[#6E7B8F]">
                            {new Date(msg.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      );
                    }

                    const isOwnerMsg = msg.senderRole === 'OWNER';
                    const isSelf =
                      currentUserHandle && msg.senderName === currentUserHandle;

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
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`font-semibold ${
                                isOwnerMsg ? 'text-[#3B82F6]' : 'text-white'
                              }`}
                            >
                              @{msg.senderName}
                            </span>
                            {isOwnerMsg && (
                              <span className="text-[11px] font-semibold text-[#10B981]">
                                · Desk Owner
                              </span>
                            )}
                            {isSelf && !isOwnerMsg && (
                              <span className="text-[11px] text-[#8B97A8]">
                                · You
                              </span>
                            )}
                            <span className="text-[11px] font-mono tabular-nums text-[#6E7B8F]">
                              {new Date(msg.createdAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            {canSend && !isEnded && (
                              <button
                                type="button"
                                onClick={() => setReplyTarget(msg)}
                                className="text-[11px] font-medium text-[#3B82F6] hover:text-white cursor-pointer"
                              >
                                Reply
                              </button>
                            )}
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() =>
                                  onDeleteMessage(activeSession.id, msg.id)
                                }
                                aria-label="Delete chat message"
                                className="text-[#6E7B8F] hover:text-[#EF4444] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {msg.replyToAuthor && (
                          <div className="mt-2 px-2.5 py-1.5 bg-[#090C11] border border-[#1E2532] rounded text-[11px] text-[#8B97A8]">
                            Answering{' '}
                            <span className="text-[#C5D0DF] font-medium">
                              @{msg.replyToAuthor}
                            </span>
                            {msg.replyToSnippet ? `: "${msg.replyToSnippet}"` : ''}
                          </div>
                        )}

                        <p className="mt-2 text-xs sm:text-sm text-[#E6EDF5] leading-relaxed whitespace-pre-wrap">
                          {msg.body}
                        </p>

                        {isSafeHttpsImageUrl(msg.imageUrl) && (
                          <button
                            type="button"
                            onClick={() => setLightboxImageUrl(msg.imageUrl ?? null)}
                            className="mt-2.5 block rounded-md overflow-hidden border border-[#1E2532] hover:border-[#3B82F6] bg-[#090C11] transition-colors cursor-zoom-in max-w-sm"
                          >
                            <img
                              src={msg.imageUrl}
                              alt={`Screenshot shared by @${msg.senderName}`}
                              loading="lazy"
                              className="max-h-56 w-auto object-contain"
                            />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
                <div ref={listEndRef} />
              </div>

              {/* Message Composer */}
              <div className="p-4 border-t border-[#1E2532] bg-[#0D1118]">
                {!isSignedIn ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <span className="text-xs text-[#A8B4C4]">
                      Sign in with your trader account to ask questions in this live
                      Q&amp;A group.
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenAuth('login')}
                      className="px-4 py-2 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Sign In to Join Chat
                    </button>
                  </div>
                ) : !canSend ? (
                  <div className="text-xs text-[#8B97A8] py-1">
                    {isEnded
                      ? 'Messaging is closed because this Q&A session has ended.'
                      : 'Messaging is paused because the timer reached 00:00 — waiting for the owner to extend or end.'}
                  </div>
                ) : (
                  <form onSubmit={handleSubmit} className="space-y-2.5">
                    {replyTarget && (
                      <div className="flex items-center justify-between px-3 py-1.5 bg-[#121722] border border-[#243044] rounded text-xs">
                        <span className="text-[#A8B4C4] truncate">
                          Replying to{' '}
                          <strong className="text-white">
                            @{replyTarget.senderName}
                          </strong>
                          : {replyTarget.body}
                        </span>
                        <button
                          type="button"
                          onClick={() => setReplyTarget(null)}
                          className="text-[11px] text-[#8B97A8] hover:text-white ml-2 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}

                    {pendingImageUrl && (
                      <div className="flex items-center justify-between gap-3 p-2.5 bg-[#121722] border border-[#243044] rounded-md">
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={pendingImageUrl}
                            alt="Pending screenshot attachment"
                            className="w-12 h-12 rounded object-cover border border-[#1E2532] shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-white">
                              Screenshot attached
                            </div>
                            <div className="text-[11px] text-[#8B97A8] truncate">
                              Ready to send in Live Q&amp;A
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPendingImageUrl(null)}
                          aria-label="Remove attached screenshot"
                          className="p-1 text-[#8B97A8] hover:text-white cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}

                    {uploadError && (
                      <p className="text-xs text-[#EF4444]">{uploadError}</p>
                    )}

                    <div className="flex items-center gap-2.5">
                      <label
                        title={
                          cloudinaryConfigured
                            ? 'Attach screenshot or chart image'
                            : 'Requires Cloudinary setup in Secrets'
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#C5D0DF] rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          uploadingImage ? 'opacity-50 pointer-events-none' : ''
                        }`}
                      >
                        <ImagePlus className="w-4 h-4 text-[#3B82F6]" aria-hidden="true" />
                        <span className="hidden sm:inline">
                          {uploadingImage ? 'Uploading...' : 'Screenshot'}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          disabled={uploadingImage}
                          onChange={handleImageSelect}
                          className="hidden"
                        />
                      </label>

                      <input
                        type="text"
                        maxLength={600}
                        value={draftBody}
                        onChange={(e) => setDraftBody(e.target.value)}
                        placeholder={
                          isAdmin
                            ? 'Answer trader questions or share a chart screenshot...'
                            : 'Ask a question or attach your chart screenshot...'
                        }
                        className="flex-1 bg-[#131924] border border-[#1E2532] focus:border-[#3B82F6] rounded-md px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder-[#6E7B8F] outline-none"
                      />
                      <button
                        type="submit"
                        disabled={
                          sending ||
                          uploadingImage ||
                          (!draftBody.trim() && !pendingImageUrl)
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        {sending ? 'Sending...' : isAdmin ? 'Send Answer' : 'Ask'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {lightboxImageUrl && (
        <div
          className="fbm-backdrop fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Full size screenshot preview"
          onClick={() => setLightboxImageUrl(null)}
        >
          <div
            className="fbm-modal-panel relative max-w-4xl max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxImageUrl(null)}
              aria-label="Close image preview"
              className="absolute -top-3 -right-3 p-2 bg-[#131924] border border-[#2C3A52] text-white rounded-full hover:bg-[#1E2738] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={lightboxImageUrl}
              alt="Full size Live Q&A screenshot"
              className="max-w-full max-h-[85vh] rounded-lg border border-[#253042] object-contain"
            />
          </div>
        </div>
      )}
    </section>
  );
};
