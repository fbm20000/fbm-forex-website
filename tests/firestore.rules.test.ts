import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, afterEach, before, test } from 'node:test';
import {
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getFirestore,
  getDocs,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  query,
  where,
  writeBatch,
  type EmulatorMockTokenOptions,
  type Firestore,
} from 'firebase/firestore';

const projectId = 'demo-fbm-rules';
const databaseId = 'ai-studio-fbmforex-3537127e-86b0-450f-bc16-4caca9550980';
const emulatorHost = '127.0.0.1';
const emulatorPort = 8080;
const createdAt = Timestamp.fromMillis(1_700_000_000_000);
const testApps = new Set<FirebaseApp>();
let nextAppId = 0;

function namedDatabaseCleanupUrl(): URL {
  const url = new URL(
    `/emulator/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(databaseId)}/documents`,
    `http://${emulatorHost}:${emulatorPort}`
  );
  assert.equal(url.hostname, emulatorHost);
  assert.equal(url.port, String(emulatorPort));
  assert.equal(
    url.pathname,
    `/emulator/v1/projects/${projectId}/databases/${databaseId}/documents`
  );
  return url;
}

async function clearNamedDatabase(): Promise<void> {
  const response = await fetch(namedDatabaseCleanupUrl(), { method: 'DELETE' });
  if (!response.ok) {
    throw new Error(
      `Unable to clear emulator database ${projectId}/${databaseId}: ${await response.text()}`
    );
  }
}

function namedFirestore(
  mockUserToken?: EmulatorMockTokenOptions | 'owner'
): Firestore {
  const app = initializeApp(
    { projectId },
    `${projectId}-rules-test-${nextAppId++}`
  );
  testApps.add(app);
  assert.equal(app.options.projectId, projectId);

  const firestore = getFirestore(app, databaseId);
  if (mockUserToken === undefined) {
    connectFirestoreEmulator(firestore, emulatorHost, emulatorPort);
  } else {
    connectFirestoreEmulator(firestore, emulatorHost, emulatorPort, {
      mockUserToken,
    });
  }
  return firestore;
}

before(async () => {
  assert.equal(projectId, 'demo-fbm-rules');
  assert.equal(databaseId, 'ai-studio-fbmforex-3537127e-86b0-450f-bc16-4caca9550980');
  assert.equal(emulatorHost, '127.0.0.1');
  assert.equal(emulatorPort, 8080);
  const firebaseConfig: {
    firestore?: Array<{ database?: string; rules?: string }>;
  } = JSON.parse(
    await readFile(new URL('../firebase.test.json', import.meta.url), 'utf8')
  );
  assert.equal(firebaseConfig.firestore?.length, 1);
  assert.equal(firebaseConfig.firestore?.[0]?.database, databaseId);
  assert.equal(firebaseConfig.firestore?.[0]?.rules, 'firestore.rules');
  await clearNamedDatabase();
});

afterEach(async () => {
  try {
    await clearNamedDatabase();
  } finally {
    await Promise.all(Array.from(testApps, deleteApp));
    testApps.clear();
  }
});

after(async () => {
  try {
    await clearNamedDatabase();
  } finally {
    await Promise.all(Array.from(testApps, deleteApp));
    testApps.clear();
  }
});

async function seedDocuments(
  documents: Record<string, Record<string, unknown>>
): Promise<void> {
  await clearNamedDatabase();
  const firestore = namedFirestore('owner');
  await Promise.all(
    Object.entries(documents).map(([path, data]) =>
      setDoc(doc(firestore, path), data)
    )
  );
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
    isVip: false,
    likesCount: 0,
    copiedCount: 0,
    createdAt,
    updatedAt: createdAt,
  };
}

function maskedVipSharedTrade(id = 'vip-trade-1') {
  return {
    ...sharedTrade(),
    id,
    isVip: true,
    entryPrice: 'VIP_LOCKED',
    stopLoss: 'VIP_LOCKED',
    tp1: 'VIP_LOCKED',
    tp2: 'VIP_LOCKED',
    notes:
      'VIP members only — request VIP access or sign in with an approved VIP account to view exact entry, stop-loss, and take-profit levels.',
    snapshotUrl: null,
    outcomeImageUrl: null,
  };
}

