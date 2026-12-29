import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOwnerCompletionDispatchExtra,
  canApplyOwnerCompletion,
  isOwnerCompletion,
} from './tradeCompletionClaim';

test('only TP1 and automatic TP completion statuses use the owner completion transaction', () => {
  assert.equal(isOwnerCompletion('TP1_HIT'), true);
  assert.equal(isOwnerCompletion('CLOSED_WIN', 'FULL_TP_HIT'), true);
  assert.equal(isOwnerCompletion('CLOSED_WIN', 'TP2_HIT'), true);
  assert.equal(isOwnerCompletion('CLOSED_WIN', 'MANUAL_CLOSE'), false);
  assert.equal(isOwnerCompletion('CLOSED_WIN', 'BREAKEVEN'), false);
  assert.equal(isOwnerCompletion('CLOSED_LOSS'), false);
});

test('owner completion claim rejects stale status or updatedAt', () => {
  assert.equal(canApplyOwnerCompletion('ACTIVE', 'ACTIVE', 100, 100), true);
  assert.equal(canApplyOwnerCompletion('CLOSED_WIN', 'ACTIVE', 100, 100), false);
  assert.equal(canApplyOwnerCompletion('ACTIVE', 'ACTIVE', 101, 100), false);
});

test('one winner leaves the other completion attempt stale', () => {
  let currentStatus = 'ACTIVE';
  let currentUpdatedAt = 100;
  const first = canApplyOwnerCompletion(
    currentStatus,
    'ACTIVE',
    currentUpdatedAt,
    100
  );
  assert.equal(first, true);
  currentStatus = 'CLOSED_WIN';
  currentUpdatedAt = 101;
  assert.equal(
    canApplyOwnerCompletion(currentStatus, 'ACTIVE', currentUpdatedAt, 100),
    false
  );
});

test('owner and scheduler processing the same single-target TP has one winner', () => {
  const ownerWins = canApplyOwnerCompletion('ACTIVE', 'ACTIVE', 100, 100);
  assert.equal(ownerWins, true);
  assert.equal(
    canApplyOwnerCompletion('CLOSED_WIN', 'ACTIVE', 101, 100),
    false
  );
});

test('owner and scheduler processing the same two-target TP2 has one winner', () => {
  const schedulerWins = canApplyOwnerCompletion('ACTIVE', 'ACTIVE', 200, 200);
  assert.equal(schedulerWins, true);
  assert.equal(
    canApplyOwnerCompletion('CLOSED_WIN', 'ACTIVE', 201, 200),
    false
  );
});

test('repeated owner clicks cannot apply a completion twice', () => {
  assert.equal(canApplyOwnerCompletion('ACTIVE', 'ACTIVE', 300, 300), true);
  assert.equal(
    canApplyOwnerCompletion('CLOSED_WIN', 'ACTIVE', 301, 300),
    false
  );
});

test('manual close and SL states block a delayed TP completion', () => {
  assert.equal(
    canApplyOwnerCompletion('CLOSED_WIN', 'ACTIVE', 400, 400),
    false
  );
  assert.equal(
    canApplyOwnerCompletion('CLOSED_LOSS', 'ACTIVE', 400, 400),
    false
  );
});

test('scheduler retry after the first completion sees a stale status', () => {
  assert.equal(canApplyOwnerCompletion('ACTIVE', 'ACTIVE', 500, 500), true);
  assert.equal(
    canApplyOwnerCompletion('CLOSED_WIN', 'ACTIVE', 501, 500),
    false
  );
});

test('TP1 owner completion dispatch includes the owner delivery event ID', () => {
  assert.deepEqual(
    buildOwnerCompletionDispatchExtra({
      schedulerEventId: 'owner_trade-1_0_TP1_HIT_MILESTONE_100',
    }),
    {
      schedulerEventId: 'owner_trade-1_0_TP1_HIT_MILESTONE_100',
    }
  );
});
