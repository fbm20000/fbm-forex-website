import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import type { Firestore } from 'firebase-admin/firestore';
import {
  claimPendingDelivery,
  resolveTradeTriggerDeliveryOutcome,
  sendPendingDeliveries,
  settleOwnerDelivery,
} from './tradeTriggerScheduler.js';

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

function pendingDelivery(
  eventId: string,
  tradeId: string,
  isVip = false,
  status = 'ACTIVE'
) {
  return {
    eventId,
    tradeId,
    symbol: 'EUR/USD',
    trigger: 'TP2_HIT',
    eventKind: 'OUTCOME_UPDATE',
    status: 'PENDING',
    attempts: 0,
    retryable: false,
    payload: {
      alertType: 'TRADE',
      tradeId,
      eventKind: 'OUTCOME_UPDATE',
      symbol: 'EUR/USD',
      side: 'BUY',
      orderType: 'MARKET',
      timeframe: '1H',
      status,
      entryPrice: '1.10000',
      stopLoss: '1.09000',
      tp1: '1.11000',
      tp2: '1.12000',
      isVip,
      targetChannel: isVip ? 'VIP_ONLY' : 'FREE_ONLY',
      schedulerEventId: eventId,
      ...(status === 'CLOSED_WIN'
        ? { outcomeHint: 'FULL_TP_HIT' }
        : {}),
    },
    quotePrice: 0,
    quoteUpdatedAt: 0,
    createdAt: Date.now(),
    updatedAt: Timestamp.now(),
    expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000),
  };
}

