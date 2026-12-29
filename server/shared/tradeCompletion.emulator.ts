import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import {
  FieldValue,
  getFirestore,
  Timestamp,
} from 'firebase-admin/firestore';
import type { Firestore } from 'firebase-admin/firestore';
import {
  buildTradeTriggerPlan,
  queueTrigger,
  triggerEventId,
  type TriggerTrade,
} from './tradeTriggerScheduler.js';
import {
  runOwnerCompletionTransaction,
  type CompletionTransaction,
} from '../../src/utils/ownerCompletionTransaction.js';

const projectId = 'demo-fbm-rules';
const databaseId = 'ai-studio-fbmforex-3537127e-86b0-450f-bc16-4caca9550980';
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
const emulatorPort = '8080';
let app: ReturnType<typeof initializeApp>;
let firestore: Firestore;

function namedDatabaseUrl(): URL {
  assert.ok(emulatorHost, 'FIRESTORE_EMULATOR_HOST must be set by the emulator');
  const [host, port] = emulatorHost.split(':');
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(host));
  assert.equal(port, emulatorPort);
  return new URL(
    `/emulator/v1/projects/${projectId}/databases/${databaseId}/documents`,
    `http://${emulatorHost}`
  );
}

async function clearNamedDatabase(): Promise<void> {
  const response = await fetch(namedDatabaseUrl(), { method: 'DELETE' });
  if (!response.ok) {
    throw new Error(
      `Could not clear emulator database ${projectId}/${databaseId}: ${await response.text()}`
    );
  }
}

function createTrade(
  tradeId: string,
  status: 'ACTIVE' | 'TP1_HIT',
  updatedAt: Timestamp,
  tp2?: string
) {
  return {
    id: tradeId,
    authorId: 'owner-1',
    authorName: 'Owner',
    symbol: 'EUR/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    status,
    entryPrice: '1.10000',
    stopLoss: '1.09000',
    tp1: '1.11000',
    ...(tp2 ? { tp2 } : {}),
    riskPct: '1%',
    setupType: 'Swing Setup',
    notes: '',
    isVip: false,
    likesCount: 0,
    copiedCount: 0,
    ...(status === 'TP1_HIT' ? { partialPips: 100 } : {}),
    createdAt: updatedAt,
    updatedAt,
  };
}

function triggerTrade(
  tradeId: string,
  status: 'ACTIVE' | 'TP1_HIT',
  updatedAtMs: number,
  tp2?: string
): TriggerTrade {
  return {
    id: tradeId,
    authorId: 'owner-1',
    symbol: 'EUR/USD',
    side: 'BUY',
    orderType: 'MARKET',
    timeframe: '1H',
    status,
    entryPrice: '1.10000',
    stopLoss: '1.09000',
    tp1: '1.11000',
    ...(tp2 ? { tp2 } : {}),
    riskPct: '1%',
    notes: '',
    isVip: false,
    telegramTarget: 'AUTO',
    autoTriggerAlerts: true,
    autoProfitAlertEnabled: false,
    autoProfitMoveSlBe: false,
    autoTp1MoveSlBe: true,
    autoNearTp1Enabled: false,
    autoNearTp2Enabled: false,
    timelineCount: 0,
    autoTriggerCycle: 0,
    updatedAtMs,
    ...(status === 'TP1_HIT' ? { partialPips: 100 } : {}),
  };
}

