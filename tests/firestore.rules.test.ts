import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';

const projectId = 'demo-fbm-rules';
const createdAt = Timestamp.fromMillis(1_700_000_000_000);
let testEnv: RulesTestEnvironment;

before(async () => {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules,
    },
  });
});

after(async () => {
  await testEnv.cleanup();
});

async function seedDocuments(documents: Record<string, Record<string, unknown>>) {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const firestore = context.firestore();
    await Promise.all(
      Object.entries(documents).map(([path, data]) =>
        setDoc(doc(firestore, path), data)
      )
    );
  });
}

function sharedTrade() {
  return {
    id: 'trade-1',
    authorId: 'owner-1',
    authorName: 'Owner',
    symbol: 'EUR/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    entryPrice: '1.1000',
    stopLoss: '1.0900',
    tp1: '1.1100',
    riskPct: '1%',
    status: 'ACTIVE',
    setupType: 'Swing Setup',
    notes: 'Trade setup',
    likesCount: 0,
    copiedCount: 0,
    createdAt,
    updatedAt: createdAt,
  };
}

function vipPayload() {
  return {
    id: 'vip-trade-1',
    tradeId: 'vip-trade-1',
    entryPrice: '1.1000',
    stopLoss: '1.0900',
    tp1: '1.1100',
    notes: 'Private setup',
    updatedAt: createdAt,
  };
}

function vipMember(uid: string, status: string, expiresAtMs?: number) {
  return {
    uid,
    email: `${uid}@example.com`,
    displayName: 'VIP Trader',
    traderHandle: 'vip_trader',
    status,
    createdAt,
    updatedAt: createdAt,
    ...(expiresAtMs === undefined ? {} : { expiresAtMs }),
  };
}

function authenticatedFirestore(uid: string, claims: Record<string, unknown> = {}) {
  return testEnv.authenticatedContext(uid, claims).firestore();
}

test('unauthenticated and non-VIP users cannot read private VIP payloads', async () => {
  await seedDocuments({ 'vipPayloads/vip-trade-1': vipPayload() });

  const unauthenticated = testEnv.unauthenticatedContext().firestore();
  const regularUser = authenticatedFirestore('regular-user', {
    email: 'regular@example.com',
    email_verified: true,
  });
  const owner = authenticatedFirestore('owner-1', {
    email: 'ma12mobright@gmail.com',
    email_verified: true,
  });

  await assertFails(getDoc(doc(unauthenticated, 'vipPayloads/vip-trade-1')));
  await assertFails(getDoc(doc(regularUser, 'vipPayloads/vip-trade-1')));
  await assertFails(getDocs(collection(regularUser, 'vipPayloads')));
  await assertSucceeds(getDocs(collection(owner, 'vipPayloads')));
});

test('approved active VIPs can read payloads but expired VIPs cannot', async () => {
  await seedDocuments({
    'vipPayloads/vip-trade-1': vipPayload(),
    'vipMembers/active-vip': vipMember(
      'active-vip',
      'APPROVED',
      Date.now() + 60_000
    ),
    'vipMembers/expired-vip': vipMember(
      'expired-vip',
      'APPROVED',
      Date.now() - 60_000
    ),
  });

  const activeVip = authenticatedFirestore('active-vip', {
    email: 'active@example.com',
    email_verified: true,
  });
  const expiredVip = authenticatedFirestore('expired-vip', {
    email: 'expired@example.com',
    email_verified: true,
  });

  await assertSucceeds(getDoc(doc(activeVip, 'vipPayloads/vip-trade-1')));
  await assertFails(getDoc(doc(expiredVip, 'vipPayloads/vip-trade-1')));
});

test('non-owners cannot edit trades or change a VIP member status', async () => {
  await seedDocuments({
    'sharedTrades/trade-1': sharedTrade(),
    'vipMembers/member-1': vipMember('member-1', 'PENDING'),
  });

  const regularUser = authenticatedFirestore('regular-user', {
    email: 'regular@example.com',
    email_verified: true,
  });

  await assertFails(
    updateDoc(doc(regularUser, 'sharedTrades/trade-1'), {
      status: 'IN_PROFIT',
      updatedAt: serverTimestamp(),
    })
  );
  await assertFails(deleteDoc(doc(regularUser, 'sharedTrades/trade-1')));
  await assertFails(
    updateDoc(doc(regularUser, 'vipMembers/member-1'), {
      status: 'APPROVED',
      updatedAt: serverTimestamp(),
    })
  );
});

test('the verified owner can update shared trades, VIP payloads, and membership status', async () => {
  await seedDocuments({
    'sharedTrades/trade-1': sharedTrade(),
    'vipPayloads/vip-trade-1': vipPayload(),
    'vipMembers/member-1': vipMember('member-1', 'PENDING'),
  });

  const owner = authenticatedFirestore('owner-1', {
    email: 'ma12mobright@gmail.com',
    email_verified: true,
  });

  await assertSucceeds(
    updateDoc(doc(owner, 'sharedTrades/trade-1'), {
      status: 'IN_PROFIT',
      updatedAt: serverTimestamp(),
    })
  );
  await assertSucceeds(
    updateDoc(doc(owner, 'vipPayloads/vip-trade-1'), {
      notes: 'Updated private setup',
      updatedAt: serverTimestamp(),
    })
  );
  await assertSucceeds(
    updateDoc(doc(owner, 'vipMembers/member-1'), {
      status: 'APPROVED',
      updatedAt: serverTimestamp(),
    })
  );
});