before(async () => {
  assert.equal(process.env.GCLOUD_PROJECT, projectId);
  namedDatabaseUrl();
  app = initializeApp({ projectId }, `trade-delivery-emulator-${process.pid}`);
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

test('real concurrent owner/scheduler claims have one winner', async () => {
  const eventId = 'owner_trade-1_0_CLOSED_WIN_FULL_TP_HIT_1';
  const ref = firestore.collection('tradeAlertDeliveries').doc(eventId);
  await ref.set(pendingDelivery(eventId, 'trade-1'));
  const [ownerClaim, schedulerClaim] = await Promise.all([
    claimPendingDelivery(firestore, ref, Date.now()),
    claimPendingDelivery(firestore, ref, Date.now()),
  ]);
  assert.equal(
    Number(Boolean(ownerClaim)) + Number(Boolean(schedulerClaim)),
    1
  );
  assert.equal((await ref.get()).get('status'), 'SENDING');
  assert.equal((await ref.get()).get('attempts'), 1);
});

test('real active lease prevents a second claim', async () => {
  const eventId = 'active-lease';
  const ref = firestore.collection('tradeAlertDeliveries').doc(eventId);
  await ref.set(pendingDelivery(eventId, 'trade-1'));
  assert.ok(await claimPendingDelivery(firestore, ref, Date.now()));
  assert.equal(
    await claimPendingDelivery(firestore, ref, Date.now()),
    null
  );
});

test('real expired lease becomes UNKNOWN and is never claimed', async () => {
  const eventId = 'expired-lease';
  const ref = firestore.collection('tradeAlertDeliveries').doc(eventId);
  await ref.set({
    ...pendingDelivery(eventId, 'trade-1'),
    status: 'SENDING',
    attempts: 1,
    leaseUntil: Date.now() - 1,
  });
  assert.equal(
    await claimPendingDelivery(firestore, ref, Date.now()),
    null
  );
  assert.equal((await ref.get()).get('status'), 'UNKNOWN');
  assert.equal((await ref.get()).get('retryable'), false);
  assert.equal(
    await claimPendingDelivery(firestore, ref, Date.now()),
    null
  );
});

test('real UNKNOWN delivery is never claimed', async () => {
  const eventId = 'unknown-delivery';
  const ref = firestore.collection('tradeAlertDeliveries').doc(eventId);
  await ref.set({
    ...pendingDelivery(eventId, 'trade-1'),
    status: 'UNKNOWN',
    retryable: false,
  });
  assert.equal(
    await claimPendingDelivery(firestore, ref, Date.now()),
    null
  );
});

test('real retryable HTTP failure returns PENDING and permanent failure becomes FAILED', async () => {
  const retryEvent = 'retryable-http';
  const retryRef = firestore.collection('tradeAlertDeliveries').doc(retryEvent);
  await retryRef.set({
    ...pendingDelivery(retryEvent, 'trade-1'),
    status: 'SENDING',
    attempts: 1,
  });
  await settleOwnerDelivery(
    firestore,
    retryEvent,
    1,
    Date.now(),
    Date.now(),
    {
      telegramStatus: 'failed',
      vipTelegramStatus: 'not_configured',
      telegramError: 'Telegram API returned HTTP 503.',
    }
  );
  assert.equal((await retryRef.get()).get('status'), 'PENDING');
  assert.equal((await retryRef.get()).get('retryable'), true);
  assert.ok((await retryRef.get()).get('retryAt'));

  const permanentEvent = 'permanent-http';
  const permanentRef = firestore
    .collection('tradeAlertDeliveries')
    .doc(permanentEvent);
  await permanentRef.set({
    ...pendingDelivery(permanentEvent, 'trade-1'),
    status: 'SENDING',
    attempts: 1,
  });
  await settleOwnerDelivery(
    firestore,
    permanentEvent,
    1,
    Date.now(),
    Date.now(),
    {
      telegramStatus: 'failed',
      vipTelegramStatus: 'not_configured',
      telegramError: 'Telegram API returned HTTP 400.',
    }
  );
  assert.equal((await permanentRef.get()).get('status'), 'FAILED');
  assert.equal((await permanentRef.get()).get('retryable'), false);
});

test('real CLOSED_WIN PENDING delivery recovers without active trade', async () => {
  const eventId = 'closed-win-recovery';
  const ref = firestore.collection('tradeAlertDeliveries').doc(eventId);
  await ref.set(pendingDelivery(eventId, 'trade-1', false, 'CLOSED_WIN'));
  let dispatchCount = 0;
  const sent = await sendPendingDeliveries(
    firestore,
    Date.now(),
    async () => {
      dispatchCount += 1;
      return {
        ok: true,
        status: 200,
        body: {
          telegramStatus: 'sent',
          vipTelegramStatus: 'skipped',
        },
      };
    }
  );
  assert.equal(sent, 1);
  assert.equal(dispatchCount, 1);
  assert.equal((await ref.get()).get('status'), 'SENT');
});

test('real tombstoned trade delivery is blocked', async () => {
  const eventId = 'tombstoned-delivery';
  const tradeId = 'deleted-trade';
  const ref = firestore.collection('tradeAlertDeliveries').doc(eventId);
  await ref.set(pendingDelivery(eventId, tradeId));
  await firestore.collection('deletedTradeIds').doc(tradeId).set({
    tradeId,
    deletedAt: Timestamp.now(),
  });
  let dispatchCount = 0;
  await sendPendingDeliveries(firestore, Date.now(), async () => {
    dispatchCount += 1;
    return { ok: true, status: 200, body: {} };
  });
  assert.equal(dispatchCount, 0);
  assert.equal((await ref.get()).get('status'), 'BLOCKED');
});

test('real public/VIP routing remains unchanged', async () => {
  const publicEvent = 'public-routing';
  const vipEvent = 'vip-routing';
  await firestore
    .collection('tradeAlertDeliveries')
    .doc(publicEvent)
    .set(pendingDelivery(publicEvent, 'public-trade', false));
  await firestore
    .collection('tradeAlertDeliveries')
    .doc(vipEvent)
    .set(pendingDelivery(vipEvent, 'vip-trade', true));
  const bodies: Array<{ isVip?: unknown; targetChannel?: unknown }> = [];
  await sendPendingDeliveries(firestore, Date.now(), async (request) => {
    bodies.push(request.body);
    return {
      ok: true,
      status: 200,
      body: {
        telegramStatus: request.body.isVip ? 'skipped' : 'sent',
        vipTelegramStatus: request.body.isVip ? 'sent' : 'skipped',
      },
    };
  });

  assert.equal(bodies.length, 2);
  assert.deepEqual(
    bodies
      .map((body) => ({
        isVip: body.isVip,
        targetChannel: body.targetChannel,
      }))
      .sort((a, b) =>
        String(a.targetChannel).localeCompare(String(b.targetChannel))
      ),
    [
      { isVip: false, targetChannel: 'FREE_ONLY' },
      { isVip: true, targetChannel: 'VIP_ONLY' },
    ]
  );
});
