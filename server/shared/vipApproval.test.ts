import assert from 'node:assert/strict';
import test from 'node:test';
import { canApproveVipJoinRequest } from './firebaseAdmin.js';
import { buildVipJoinRequestInviteParams } from './vipApproval.js';
import {
  buildVipApprovalDispatchPayload,
  buildVipApprovalDocumentUpdate,
} from '../../src/utils/vipMembershipApproval.js';

const nowMs = 1_800_000_000_000;
const deleted = Symbol('delete-field');

test('re-approving a revoked member clears revocation state and requests a fresh join-request invite', () => {
  const revokedMember = {
    uid: 'website-user',
    email: 'member@example.com',
    displayName: 'VIP Member',
    traderHandle: 'member',
    status: 'REVOKED',
    telegramUserId: '123456789',
    telegramRemovalStatus: 'REMOVED',
    telegramRemovalError: 'old error',
    telegramInviteRevoked: true,
    telegramJoinRequestCleared: true,
    telegramNotificationSent: true,
    telegramRemovalUpdatedAt: nowMs - 1000,
    renewalRequestedAt: nowMs - 500,
  };
  const update = buildVipApprovalDocumentUpdate(
    {
      expiresAtMs: nowMs + 86_400_000,
      telegramUserId: revokedMember.telegramUserId,
    },
    deleted
  );
  const approvedMember: Record<string, unknown> = { ...revokedMember };
  for (const [field, value] of Object.entries(update)) {
    if (value === deleted) {
      delete approvedMember[field];
    } else {
      approvedMember[field] = value;
    }
  }

  assert.equal(approvedMember.status, 'APPROVED');
  for (const field of [
    'telegramRemovalStatus',
    'telegramRemovalError',
    'telegramInviteRevoked',
    'telegramJoinRequestCleared',
    'telegramNotificationSent',
    'telegramRemovalUpdatedAt',
    'renewalRequestedAt',
  ]) {
    assert.equal(field in approvedMember, false);
  }

  const dispatch = buildVipApprovalDispatchPayload({
    memberUid: String(approvedMember.uid),
    displayName: String(approvedMember.displayName),
    email: String(approvedMember.email),
    telegramUserId: String(approvedMember.telegramUserId),
    telegramInviteLink: 'https://t.me/+revoked-invite',
    durationDays: 1,
    expiresAtMs: Number(approvedMember.expiresAtMs),
  });
  assert.equal(dispatch.alertType, 'VIP_APPROVED');
  assert.equal(dispatch.reuseInviteLink, false);

  const telegramInvite = buildVipJoinRequestInviteParams(
    '-100123',
    String(approvedMember.displayName),
    Number(approvedMember.expiresAtMs),
    nowMs
  );
  assert.equal(telegramInvite.creates_join_request, true);
  assert.equal(
    telegramInvite.expire_date,
    Math.floor(Number(approvedMember.expiresAtMs) / 1000)
  );

  assert.equal(
    canApproveVipJoinRequest(
      {
        uid: String(approvedMember.uid),
        displayName: String(approvedMember.displayName),
        status: String(approvedMember.status),
        telegramUserId: String(approvedMember.telegramUserId),
        telegramInviteLinkMode: 'JOIN_REQUEST',
        expiresAtMs: Number(approvedMember.expiresAtMs),
      },
      '123456789',
      nowMs
    ),
    true
  );
});