async function runOwnerCompletionEmulator(
  firestore: Firestore,
  tradeId: string,
  expectedStatus: 'ACTIVE' | 'TP1_HIT',
  expectedUpdatedAt: number,
  targetStatus: 'CLOSED_WIN' | 'CLOSED_LOSS',
  eventId: string,
  note: string
): Promise<boolean> {
  const tradeRef = firestore.collection('sharedTrades').doc(tradeId);
  const tombstoneRef = firestore.collection('deletedTradeIds').doc(tradeId);
  const deliveryRef = firestore.collection('tradeAlertDeliveries').doc(eventId);
  const timelineRef = tradeRef.collection('timeline').doc(`owner_${eventId}`);
  return runOwnerCompletionTransaction(
    (callback) =>
      firestore.runTransaction((transaction) =>
        callback(transaction as unknown as CompletionTransaction)
      ),
    {
      tradeRef,
      tombstoneRef,
      vipRef: firestore.collection('vipPayloads').doc(tradeId),
      deliveryRef,
      timelineRef,
    },
    {
      tradeId,
      expectedStatus,
      expectedUpdatedAt,
      isVip: false,
      tradeUpdate: {
      status: targetStatus,
      resultPips: targetStatus === 'CLOSED_LOSS' ? -100 : 101,
      partialPips: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
      },
      deliveryRecord: {
      eventId,
      tradeId,
      status: 'PENDING',
      attempts: 0,
      retryable: false,
      payload: {
        alertType: 'TRADE',
        tradeId,
        eventKind: 'OUTCOME_UPDATE',
        status: targetStatus,
        schedulerEventId: eventId,
      },
      createdAt: Date.now(),
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000),
      },
      timelineEvent: {
      id: `owner_${eventId}`,
      tradeId,
      authorId: 'owner-1',
      kind: targetStatus,
      status: targetStatus,
      note,
      createdAt: Timestamp.now(),
      },
      vipTimelineEvent: {
        id: `owner_${eventId}`,
        tradeId,
        authorId: 'owner-1',
        kind: targetStatus,
        status: targetStatus,
        note,
        createdAt: Timestamp.now(),
      },
      vipPayloadUpdate: {},
      serverTimestampValue: FieldValue.serverTimestamp(),
      toMillis: (value) =>
        value instanceof Timestamp ? value.toMillis() : Number(value),
    }
  );
}

before(async () => {
  assert.equal(process.env.GCLOUD_PROJECT, projectId);
  namedDatabaseUrl();
  app = initializeApp({ projectId }, `trade-completion-emulator-${process.pid}`);
  firestore = getFirestore(app, databaseId);
  assert.equal(firestore.databaseId, databaseId);
  await clearNamedDatabase();
});

after(async () => {
  try {
    await clearNamedDatabase();
  } finally {
    if (app) {
      await deleteApp(app);
    }
  }
});

test('real owner/scheduler single-target completion has one winner', async () => {
  const tradeId = 'completion-single';
  const now = Timestamp.now();
  const tradeRef = firestore.collection('sharedTrades').doc(tradeId);
  await tradeRef.set(createTrade(tradeId, 'ACTIVE', now));
  const schedulerTrade = triggerTrade(tradeId, 'ACTIVE', now.toMillis());
  const plan = buildTradeTriggerPlan(schedulerTrade, 1.1101);
  assert.ok(plan);
  const eventId = `owner_${tradeId}_0_CLOSED_WIN_FULL_TP_HIT_${now.toMillis()}`;
  const [ownerWon, schedulerWon] = await Promise.all([
    runOwnerCompletionEmulator(
      firestore,
      tradeId,
      'ACTIVE',
      now.toMillis(),
      'CLOSED_WIN',
      eventId,
      'Full target hit near 1.11000.'
    ),
    queueTrigger(
      firestore,
      schedulerTrade,
      plan,
      1.1101,
      Date.now(),
      Date.now()
    ),
  ]);
  assert.equal(Number(ownerWon) + Number(schedulerWon), 1);
  assert.equal((await tradeRef.get()).get('status'), 'CLOSED_WIN');
  assert.equal((await tradeRef.collection('timeline').get()).size, 1);
  const deliveries = await firestore
    .collection('tradeAlertDeliveries')
    .where('tradeId', '==', tradeId)
    .get();
  assert.equal(deliveries.size, 1);
});

