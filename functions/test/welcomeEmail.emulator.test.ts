import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import type { UserRecord } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import {
  getWelcomeFirestore,
  WELCOME_DATABASE_ID,
} from '../src/firebaseAdmin';
import {
  processGoogleUserCreated,
  WELCOME_OUTBOX_COLLECTION,
} from '../src/welcomeEmail';

const projectId = 'demo-fbm-rules';
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
const emulatorPort = '8080';
let app: ReturnType<typeof initializeApp>;
let firestore: Firestore;

function namedDatabaseUrl(): URL {
  assert.ok(emulatorHost, 'FIRESTORE_EMULATOR_HOST must be set by the emulator');
  const [host, port] = emulatorHost.split(':');
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(host));
  assert.equal(port, emulatorPort);
  const url = new URL(
    `/emulator/v1/projects/${projectId}/databases/${WELCOME_DATABASE_ID}/documents`,
    `http://${emulatorHost}`
  );
  assert.equal(
    url.pathname,
    `/emulator/v1/projects/${projectId}/databases/${WELCOME_DATABASE_ID}/documents`
  );
  return url;
}

async function clearNamedDatabase(): Promise<void> {
  const response = await fetch(namedDatabaseUrl(), { method: 'DELETE' });
  if (!response.ok) {
    throw new Error(
      `Could not clear emulator database ${projectId}/${WELCOME_DATABASE_ID}: ${await response.text()}`
    );
  }
}

function testUser(): UserRecord {
  return {
    uid: 'welcome-emulator-user',
    email: 'emulator.user@example.com',
    emailVerified: true,
    displayName: 'Emulator User',
    providerData: [{ providerId: 'google.com' }],
  } as UserRecord;
}

before(async () => {
  assert.equal(process.env.GCLOUD_PROJECT, projectId);
  assert.equal(WELCOME_DATABASE_ID, 'ai-studio-fbmforex-3537127e-86b0-450f-bc16-4caca9550980');
  namedDatabaseUrl();
  app = initializeApp({ projectId }, `welcome-email-emulator-${process.pid}`);
  firestore = getWelcomeFirestore(projectId, WELCOME_DATABASE_ID, app.name);
  assert.equal(firestore, getFirestore(app, WELCOME_DATABASE_ID));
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

test('writes and cleans welcome outbox only in the configured named emulator database', async () => {
  let resendCalls = 0;
  const result = await processGoogleUserCreated(testUser(), {
    firestore,
    enabled: true,
    apiKey: 'emulator-test-only',
    fromEmail: 'alerts@fbmforex.com',
    appUrl: 'https://fbmforex.example',
    fetchImpl: async (_input, init) => {
      resendCalls += 1;
      assert.equal(
        new Headers(init?.headers).get('Authorization'),
        'Bearer emulator-test-only'
      );
      return new Response(JSON.stringify({ id: 're_emulator_test' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  assert.equal(result, 'sent');
  assert.equal(resendCalls, 1);
  const outbox = await firestore
    .collection(WELCOME_OUTBOX_COLLECTION)
    .doc('welcome-emulator-user')
    .get();
  assert.equal(outbox.get('status'), 'SENT');
  assert.equal(outbox.get('resendEmailId'), 're_emulator_test');
  assert.equal(outbox.get('message'), undefined);
  assert.equal(firestore.databaseId, WELCOME_DATABASE_ID);
});
