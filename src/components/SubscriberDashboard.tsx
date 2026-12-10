import React, { useMemo } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  CalendarDays,
  ShieldCheck,
} from 'lucide-react';
import type {
  SharedTrade,
  TraderJournalEntry,
  UserProfile,
  VipStatus,
} from '../types/trading';

interface SubscriberDashboardProps {
  profile: UserProfile;
  trades: SharedTrade[];
  journalEntries: Record<string, TraderJournalEntry>;
  vipStatus: VipStatus | null;
  vipExpiresAtMs: number | null;
  nowMs: number;
  onManageAccount: () => void;
  onOpenJournal: () => void;
}

export const SubscriberDashboard: React.FC<SubscriberDashboardProps> = ({
  profile,
  trades,
  journalEntries,
  vipStatus,
  vipExpiresAtMs,
  nowMs,
  onManageAccount,
  onOpenJournal,
}) => {
  const savedCount = useMemo(
    () =>
      Object.values(journalEntries).filter(
        (entry) => entry.bookmarked || entry.taken
      ).length,
    [journalEntries]
  );
  const isVipExpired = Boolean(
    vipStatus === 'EXPIRED' ||
      (vipStatus === 'APPROVED' &&
        vipExpiresAtMs &&
        vipExpiresAtMs > 0 &&
        nowMs >= vipExpiresAtMs)
  );
  const isVipActive = vipStatus === 'APPROVED' && !isVipExpired;
  const membershipStatus = isVipActive
    ? 'Active'
    : isVipExpired
      ? 'Expired'
      : vipStatus === 'PENDING'
        ? 'Pending review'
        : vipStatus === 'REVOKED'
          ? 'Revoked'
          : 'Standard';
  const statusKey = isVipActive
    ? 'active'
    : isVipExpired
      ? 'expired'
      : vipStatus === 'PENDING'
        ? 'pending'
        : vipStatus === 'REVOKED'
          ? 'revoked'
          : 'standard';

  const membershipDescription = isVipActive
    ? vipExpiresAtMs && vipExpiresAtMs > 0
      ? `VIP setup access is active through ${new Date(
          vipExpiresAtMs
        ).toLocaleDateString()}.`
      : 'VIP setup access is active with lifetime membership.'
    : vipStatus === 'PENDING'
      ? 'Your VIP access request is awaiting owner review.'
      : isVipExpired
        ? 'Your VIP access has expired. Manage your account to request renewal or redeem an invite.'
        : vipStatus === 'REVOKED'
          ? 'VIP access is revoked. Manage your account to request re-approval or redeem an invite.'
          : 'Manage your account to connect Telegram, request VIP access, or redeem an invite.';

  return (
    <section
      id="subscriber-dashboard"
      className="fbm-subscriber-dashboard"
      aria-labelledby="subscriber-dashboard-title"
    >
      <div className="fbm-subscriber-dashboard-inner">
        <div className="fbm-dashboard-heading">
          <div className="fbm-dashboard-welcome">
            <span className="fbm-dashboard-eyebrow">SUBSCRIBER DASHBOARD</span>
            <h2 id="subscriber-dashboard-title">
              Welcome back, {profile.displayName}
            </h2>
            <p>
              @{profile.traderHandle} <span aria-hidden="true">·</span> Your
              trading desk, saved setups, and membership at a glance.
            </p>
          </div>

          <aside className="fbm-dashboard-membership">
            <div className="fbm-dashboard-membership-heading">
              <span className="fbm-dashboard-membership-label">
                <ShieldCheck aria-hidden="true" />
                VIP MEMBERSHIP
              </span>
              <span
                className="fbm-dashboard-membership-status"
                data-status={statusKey}
              >
                {membershipStatus}
              </span>
            </div>
            <p>{membershipDescription}</p>
            <button type="button" onClick={onManageAccount}>
              Manage account &amp; VIP
              <ArrowUpRight aria-hidden="true" />
            </button>
          </aside>
        </div>

        <div className="fbm-dashboard-tools">
          <div className="fbm-dashboard-metrics" aria-label="Account overview">
            <div className="fbm-dashboard-metric">
              <span>Published setups</span>
              <strong>{trades.length.toLocaleString()}</strong>
            </div>
            <div className="fbm-dashboard-metric">
              <span>Saved / journaled</span>
              <strong>{savedCount.toLocaleString()}</strong>
            </div>
          </div>

          <nav className="fbm-dashboard-shortcuts" aria-label="Dashboard shortcuts">
            <a href="#trades">
              <span>Browse setups</span>
              <ArrowUpRight aria-hidden="true" />
            </a>
            <button type="button" onClick={onOpenJournal}>
              <span>
                <Bookmark aria-hidden="true" />
                Personal journal
              </span>
              <ArrowUpRight aria-hidden="true" />
            </button>
            <a href="#market-calendar">
              <span>
                <CalendarDays aria-hidden="true" />
                Market calendar
              </span>
              <ArrowUpRight aria-hidden="true" />
            </a>
          </nav>
        </div>
      </div>
    </section>
  );
};
