import React, { useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  CheckCircle2,
  KeyRound,
  Lock,
  LogOut,
  Send,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import type {
  TelegramLinkedAccount,
  UserProfile,
  VipStatus,
} from '../types/trading';
import { TelegramLoginButton } from './TelegramLoginButton';

interface AuthModalProps {
  isOpen: boolean;
  initialMode: 'login' | 'signup';
  currentUserEmail: string | null;
  isAdmin: boolean;
  profile: UserProfile | null;
  firebaseUser: FirebaseUser | null;
  vipStatus: VipStatus | null;
  vipExpiresAtMs?: number | null;
  vipInviteLink?: string | null;
  vipWelcomeSentAt?: number | null;
  telegramBotUsername?: string | null;
  telegramAccount: TelegramLinkedAccount | null;
  telegramLinkLoading: boolean;
  telegramLinkError: string | null;
  nowMs?: number;
  authLoading: boolean;
  authError: string | null;
  onClose: () => void;
  onGoogleSignIn: () => Promise<void>;
  onUpdateHandle: (displayName: string, traderHandle: string) => Promise<void>;
  onRequestVipAccess: () => Promise<void>;
  onTelegramLinked: (account: TelegramLinkedAccount) => void;
  onRedeemVipCode: (code: string) => Promise<void>;
  onOpenJournal?: () => void;
  onSignOut: () => Promise<void>;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  initialMode,
  currentUserEmail,
  isAdmin,
  profile,
  firebaseUser,
  vipStatus,
  vipExpiresAtMs = null,
  vipInviteLink = null,
  vipWelcomeSentAt = null,
  telegramBotUsername = null,
  telegramAccount,
  telegramLinkLoading,
  telegramLinkError,
  nowMs,
  authLoading,
  authError,
  onClose,
  onGoogleSignIn,
  onUpdateHandle,
  onRequestVipAccess,
  onTelegramLinked,
  onRedeemVipCode,
  onOpenJournal,
  onSignOut,
}) => {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [traderHandle, setTraderHandle] = useState(profile?.traderHandle ?? '');
  const [inviteCode, setInviteCode] = useState('');
  const [redeemingCode, setRedeemingCode] = useState(false);
  const [requestingVip, setRequestingVip] = useState(false);
  const [vipFeedback, setVipFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    setMode(initialMode);
    setVipFeedback(null);
  }, [initialMode, isOpen]);

  React.useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setTraderHandle(profile.traderHandle);
    }
  }, [profile]);

  if (!isOpen) return null;

  const currentNow = nowMs ?? Date.now();
  const isVipExpired = Boolean(
    vipStatus === 'EXPIRED' ||
      (vipStatus === 'APPROVED' &&
        vipExpiresAtMs &&
        vipExpiresAtMs > 0 &&
        currentNow >= vipExpiresAtMs)
  );
  const isVipActive = vipStatus === 'APPROVED' && !isVipExpired;
  const vipDaysRemaining =
    isVipActive && vipExpiresAtMs && vipExpiresAtMs > 0
      ? Math.max(1, Math.ceil((vipExpiresAtMs - currentNow) / 86_400_000))
      : null;

  const vipStatusLabel = isAdmin
    ? 'Owner Authority (Full Access)'
    : isVipActive
    ? vipExpiresAtMs && vipExpiresAtMs > 0
      ? `Approved · ${vipDaysRemaining}d left (${new Date(
          vipExpiresAtMs
        ).toLocaleDateString()})`
      : 'Approved · Lifetime Access'
    : isVipExpired
    ? 'VIP Access Expired'
    : vipStatus === 'PENDING'
    ? 'Pending Owner Review'
    : vipStatus === 'REVOKED'
    ? 'Access Revoked'
    : 'Standard Free Account';

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = displayName.trim();
    const cleanHandle = traderHandle.trim();
    if (cleanName.length < 1 || cleanName.length > 60) {
      setLocalError('Display name must be between 1 and 60 characters.');
      return;
    }
    if (!/^[a-zA-Z0-9_\.]{2,40}$/.test(cleanHandle)) {
      setLocalError(
        'Trader handle must be 2–40 characters using letters, numbers, underscores, or dots.'
      );
      return;
    }
    setLocalError(null);
    setSaving(true);
    try {
      await onUpdateHandle(cleanName, cleanHandle);
      onClose();
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Unable to update profile.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRequestVip = async () => {
    if (!telegramAccount) {
      setVipFeedback({
        type: 'err',
        text: 'Connect your Telegram account before requesting VIP access.',
      });
      return;
    }
    setVipFeedback(null);
    setRequestingVip(true);
    try {
      await onRequestVipAccess();
      setVipFeedback({
        type: 'ok',
        text:
          vipStatus === null
            ? 'VIP access request sent to the fbm forex owner.'
            : 'Redeem an invite code or contact the owner to renew VIP access.',
      });
    } catch (err) {
      setVipFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to submit VIP access request.',
      });
    } finally {
      setRequestingVip(false);
    }
  };

  const handleRedeemSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = inviteCode.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{4,32}$/.test(clean)) {
      setVipFeedback({
        type: 'err',
        text: 'Enter a valid invite code (4–32 letters, numbers, dashes, or underscores).',
      });
      return;
    }
    setVipFeedback(null);
    setRedeemingCode(true);
    try {
      await onRedeemVipCode(clean);
      setInviteCode('');
      setVipFeedback({
        type: 'ok',
        text: 'VIP invite code redeemed! VIP trade setups are now unlocked.',
      });
    } catch (err) {
      setVipFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Invalid or already used VIP invite code.',
      });
    } finally {
      setRedeemingCode(false);
    }
  };

  return (
    <div
      className="fbm-backdrop fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="fbm-modal-panel w-full max-w-md bg-[#0D1118] border border-[#253042] rounded-lg overflow-hidden max-h-[92vh] flex flex-col shadow-2xl">
        <div className="px-5 py-4 border-b border-[#1E2532] flex items-center justify-between shrink-0">
          <h2 id="auth-modal-title" className="text-sm font-bold text-white">
            {profile
              ? 'Your fbm forex Account'
              : mode === 'signup'
              ? 'Create Trader Account'
              : 'Sign In to fbm forex'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="text-[#8B97A8] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {profile ? (
          <div className="p-5 space-y-5 overflow-y-auto">
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#1E2532]">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-md overflow-hidden border border-[#263142] bg-[#161D2B] flex items-center justify-center shrink-0">
                  {profile.photoUrl ? (
                    <img
                      src={profile.photoUrl}
                      alt={profile.displayName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <User className="w-5 h-5 text-[#8B97A8]" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-white truncate">
                      {profile.displayName}
                    </span>
                    {isAdmin && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3B82F6]">
                        <Lock className="w-3 h-3" aria-hidden="true" />
                        Owner
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-mono text-[#3B82F6] truncate">
                    @{profile.traderHandle}
                  </div>
                  {currentUserEmail && (
                    <div className="text-[11px] text-[#6E7B8F] truncate">
                      {currentUserEmail}
                    </div>
                  )}
                </div>
              </div>

              {onOpenJournal && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenJournal();
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold bg-[#131924] hover:bg-[#1B2434] border border-[#243044] text-[#C5D0DF] rounded-md transition-colors cursor-pointer shrink-0"
                >
                  <Bookmark className="w-3 h-3 text-[#3B82F6]" aria-hidden="true" />
                  Saved
                </button>
              )}
            </div>

            {/* VIP Membership & Invite Code Box */}
            <div className="p-3.5 bg-[#10151F] border border-[#1E2532] rounded-md space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <ShieldCheck
                    className={`w-4 h-4 ${
                      isAdmin || isVipActive
                        ? 'text-[#10B981]'
                        : vipStatus === 'PENDING'
                        ? 'text-[#F59E0B]'
                        : 'text-[#8B97A8]'
                    }`}
                    aria-hidden="true"
                  />
                  <span>VIP Membership</span>
                </div>
                <span
                  className={`text-[11px] font-semibold ${
                    isAdmin || isVipActive
                      ? 'text-[#10B981]'
                      : vipStatus === 'PENDING'
                      ? 'text-[#F59E0B]'
                      : vipStatus === 'REVOKED' || isVipExpired
                      ? 'text-[#EF4444]'
                      : 'text-[#8B97A8]'
                  }`}
                >
                  {vipStatusLabel}
                </span>
              </div>

              {!isAdmin && currentUserEmail && (
                <div className="space-y-2 border-t border-[#1E2532] pt-3">
                  <p className="text-[11px] font-semibold text-white">
                    Telegram account
                  </p>
                  {telegramLinkLoading ? (
                    <p className="text-[11px] text-[#A8B4C4]" role="status">
                      Checking your Telegram connection...
                    </p>
                  ) : telegramAccount ? (
                    <p className="text-[11px] text-[#10B981]">
                      Connected
                      {telegramAccount.username
                        ? ` as @${telegramAccount.username}`
                        : ` (ID ${telegramAccount.telegramUserId})`}
                    </p>
                  ) : (
                    <TelegramLoginButton
                      botUsername={telegramBotUsername}
                      firebaseUser={firebaseUser}
                      onLinked={onTelegramLinked}
                    />
                  )}
                  {telegramLinkError && !telegramAccount && (
                    <p className="text-[11px] leading-relaxed text-[#F59E0B]">
                      {telegramLinkError}
                    </p>
                  )}
                </div>
              )}

              {!isAdmin && isVipActive && (
                <div className="space-y-2 pt-0.5">
                  <p className="text-[11px] leading-relaxed text-[#A8B4C4]">
                    Welcome to VIP! Your website access{' '}
                    {vipExpiresAtMs && vipExpiresAtMs > 0
                      ? `expires on ${new Date(
                          vipExpiresAtMs
                        ).toLocaleDateString()} (${vipDaysRemaining} day${
                          vipDaysRemaining === 1 ? '' : 's'
                        } left)`
                      : 'is lifetime'}
                    .
                  </p>
                  {vipInviteLink ? (
                    <a
                      href={vipInviteLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-2 px-3 inline-flex items-center justify-center gap-2 text-xs font-semibold bg-[#10B981] hover:bg-[#059669] text-[#04130D] rounded-md transition-colors"
                    >
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      Join VIP Telegram Channel
                      <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  ) : (
                    <p className="text-[11px] leading-relaxed text-[#8B97A8]">
                      VIP setups are unlocked on your account. To receive your private VIP Telegram channel invite, connect your Telegram account above so our bot can issue and send your link.
                    </p>
                  )}
                </div>
              )}

              {!isAdmin && !isVipActive && (
                <>
                  {(!vipStatus ||
                    vipStatus === 'REVOKED' ||
                    isVipExpired) &&
                    vipStatus !== 'PENDING' && (
                    <div className="space-y-2">
                      <button
                        type="button"
                        disabled={requestingVip || !telegramAccount}
                        onClick={handleRequestVip}
                        className="w-full py-2 px-3 text-xs font-semibold bg-[#F59E0B] hover:bg-[#D97706] disabled:opacity-60 disabled:cursor-not-allowed text-[#090C11] rounded-md transition-colors cursor-pointer"
                      >
                        {requestingVip
                          ? 'Sending VIP Request...'
                          : isVipExpired || vipStatus === 'REVOKED'
                            ? 'Request VIP Renewal'
                            : 'Request VIP Access Approval'}
                      </button>
                      {!telegramAccount && (
                        <p className="text-[11px] text-[#A8B4C4]">
                          Connect your Telegram account above to request VIP access.
                        </p>
                      )}
                    </div>
                  )}

                  {vipStatus === 'PENDING' && (
                    <p className="text-[11px] leading-relaxed text-[#A8B4C4]">
                      Your VIP request is awaiting owner approval. Once approved, tap the Join VIP Telegram Channel button and our bot will add you and send your private welcome DM automatically.
                    </p>
                  )}

                  {(vipStatus === 'REVOKED' || isVipExpired) && (
                    <p className="text-[11px] leading-relaxed text-[#A8B4C4]">
                      {isVipExpired
                        ? 'Your VIP subscription expired. Request renewal for owner approval or redeem a new invite code.'
                        : 'Your VIP access was revoked. You may request re-approval or redeem a valid invite code.'}
                    </p>
                  )}

                  <form onSubmit={handleRedeemSubmit} className="space-y-2 pt-1">
                    <label className="flex items-center gap-1.5 text-[11px] text-[#8B97A8]">
                      <KeyRound className="w-3 h-3 text-[#3B82F6]" aria-hidden="true" />
                      Have a VIP Invite Code? Instant unlock:
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        maxLength={32}
                        value={inviteCode}
                        onChange={(e) =>
                          setInviteCode(e.target.value.toUpperCase())
                        }
                        placeholder="FBM-VIP-XXXX"
                        className="flex-1 bg-[#090C11] border border-[#1E2532] focus:border-[#3B82F6] rounded px-2.5 py-1.5 text-xs font-mono text-white placeholder-[#6E7B8F] outline-none uppercase"
                      />
                      <button
                        type="submit"
                        disabled={redeemingCode || !inviteCode.trim()}
                        className="px-3 py-1.5 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white rounded cursor-pointer whitespace-nowrap"
                      >
                        {redeemingCode ? 'Unlocking...' : 'Redeem'}
                      </button>
                    </div>
                  </form>
                </>
              )}

              {vipFeedback && (
                <div
                  className={`flex items-start gap-1.5 text-[11px] ${
                    vipFeedback.type === 'ok'
                      ? 'text-[#10B981]'
                      : 'text-[#EF4444]'
                  }`}
                >
                  {vipFeedback.type === 'ok' && (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <span>{vipFeedback.text}</span>
                </div>
              )}
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-3">
              <div>
                <label className="block text-xs text-[#8B97A8] mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full bg-[#131924] border border-[#1E2532] focus:border-[#3B82F6] rounded-md px-3 py-2 text-xs text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-[#8B97A8] mb-1">
                  Trader Handle
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={traderHandle}
                  onChange={(e) => setTraderHandle(e.target.value)}
                  className="w-full bg-[#131924] border border-[#1E2532] focus:border-[#3B82F6] rounded-md px-3 py-2 text-xs font-mono text-white outline-none"
                />
              </div>

              {localError && (
                <p className="text-xs text-[#EF4444]">{localError}</p>
              )}

              <div className="flex items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onSignOut();
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#131924] hover:bg-[#EF4444]/15 hover:text-[#EF4444] border border-[#1E2532] text-[#C5D0DF] rounded-md transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  Sign Out
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white rounded-md transition-colors cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Profile'}
                </button>
              </div>
            </form>
          </div>
        ) : (
          <div className="p-5 space-y-5">
            <div className="grid grid-cols-2 gap-1 bg-[#131924] p-1 rounded-md border border-[#1E2532]">
              <button
                type="button"
                onClick={() => setMode('login')}
                className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  mode === 'login'
                    ? 'bg-[#1F293B] text-white'
                    : 'text-[#8B97A8] hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setMode('signup')}
                className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  mode === 'signup'
                    ? 'bg-[#1F293B] text-white'
                    : 'text-[#8B97A8] hover:text-white'
                }`}
              >
                Create Account
              </button>
            </div>

            <p className="text-xs leading-relaxed text-[#A8B4C4]">
              {mode === 'signup'
                ? 'Register with Google in one click to save trades in your personal journal, join timed Live Q&A sessions, and connect Telegram before requesting VIP access.'
                : 'Sign in with Google to access your trading journal, VIP membership status, and Live Q&A chat history.'}
            </p>

            {typeof navigator !== 'undefined' &&
              /telegram/i.test(navigator.userAgent || '') && (
                <div className="p-3 bg-[#3B82F6]/10 border border-[#3B82F6]/30 rounded-md text-[11px] text-[#93C5FD] leading-relaxed">
                  <strong>Viewing inside Telegram:</strong> Google blocks sign-in
                  inside Telegram&apos;s embedded browser. Tap the menu in the
                  top corner (⋮ or ↗) and choose <strong>Open in Chrome</strong>{' '}
                  or <strong>Open in Safari</strong>.
                </div>
              )}

            {authError && (
              <div className="p-3 bg-[#EF4444]/10 border border-[#EF4444]/40 rounded-md text-xs text-[#EF4444]">
                {authError}
              </div>
            )}

            <button
              type="button"
              disabled={authLoading}
              onClick={onGoogleSignIn}
              className="w-full py-2.5 px-4 flex items-center justify-center gap-2.5 text-xs font-semibold bg-white hover:bg-[#E6EDF5] border border-[#CBD5E1] disabled:opacity-60 text-[#090C11] rounded-md transition-colors cursor-pointer"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              {authLoading
                ? 'Connecting...'
                : mode === 'signup'
                ? 'Create Account with Google'
                : 'Continue with Google'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