test('real owner/scheduler two-target TP2 completion has one winner', async () => {
  const tradeId = 'completion-two-target';
  const now = Timestamp.now();
  const tradeRef = firestore.collection('sharedTrades').doc(tradeId);
  await tradeRef.set(createTrade(tradeId, 'TP1_HIT', now, '1.12000'));
  const schedulerTrade = triggerTrade(
    tradeId,
    'TP1_HIT',
    now.toMillis(),
    '1.12000'
  );
  const plan = buildTradeTriggerPlan(schedulerTrade, 1.1201);
  assert.ok(plan);
  const eventId = `owner_${tradeId}_0_CLOSED_WIN_TP2_HIT_${now.toMillis()}`;
  const [ownerWon, schedulerWon] = await Promise.all([
    runOwnerCompletionEmulator(
      firestore,
      tradeId,
      'TP1_HIT',
      now.toMillis(),
      'CLOSED_WIN',
      eventId,
      'TP2 hit near 1.12000.'
    ),
    queueTrigger(
      firestore,
      schedulerTrade,
      plan,
      1.1201,
      Date.now(),
      Date.now()
    ),
  ]);
  assert.equal(Number(ownerWon) + Number(schedulerWon), 1);
  assert.equal((await tradeRef.get()).get('status'), 'CLOSED_WIN');
  assert.equal((await tradeRef.collection('timeline').get()).size, 1);
});

test('real TP completion cannot overwrite newer manual close', async () => {
  const tradeId = 'completion-manual-close';
  const now = Timestamp.now();
  const tradeRef = firestore.collection('sharedTrades').doc(tradeId);
  await tradeRef.set(createTrade(tradeId, 'ACTIVE', now));
  await firestore.runTransaction(async (transaction) => {
    transaction.update(tradeRef, {
      status: 'CLOSED_WIN',
      resultPips: 42,
      updatedAt: FieldValue.serverTimestamp(),
    });
    transaction.set(tradeRef.collection('timeline').doc('manual-close'), {
      id: 'manual-close',
      tradeId,
      authorId: 'owner-1',
      kind: 'CLOSED_WIN',
      status: 'CLOSED_WIN',
      note: 'Trade closed manually.',
      createdAt: Timestamp.now(),
    });
  });
  const manualSnapshot = await tradeRef.get();
  const manualUpdatedAt = manualSnapshot.get('updatedAt').toMillis();
  const ownerWon = await runOwnerCompletionEmulator(
    firestore,
    tradeId,
    'ACTIVE',
    now.toMillis(),
    'CLOSED_WIN',
    'owner_manual_race',
    'Full target hit near 1.11000.'
  );
  assert.equal(ownerWon, false);
  const finalSnapshot = await tradeRef.get();
  assert.equal(finalSnapshot.get('status'), 'CLOSED_WIN');
  assert.equal(finalSnapshot.get('resultPips'), 42);
  assert.equal(finalSnapshot.get('updatedAt').toMillis(), manualUpdatedAt);
  const timeline = await tradeRef.collection('timeline').get();
  assert.ok(timeline.docs.some((doc) => doc.get('note') === 'Trade closed manually.'));
  assert.ok(
    timeline.docs.every(
      (doc) => doc.get('note') !== 'Full target hit near 1.11000.'
    )
  );
  const deliveries = await firestore
    .collection('tradeAlertDeliveries')
    .where('tradeId', '==', tradeId)
    .get();
  assert.equal(deliveries.size, 0);
});

