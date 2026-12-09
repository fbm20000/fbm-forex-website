import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canApproveVipJoinRequest,
  type VerifiedVipMember,
} from './firebaseAdmin.js';

const nowMs = 1_800_000_000_000;
const activeMember: VerifiedVipMember = {
  uid: 'website-user',
  displayName: 'VIP Member',
  status: 'APPROVED',
  telegramUserId: '123456789',
  telegramInviteLinkMode: 'JOIN_REQUEST',
  expiresAtMs: nowMs + 60_000,
};

test('allows an active join request from the linked Telegram account', () => {
  assert.equal(
    canApproveVipJoinRequest(activeMember, '123456789', nowMs),
    true
  );
});

test('rejects a join request from a different Telegram account', () => {
  assert.equal(
    canApproveVipJoinRequest(activeMember, '987654321', nowMs),
    false
  );
});

test('rejects expired, unapproved, or non-join-request memberships', () => {
  assert.equal(
    canApproveVipJoinRequest(
      { ...activeMember, expiresAtMs: nowMs },
      '123456789',
      nowMs
    ),
    false
  );
  assert.equal(
    canApproveVipJoinRequest(
      { ...activeMember, status: 'REVOKED' },
      '123456789',
      nowMs
    ),
    false
  );
  assert.equal(
    canApproveVipJoinRequest(
      { ...activeMember, telegramInviteLinkMode: undefined },
      '123456789',
      nowMs
    ),
    false
  );
});
