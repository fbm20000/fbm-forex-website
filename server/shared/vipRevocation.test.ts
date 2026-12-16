import assert from 'node:assert/strict';
import test from 'node:test';
import {
  revokeVipMembership,
  type TelegramApiResult,
  type VipRevocationOutcome,
  type VipRevocationStore,
  type VipRevocationTarget,
  type VipRevocationTelegramClient,
} from './vipRevocation.js';

function createStore(
  initialTarget: VipRevocationTarget = {
    telegramUserId: '123456789',
    inviteLink: 'https://t.me/+vip-invite',
  }
): VipRevocationStore & {
  status: string;
  savedOutcome: VipRevocationOutcome | null;
} {
  return {
    status: 'APPROVED',
    savedOutcome: null,
    async revokeWebsiteAccess() {
      this.status = 'REVOKED';
      return {
        ...initialTarget,
        previousNotificationSent: this.savedOutcome?.notificationSent ?? false,
      };
    },
    async saveTelegramOutcome(_uid, outcome) {
      this.savedOutcome = outcome;
    },
  };
}

function success<T>(result: T): TelegramApiResult<T> {
  return { ok: true, result };
}

function createTelegramClient(
  overrides: Partial<VipRevocationTelegramClient> = {}
): VipRevocationTelegramClient {
  return {
    async getBot() {
      return success({ id: 777 });
    },
    async getChatMember() {
      return success({
        status: 'administrator',
        can_restrict_members: true,
        can_invite_users: true,
      });
    },
    async declineChatJoinRequest() {
      return success(true);
    },
    async banChatMember() {
      return success(true);
    },
    async revokeChatInviteLink() {
      return success(true);
    },
    async sendRemovalNotification() {
      return success(true);
    },
    ...overrides,
  };
}

test('persists website revocation before removing and notifying the Telegram member', async () => {
  const store = createStore();
  const telegram = createTelegramClient({
    async banChatMember() {
      assert.equal(store.status, 'REVOKED');
      return success(true);
    },
    async sendRemovalNotification() {
      assert.equal(store.status, 'REVOKED');
      return success(true);
    },
  });

  const result = await revokeVipMembership('vip-user', '-100123', store, telegram);

  assert.equal(result.websiteRevoked, true);
  assert.equal(result.telegramRemoved, true);
  assert.equal(result.telegramInviteRevoked, true);
  assert.equal(result.telegramJoinRequestCleared, true);
  assert.equal(result.notificationSent, true);
  assert.equal(store.savedOutcome?.telegramRemovalStatus, 'REMOVED');
});

test('keeps website access revoked and does not send success notice when Telegram ban fails', async () => {
  const store = createStore();
  let notificationCalls = 0;
  const telegram = createTelegramClient({
    async banChatMember() {
      return { ok: false, description: 'Not enough rights to restrict members' };
    },
    async sendRemovalNotification() {
      notificationCalls += 1;
      return success(true);
    },
  });

  const result = await revokeVipMembership('vip-user', '-100123', store, telegram);

  assert.equal(result.websiteRevoked, true);
  assert.equal(result.telegramRemoved, false);
  assert.equal(result.telegramRemovalStatus, 'FAILED');
  assert.match(result.telegramRemovalError || '', /Not enough rights/);
  assert.equal(result.notificationSent, false);
  assert.equal(notificationCalls, 0);
});

test('records missing Telegram linkage without attempting to ban an unverified ID', async () => {
  const store = createStore({ inviteLink: 'https://t.me/+vip-invite' });
  let banCalls = 0;
  const telegram = createTelegramClient({
    async banChatMember() {
      banCalls += 1;
      return success(true);
    },
  });

  const result = await revokeVipMembership('vip-user', '-100123', store, telegram);

  assert.equal(result.websiteRevoked, true);
  assert.equal(result.telegramRemoved, false);
  assert.equal(result.telegramInviteRevoked, true);
  assert.match(result.telegramRemovalError || '', /No verified Telegram account/);
  assert.equal(banCalls, 0);
});

test('does not contact Telegram when Firestore cannot persist the revocation', async () => {
  const store = createStore();
  store.revokeWebsiteAccess = async () => {
    throw new Error('Firestore write failed');
  };
  let botCalls = 0;
  const telegram = createTelegramClient({
    async getBot() {
      botCalls += 1;
      return success({ id: 777 });
    },
  });

  await assert.rejects(
    revokeVipMembership('vip-user', '-100123', store, telegram),
    /Firestore write failed/
  );
  assert.equal(botCalls, 0);
});

test('does not repeat a successful Telegram notification during a cleanup retry', async () => {
  const store = createStore();
  let notificationCalls = 0;
  const telegram = createTelegramClient({
    async sendRemovalNotification() {
      notificationCalls += 1;
      return success(true);
    },
  });

  await revokeVipMembership('vip-user', '-100123', store, telegram);
  await revokeVipMembership('vip-user', '-100123', store, telegram);
  assert.equal(notificationCalls, 1);
});

test('does not repeat Telegram operations while an expiration removal is in progress', async () => {
  const store = createStore({
    alreadyProcessed: true,
    removalStatus: 'PENDING',
    inviteRevoked: false,
  });
  let telegramCalls = 0;
  const telegram = createTelegramClient({
    async getBot() {
      telegramCalls += 1;
      return success({ id: 777 });
    },
  });

  const result = await revokeVipMembership('vip-user', '-100123', store, telegram);

  assert.equal(result.telegramRemovalStatus, 'PENDING');
  assert.equal(result.telegramRemoved, false);
  assert.equal(telegramCalls, 0);
});