test('real TP completion cannot overwrite newer SL', async () => {
  const tradeId = 'completion-sl';
  const now = Timestamp.now();
  const tradeRef = firestore.collection('sharedTrades').doc(tradeId);
  await tradeRef.set(createTrade(tradeId, 'ACTIVE', now));
  await firestore.runTransaction(async (transaction) => {
    transaction.update(tradeRef, {
      status: 'CLOSED_LOSS',
      resultPips: -100,
      updatedAt: FieldValue.serverTimestamp(),
    });
    transaction.set(tradeRef.collection('timeline').doc('sl-close'), {
      id: 'sl-close',
      tradeId,
      authorId: 'owner-1',
      kind: 'CLOSED_LOSS',
      status: 'CLOSED_LOSS',
      note: 'Stop loss hit.',
      createdAt: Timestamp.now(),
    });
  });
  const slSnapshot = await tradeRef.get();
  const slUpdatedAt = slSnapshot.get('updatedAt').toMillis();
  const ownerWon = await runOwnerCompletionEmulator(
    firestore,
    tradeId,
    'ACTIVE',
    now.toMillis(),
    'CLOSED_WIN',
    'owner_sl_race',
    'Full target hit near 1.11000.'
  );
  assert.equal(ownerWon, false);
  const finalSnapshot = await tradeRef.get();
  assert.equal(finalSnapshot.get('status'), 'CLOSED_LOSS');
  assert.equal(finalSnapshot.get('resultPips'), -100);
  assert.equal(finalSnapshot.get('updatedAt').toMillis(), slUpdatedAt);
  const timeline = await tradeRef.collection('timeline').get();
  assert.ok(timeline.docs.some((doc) => doc.get('note') === 'Stop loss hit.'));
  assert.ok(
    timeline.docs.every(
      (doc) => doc.get('note') !== 'Full target hit near 1.11000.'
    )
  );
  const deliveries = await firestore
    .collection('tradeAlertDeliveries')
    .where('tradeId', '==', tradeId)
    .get();
  assert.equal(deliveries.size, 0);
});

test('real updatedAt-only stale owner completion is rejected', async () => {
  const tradeId = 'completion-updated-at-only';
  const now = Timestamp.now();
  const tradeRef = firestore.collection('sharedTrades').doc(tradeId);
  await tradeRef.set(createTrade(tradeId, 'ACTIVE', now));
  await tradeRef.update({
    updatedAt: FieldValue.serverTimestamp(),
  });
  const changedSnapshot = await tradeRef.get();
  assert.equal(changedSnapshot.get('status'), 'ACTIVE');
  const changedUpdatedAt = changedSnapshot.get('updatedAt').toMillis();
  assert.notEqual(changedUpdatedAt, now.toMillis());

  const ownerWon = await runOwnerCompletionEmulator(
    firestore,
    tradeId,
    'ACTIVE',
    now.toMillis(),
    'CLOSED_WIN',
    'owner_updated_at_only',
    'Full target hit near 1.11000.'
  );
  assert.equal(ownerWon, false);
  const finalSnapshot = await tradeRef.get();
  assert.equal(finalSnapshot.get('status'), 'ACTIVE');
  assert.equal(finalSnapshot.get('updatedAt').toMillis(), changedUpdatedAt);
  assert.equal((await tradeRef.collection('timeline').get()).size, 0);
  const deliveries = await firestore
    .collection('tradeAlertDeliveries')
    .where('tradeId', '==', tradeId)
    .get();
  assert.equal(deliveries.size, 0);
});

test('real stale status/updatedAt and tombstone block completion', async () => {
  const staleTradeId = 'completion-stale';
  const now = Timestamp.now();
  const staleRef = firestore.collection('sharedTrades').doc(staleTradeId);
  await staleRef.set(createTrade(staleTradeId, 'ACTIVE', now));
  await staleRef.update({
    status: 'CLOSED_WIN',
    updatedAt: FieldValue.serverTimestamp(),
  });
  assert.equal(
    await runOwnerCompletionEmulator(
      firestore,
      staleTradeId,
      'ACTIVE',
      now.toMillis(),
      'CLOSED_WIN',
      'owner_stale',
      'Full target hit near 1.11000.'
    ),
    false
  );
  const tombstoneTradeId = 'completion-tombstone';
  const tombstoneRef = firestore.collection('sharedTrades').doc(tombstoneTradeId);
  await tombstoneRef.set(createTrade(tombstoneTradeId, 'ACTIVE', now));
  await firestore.collection('deletedTradeIds').doc(tombstoneTradeId).set({
    tradeId: tombstoneTradeId,
    deletedAt: Timestamp.now(),
  });
  assert.equal(
    await runOwnerCompletionEmulator(
      firestore,
      tombstoneTradeId,
      'ACTIVE',
      now.toMillis(),
      'CLOSED_WIN',
      'owner_tombstone',
      'Full target hit near 1.11000.'
    ),
    false
  );
});
