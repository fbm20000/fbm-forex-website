import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { deleteApp } from 'firebase-admin/app';
import {
  FIREBASE_DATABASE_ID,
  FIREBASE_PROJECT_ID,
  getFirebaseAdminApp,
} from './firebaseAdmin.js';

test('Firebase Admin uses the Firestore database from the app config', () => {
  const config = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8')
  ) as { firestoreDatabaseId?: string; projectId?: string };

  assert.equal(FIREBASE_DATABASE_ID, config.firestoreDatabaseId);
  assert.equal(FIREBASE_PROJECT_ID, config.projectId);
});

test('Firebase Admin initializes with Application Default Credentials when FIREBASE_SERVICE_ACCOUNT_JSON is unset', async () => {
  const prev = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  try {
    const app = getFirebaseAdminApp();
    assert.equal(app.options.projectId, FIREBASE_PROJECT_ID);
    assert.ok(app.options.credential);
    await deleteApp(app);
  } finally {
    if (prev !== undefined) {
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prev;
    }
  }
});