function vipPayload(tradeId = 'vip-trade-1') {
  return {
    id: tradeId,
    tradeId,
    entryPrice: '1.1000',
    stopLoss: '1.0900',
    tp1: '1.1100',
    notes: 'Private setup',
    timeline: [
      {
        id: 'vip-event-1',
        tradeId,
        authorId: 'owner-1',
        kind: 'PUBLISHED',
        status: 'ACTIVE',
        note: 'VIP-only timeline note',
        createdAt: 1_700_000_000_000,
      },
    ],
    updatedAt: createdAt,
  };
}

function timelineEvent(id = 'event-1', note = 'Public update') {
  return {
    id,
    tradeId: 'trade-1',
    authorId: 'owner-1',
    kind: 'RUNNING',
    status: 'IN_PROFIT',
    note,
    createdAt,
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

interface AuthClaims {
  email?: string;
  email_verified?: boolean;
}

function authenticatedFirestore(
  uid: string,
  claims: AuthClaims = {}
): Firestore {
  return namedFirestore({
    ...claims,
    sub: uid,
    user_id: uid,
  });
}

function anonymousFirestore(): Firestore {
  return namedFirestore();
}

function verifiedUserFirestore(
  uid: string,
  claims: AuthClaims = {}
): Firestore {
  return authenticatedFirestore(uid, {
    email: `${uid}@example.com`,
    email_verified: true,
    ...claims,
  });
}

function ownerFirestore(): Firestore {
  return verifiedUserFirestore('owner-1', {
    email: 'ma12mobright@gmail.com',
  });
}

function vipFirestore(uid: string, email = `${uid}@example.com`): Firestore {
  return verifiedUserFirestore(uid, { email });
}

test('owner creates public and VIP trades with the authenticated UID', async () => {
  const ownerUid = 'share-owner-emulator';
  const owner = verifiedUserFirestore(ownerUid, {
    email: 'ma12mobright@gmail.com',
  });
  const regular = verifiedUserFirestore('regular-user', {
    email: 'regular@example.com',
  });
  const anonymous = anonymousFirestore();

  await assertSucceeds(
    setDoc(doc(owner, 'sharedTrades/trd_public_owner'), {
      ...sharedTrade(),
      id: 'trd_public_owner',
      authorId: ownerUid,
      authorName: 'Owner',
      snapshotUrl: '/api/signal-card.png?symbol=XAU%2FUSD&side=BUY&orderType=MARKET',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  await assertSucceeds(
    setDoc(doc(owner, 'sharedTrades/trd_vip_owner'), {
      ...maskedVipSharedTrade('trd_vip_owner'),
      authorId: ownerUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  const missingAuthor = {
    ...sharedTrade(),
    id: 'trd_missing_owner',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  Reflect.deleteProperty(missingAuthor, 'authorId');
  await assertFails(
    setDoc(doc(owner, 'sharedTrades/trd_missing_owner'), missingAuthor)
  );

  await assertFails(
    setDoc(doc(owner, 'sharedTrades/trd_mismatched_owner'), {
      ...sharedTrade(),
      id: 'trd_mismatched_owner',
      authorId: 'regular-user',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  await assertFails(
    setDoc(doc(regular, 'sharedTrades/trd_regular_owner'), {
      ...sharedTrade(),
      id: 'trd_regular_owner',
      authorId: 'regular-user',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  await assertFails(
    setDoc(doc(anonymous, 'sharedTrades/trd_anonymous_owner'), {
      ...sharedTrade(),
      id: 'trd_anonymous_owner',
      authorId: 'owner-1',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
});

test('exact public publish batch matches shared trade and timeline rules', async () => {
  const ownerUid = 'share-owner-emulator';
  const owner = verifiedUserFirestore(ownerUid, {
    email: 'ma12mobright@gmail.com',
  });
  const tradeId = 'trd_public_owner_batch';
  const eventId = 'evt_public_owner_batch';
  const trade = {
    id: tradeId,
    authorId: ownerUid,
    authorName: 'Owner',
    symbol: 'XAU/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    entryPrice: '4350.00',
    stopLoss: '4320.00',
    tp1: '4380.00',
    tp2: '4400.00',
    riskPct: '1.0%',
    status: 'ACTIVE',
    setupType: 'High Conviction',
    notes: 'Manage Your Risk',
    snapshotUrl:
      '/api/signal-card.png?symbol=XAU%2FUSD&side=BUY&orderType=MARKET',
    isVip: false,
    telegramTarget: 'AUTO',
    autoTriggerAlerts: true,
    autoProfitAlertEnabled: true,
    autoProfitPips: 300,
    autoProfitMoveSlBe: false,
    autoTp1MoveSlBe: false,
    autoNearTp1Enabled: true,
    autoNearTp2Enabled: true,
    autoNearTpBufferPips: 8,
    likesCount: 0,
    copiedCount: 0,
    timelineCount: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const timelineEvent = {
    id: eventId,
    tradeId,
    authorId: ownerUid,
    kind: 'PUBLISHED',
    status: 'ACTIVE',
    note: 'Manage Your Risk',
    createdAt: serverTimestamp(),
  };

  const batch = writeBatch(owner);
  batch.set(doc(owner, `sharedTrades/${tradeId}`), trade);
  batch.set(
    doc(owner, `sharedTrades/${tradeId}/timeline/${eventId}`),
    timelineEvent
  );
  await assertSucceeds(batch.commit());
});

test('exact VIP publish batch matches masked trade and private payload rules', async () => {
  const ownerUid = 'share-owner-emulator';
  const owner = verifiedUserFirestore(ownerUid, {
    email: 'ma12mobright@gmail.com',
  });
  const tradeId = 'trd_vip_batch_owner';
  const eventId = 'evt_vip_batch_owner';
  const trade = {
    ...maskedVipSharedTrade(tradeId),
    authorId: ownerUid,
    authorName: 'Owner',
    symbol: 'XAU/USD',
    orderType: 'MARKET',
    timeframe: '1H',
    riskPct: '1.0%',
    setupType: 'High Conviction',
    telegramTarget: 'AUTO',
    autoTriggerAlerts: true,
    autoProfitAlertEnabled: true,
    autoProfitPips: 300,
    autoProfitMoveSlBe: false,
    autoTp1MoveSlBe: false,
    autoNearTp1Enabled: true,
    autoNearTp2Enabled: true,
    autoNearTpBufferPips: 8,
    timelineCount: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const privatePayload = {
    id: tradeId,
    tradeId,
    entryPrice: '4350.00',
    stopLoss: '4320.00',
    tp1: '4380.00',
    tp2: '4400.00',
    notes: 'Manage Your Risk',
    snapshotUrl:
      '/api/signal-card.png?symbol=XAU%2FUSD&side=BUY&orderType=MARKET',
    timeline: [
      {
        id: eventId,
        tradeId,
        authorId: ownerUid,
        kind: 'PUBLISHED',
        status: 'ACTIVE',
        note: 'Manage Your Risk',
        createdAt: Date.now(),
      },
    ],
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(owner);
  batch.set(doc(owner, `sharedTrades/${tradeId}`), trade);
  batch.set(doc(owner, `vipPayloads/${tradeId}`), privatePayload);
  await assertSucceeds(batch.commit());
});

test('shared trade reads and writes fail closed for unclassified or unmasked VIP data', async () => {
  const missingFlagTrade = sharedTrade();
  Reflect.deleteProperty(missingFlagTrade, 'isVip');
  await seedDocuments({
    'sharedTrades/trade-1': sharedTrade(),
    'sharedTrades/vip-trade-1': maskedVipSharedTrade(),
    'sharedTrades/unmasked-vip': {
      ...sharedTrade(),
      id: 'unmasked-vip',
      isVip: true,
    },
    'sharedTrades/missing-classification': missingFlagTrade,
    'sharedTrades/malformed-classification': {
      ...sharedTrade(),
      id: 'malformed-classification',
      isVip: 'false',
    },
    'vipMembers/active-vip': vipMember(
      'active-vip',
      'APPROVED',
      Date.now() + 60_000
    ),
  });

  const anonymous = anonymousFirestore();
  const activeVip = vipFirestore('active-vip', 'active@example.com');
  const owner = ownerFirestore();

  await assertSucceeds(getDoc(doc(anonymous, 'sharedTrades/trade-1')));
  await assertSucceeds(getDoc(doc(anonymous, 'sharedTrades/vip-trade-1')));
  await assertFails(getDoc(doc(anonymous, 'sharedTrades/unmasked-vip')));
  await assertFails(
    getDoc(doc(anonymous, 'sharedTrades/missing-classification'))
  );
  await assertFails(
    getDoc(doc(anonymous, 'sharedTrades/malformed-classification'))
  );
  await assertFails(getDocs(collection(anonymous, 'sharedTrades')));
  const publicTrades = await assertSucceeds(
    getDocs(query(collection(anonymous, 'sharedTrades'), where('isVip', '==', false)))
  );
  assert.deepEqual(publicTrades.docs.map((trade) => trade.id), ['trade-1']);
  const publicVipTeasers = await assertSucceeds(
    getDocs(
      query(
        collection(anonymous, 'sharedTrades'),
        where('isVip', '==', true),
        where('entryPrice', '==', 'VIP_LOCKED'),
        where('stopLoss', '==', 'VIP_LOCKED'),
        where('tp1', '==', 'VIP_LOCKED'),
        where('tp2', '==', 'VIP_LOCKED'),
        where(
          'notes',
          '==',
          'VIP members only — request VIP access or sign in with an approved VIP account to view exact entry, stop-loss, and take-profit levels.'
        ),
        where('snapshotUrl', '==', null),
        where('outcomeImageUrl', '==', null)
      )
    )
  );
  assert.deepEqual(
    publicVipTeasers.docs.map((trade) => trade.id),
    ['vip-trade-1']
  );
  await assertSucceeds(
    getDoc(doc(activeVip, 'sharedTrades/unmasked-vip'))
  );
  await assertSucceeds(
    getDoc(doc(owner, 'sharedTrades/missing-classification'))
  );

  const validVip = maskedVipSharedTrade('valid-vip-write');
  await assertSucceeds(
    setDoc(doc(owner, 'sharedTrades/valid-vip-write'), {
      ...validVip,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  const missingFlagWrite = {
    ...sharedTrade(),
    id: 'missing-flag-write',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  Reflect.deleteProperty(missingFlagWrite, 'isVip');
  await assertFails(
    setDoc(doc(owner, 'sharedTrades/missing-flag-write'), missingFlagWrite)
  );

  for (const invalidTrade of [
    {
      ...sharedTrade(),
      id: 'malformed-flag-write',
      isVip: 'true',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    {
      ...maskedVipSharedTrade('unmasked-vip-write'),
      entryPrice: '1.1000',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  ]) {
    await assertFails(
      setDoc(
        doc(owner, `sharedTrades/${invalidTrade.id}`),
        invalidTrade
      )
    );
  }
});

test('unauthenticated and non-VIP users cannot read private VIP payloads', async () => {
  await seedDocuments({ 'vipPayloads/vip-trade-1': vipPayload() });

  const unauthenticated = anonymousFirestore();
  const regularUser = verifiedUserFirestore('regular-user', {
    email: 'regular@example.com',
  });
  const owner = ownerFirestore();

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

  const activeVip = vipFirestore('active-vip', 'active@example.com');
  const expiredVip = vipFirestore('expired-vip', 'expired@example.com');

  await assertSucceeds(getDoc(doc(activeVip, 'vipPayloads/vip-trade-1')));
  await assertFails(getDoc(doc(expiredVip, 'vipPayloads/vip-trade-1')));
});

test('anonymous users can read public timelines but not VIP timelines', async () => {
  await seedDocuments({
    'sharedTrades/trade-1': sharedTrade(),
    'sharedTrades/trade-1/timeline/event-1': timelineEvent(),
    'sharedTrades/vip-trade-1': {
      ...sharedTrade(),
      id: 'vip-trade-1',
      isVip: true,
    },
    'sharedTrades/vip-trade-1/timeline/event-1': {
      ...timelineEvent(),
      tradeId: 'vip-trade-1',
    },
    'vipMembers/active-vip': vipMember(
      'active-vip',
      'APPROVED',
      Date.now() + 60_000
    ),
  });

  const anonymous = anonymousFirestore();
  const activeVip = vipFirestore('active-vip', 'active@example.com');
  const owner = ownerFirestore();

  await assertSucceeds(
    getDoc(doc(anonymous, 'sharedTrades/trade-1/timeline/event-1'))
  );
  await assertSucceeds(
    getDocs(collection(anonymous, 'sharedTrades/trade-1/timeline'))
  );
  await assertFails(
    getDoc(doc(anonymous, 'sharedTrades/vip-trade-1/timeline/event-1'))
  );
  await assertFails(
    getDocs(collection(anonymous, 'sharedTrades/vip-trade-1/timeline'))
  );
  await assertSucceeds(
    getDocs(collection(activeVip, 'sharedTrades/vip-trade-1/timeline'))
  );
  await assertSucceeds(
    getDoc(doc(owner, 'sharedTrades/vip-trade-1/timeline/event-1'))
  );
});

test('anonymous, VIP, and owner reads fail closed for missing or malformed parents', async () => {
  const missingFlagTrade = sharedTrade();
  Reflect.deleteProperty(missingFlagTrade, 'isVip');
  await seedDocuments({
    'sharedTrades/orphan/timeline/event-1': {
      ...timelineEvent(),
      tradeId: 'orphan',
    },
    'sharedTrades/missing-flag': missingFlagTrade,
    'sharedTrades/missing-flag/timeline/event-1': {
      ...timelineEvent(),
      tradeId: 'missing-flag',
    },
    'sharedTrades/malformed-flag': {
      ...sharedTrade(),
      isVip: 'false',
    },
    'sharedTrades/malformed-flag/timeline/event-1': {
      ...timelineEvent(),
      tradeId: 'malformed-flag',
    },
    'vipMembers/active-vip': vipMember(
      'active-vip',
      'APPROVED',
      Date.now() + 60_000
    ),
  });

  const anonymous = anonymousFirestore();
  const activeVip = vipFirestore('active-vip', 'active@example.com');
  const owner = ownerFirestore();

  for (const tradeId of ['orphan', 'missing-flag', 'malformed-flag']) {
    const timeline = `sharedTrades/${tradeId}/timeline`;
    await assertFails(getDoc(doc(anonymous, `${timeline}/event-1`)));
    await assertFails(getDocs(collection(anonymous, timeline)));
    await assertFails(getDocs(collection(activeVip, timeline)));
    await assertFails(getDoc(doc(owner, `${timeline}/event-1`)));
  }
});

test('public-to-VIP conversion retains public history but blocks anonymous reads', async () => {
  await seedDocuments({
    'sharedTrades/trade-1': sharedTrade(),
    'sharedTrades/trade-1/timeline/event-1': timelineEvent(),
    'vipMembers/active-vip': vipMember(
      'active-vip',
      'APPROVED',
      Date.now() + 60_000
    ),
  });

  const owner = ownerFirestore();
  const anonymous = anonymousFirestore();
  const activeVip = vipFirestore('active-vip', 'active@example.com');

  await updateDoc(doc(owner, 'sharedTrades/trade-1'), {
    isVip: true,
    entryPrice: 'VIP_LOCKED',
    stopLoss: 'VIP_LOCKED',
    tp1: 'VIP_LOCKED',
    tp2: 'VIP_LOCKED',
    notes:
      'VIP members only — request VIP access or sign in with an approved VIP account to view exact entry, stop-loss, and take-profit levels.',
    snapshotUrl: null,
    outcomeImageUrl: null,
    updatedAt: serverTimestamp(),
  });
  await setDoc(doc(owner, 'vipPayloads/trade-1'), {
    ...vipPayload('trade-1'),
    updatedAt: serverTimestamp(),
  });

  await assertFails(
    getDocs(collection(anonymous, 'sharedTrades/trade-1/timeline'))
  );
  await assertSucceeds(
    getDocs(collection(activeVip, 'sharedTrades/trade-1/timeline'))
  );
  const retainedHistory = await getDocs(
    collection(owner, 'sharedTrades/trade-1/timeline')
  );
  assert.equal(retainedHistory.size, 1);
  await assertFails(getDoc(doc(anonymous, 'vipPayloads/trade-1')));
});

test('VIP-to-public conversion keeps VIP history private and exposes only public events', async () => {
  await seedDocuments({
    'sharedTrades/trade-1': {
      ...sharedTrade(),
      isVip: true,
      entryPrice: 'VIP_LOCKED',
      stopLoss: 'VIP_LOCKED',
      tp1: 'VIP_LOCKED',
      notes: 'VIP trade details are locked',
    },
    'sharedTrades/trade-1/timeline/public-event': timelineEvent(
      'public-event',
      'Public-safe historical update'
    ),
    'vipPayloads/trade-1': vipPayload('trade-1'),
  });

  const owner = ownerFirestore();
  const anonymous = anonymousFirestore();

  await updateDoc(doc(owner, 'sharedTrades/trade-1'), {
    isVip: false,
    entryPrice: '1.1000',
    stopLoss: '1.0900',
    tp1: '1.1100',
    notes: 'Public trade setup',
    updatedAt: serverTimestamp(),
  });
  await setDoc(
    doc(owner, 'sharedTrades/trade-1/timeline/public-conversion'),
    {
      ...timelineEvent('public-conversion', 'Returned to public trading'),
      createdAt: serverTimestamp(),
    }
  );

  const publicEvents = await getDocs(
    collection(anonymous, 'sharedTrades/trade-1/timeline')
  );
  assert.deepEqual(
    publicEvents.docs.map((eventDoc) => eventDoc.id).sort(),
    ['public-conversion', 'public-event']
  );
  await assertFails(getDoc(doc(anonymous, 'vipPayloads/trade-1')));
  const retainedVipPayload = await getDoc(doc(owner, 'vipPayloads/trade-1'));
  assert.equal(retainedVipPayload.data()?.timeline[0].note, 'VIP-only timeline note');
});

test('deleting a trade atomically tombstones it and blocks timeline access after ID reuse', async () => {
  await seedDocuments({
    'sharedTrades/trade-1': sharedTrade(),
    'sharedTrades/trade-1/timeline/event-1': timelineEvent(),
    'vipPayloads/trade-1': vipPayload('trade-1'),
    'vipMembers/active-vip': vipMember(
      'active-vip',
      'APPROVED',
      Date.now() + 60_000
    ),
  });

  const owner = ownerFirestore();
  const anonymous = anonymousFirestore();
  const activeVip = vipFirestore('active-vip', 'active@example.com');

  await assertFails(
    setDoc(doc(owner, 'deletedTradeIds/orphan'), {
      tradeId: 'orphan',
      deletedAt: serverTimestamp(),
    })
  );
  await assertFails(
    setDoc(doc(owner, 'deletedTradeIds/trade-1'), {
      tradeId: 'trade-1',
      deletedAt: serverTimestamp(),
    })
  );
  await assertFails(deleteDoc(doc(owner, 'sharedTrades/trade-1')));

  const invalidDeleteBatch = writeBatch(owner);
  invalidDeleteBatch.delete(doc(owner, 'sharedTrades/trade-1'));
  invalidDeleteBatch.delete(doc(owner, 'vipPayloads/trade-1'));
  invalidDeleteBatch.set(doc(owner, 'deletedTradeIds/trade-1'), {
    tradeId: 'wrong-trade-id',
    deletedAt: serverTimestamp(),
  });
  await assertFails(invalidDeleteBatch.commit());

  let stateAfterFailedDelete = {
    tradeExists: false,
    payloadExists: false,
    tombstoneExists: true,
  };
  {
    const firestore = namedFirestore('owner');
    const [trade, payload, tombstone] = await Promise.all([
      getDoc(doc(firestore, 'sharedTrades/trade-1')),
      getDoc(doc(firestore, 'vipPayloads/trade-1')),
      getDoc(doc(firestore, 'deletedTradeIds/trade-1')),
    ]);
    stateAfterFailedDelete = {
      tradeExists: trade.exists(),
      payloadExists: payload.exists(),
      tombstoneExists: tombstone.exists(),
    };
  }
  assert.equal(stateAfterFailedDelete.tradeExists, true);
  assert.equal(stateAfterFailedDelete.payloadExists, true);
  assert.equal(stateAfterFailedDelete.tombstoneExists, false);

  const deleteBatch = writeBatch(owner);
  deleteBatch.delete(doc(owner, 'sharedTrades/trade-1'));
  deleteBatch.delete(doc(owner, 'vipPayloads/trade-1'));
  deleteBatch.set(doc(owner, 'deletedTradeIds/trade-1'), {
    tradeId: 'trade-1',
    deletedAt: serverTimestamp(),
  });
  await assertSucceeds(deleteBatch.commit());

  let stateAfterDelete = {
    tradeExists: true,
    payloadExists: true,
    tombstoneTradeId: '',
    timelineEventExists: false,
  };
  {
    const firestore = namedFirestore('owner');
    const [trade, payload, tombstone, timelineEventSnapshot] =
      await Promise.all([
        getDoc(doc(firestore, 'sharedTrades/trade-1')),
        getDoc(doc(firestore, 'vipPayloads/trade-1')),
        getDoc(doc(firestore, 'deletedTradeIds/trade-1')),
        getDoc(doc(firestore, 'sharedTrades/trade-1/timeline/event-1')),
      ]);
    stateAfterDelete = {
      tradeExists: trade.exists(),
      payloadExists: payload.exists(),
      tombstoneTradeId: tombstone.data()?.tradeId ?? '',
      timelineEventExists: timelineEventSnapshot.exists(),
    };
  }
  assert.equal(stateAfterDelete.tradeExists, false);
  assert.equal(stateAfterDelete.payloadExists, false);
  assert.equal(stateAfterDelete.tombstoneTradeId, 'trade-1');
  assert.equal(stateAfterDelete.timelineEventExists, true);

  const timeline = 'sharedTrades/trade-1/timeline';
  await assertFails(getDoc(doc(anonymous, `${timeline}/event-1`)));
  await assertFails(getDocs(collection(anonymous, timeline)));
  await assertFails(getDoc(doc(activeVip, `${timeline}/event-1`)));
  await assertFails(getDocs(collection(activeVip, timeline)));

  await assertFails(
    setDoc(doc(owner, 'sharedTrades/trade-1'), {
      ...sharedTrade(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
  await assertFails(
    setDoc(doc(owner, 'vipPayloads/trade-1'), {
      ...vipPayload('trade-1'),
      updatedAt: serverTimestamp(),
    })
  );

  const firestore = namedFirestore('owner');
  await Promise.all([
    setDoc(doc(firestore, 'sharedTrades/trade-1'), sharedTrade()),
    setDoc(doc(firestore, 'vipPayloads/trade-1'), vipPayload('trade-1')),
  ]);

  const reusedTradeDeleteBatch = writeBatch(owner);
  reusedTradeDeleteBatch.delete(doc(owner, 'sharedTrades/trade-1'));
  reusedTradeDeleteBatch.delete(doc(owner, 'vipPayloads/trade-1'));
  await assertFails(reusedTradeDeleteBatch.commit());

  let stateAfterReusedTradeDelete = {
    tradeExists: false,
    payloadExists: false,
  };
  {
    const firestore = namedFirestore('owner');
    const [trade, payload] = await Promise.all([
      getDoc(doc(firestore, 'sharedTrades/trade-1')),
      getDoc(doc(firestore, 'vipPayloads/trade-1')),
    ]);
    stateAfterReusedTradeDelete = {
      tradeExists: trade.exists(),
      payloadExists: payload.exists(),
    };
  }
  assert.equal(stateAfterReusedTradeDelete.tradeExists, true);
  assert.equal(stateAfterReusedTradeDelete.payloadExists, true);

  await assertFails(getDoc(doc(anonymous, `${timeline}/event-1`)));
  await assertFails(getDocs(collection(anonymous, timeline)));
  await assertFails(getDoc(doc(activeVip, `${timeline}/event-1`)));
  await assertFails(getDocs(collection(activeVip, timeline)));
  await assertFails(getDoc(doc(activeVip, 'vipPayloads/trade-1')));

  await assertFails(
    setDoc(doc(owner, `${timeline}/new-event`), {
      ...timelineEvent('new-event'),
      createdAt: serverTimestamp(),
    })
  );
  await assertFails(
    setDoc(doc(owner, 'vipPayloads/trade-1'), {
      ...vipPayload('trade-1'),
      updatedAt: serverTimestamp(),
    })
  );
  await assertFails(deleteDoc(doc(owner, 'deletedTradeIds/trade-1')));
  await assertFails(
    setDoc(doc(owner, 'deletedTradeIds/trade-1'), {
      tradeId: 'trade-1',
      deletedAt: serverTimestamp(),
    })
  );
});

test('non-owners cannot edit trades or change a VIP member status', async () => {
  await seedDocuments({
    'sharedTrades/trade-1': sharedTrade(),
    'vipMembers/member-1': vipMember('member-1', 'PENDING'),
  });

  const regularUser = verifiedUserFirestore('regular-user', {
    email: 'regular@example.com',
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

  test('anonymous and ordinary clients cannot read, create, update or delete deliveries', async () => {
    const owner = ownerFirestore();
    const regular = verifiedUserFirestore('regular-user', {
      email: 'regular@example.com',
    });
    const anonymous = anonymousFirestore();
    const eventId = 'client-denied-delivery';
    const delivery = {
      eventId,
      tradeId: 'trade-1',
      status: 'PENDING',
      attempts: 0,
      retryable: false,
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000),
      updatedAt: serverTimestamp(),
      payload: {
        alertType: 'TRADE',
        tradeId: 'trade-1',
        schedulerEventId: eventId,
      },
    };

    await assertFails(setDoc(doc(anonymous, 'tradeAlertDeliveries', eventId), delivery));
    await assertFails(setDoc(doc(regular, 'tradeAlertDeliveries', eventId), delivery));
    await assertSucceeds(setDoc(doc(owner, 'tradeAlertDeliveries', eventId), delivery));
    for (const client of [anonymous, regular]) {
      await assertFails(getDoc(doc(client, 'tradeAlertDeliveries', eventId)));
      await assertFails(
        updateDoc(doc(client, 'tradeAlertDeliveries', eventId), {
          status: 'SENDING',
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(deleteDoc(doc(client, 'tradeAlertDeliveries', eventId)));
    }
  });

  test('trade alert deliveries are owner-create-only and deny reads, updates and deletes', async () => {
    const owner = ownerFirestore();
    const regular = verifiedUserFirestore('regular-user', {
      email: 'regular@example.com',
    });
    const anonymous = anonymousFirestore();
    const eventId = 'owner_trade-1_0_CLOSED_WIN_FULL_TP_HIT_1';
    const delivery = {
      eventId,
      tradeId: 'trade-1',
      status: 'PENDING',
      attempts: 0,
      retryable: false,
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000),
      updatedAt: serverTimestamp(),
      payload: {
        alertType: 'TRADE',
        tradeId: 'trade-1',
        schedulerEventId: eventId,
      },
    };

    await assertFails(setDoc(doc(anonymous, 'tradeAlertDeliveries', eventId), delivery));
    await assertFails(setDoc(doc(regular, 'tradeAlertDeliveries', eventId), delivery));
    await assertSucceeds(setDoc(doc(owner, 'tradeAlertDeliveries', eventId), delivery));
    await assertFails(getDoc(doc(owner, 'tradeAlertDeliveries', eventId)));
    await assertFails(
      updateDoc(doc(owner, 'tradeAlertDeliveries', eventId), {
        status: 'SENDING',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(deleteDoc(doc(owner, 'tradeAlertDeliveries', eventId)));
  });

  const owner = ownerFirestore();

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
