import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { FIREBASE_DATABASE_ID } from './firebaseAdmin.js';

test('Firebase Admin uses the Firestore database from the app config', () => {
  const config = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8')
  ) as { firestoreDatabaseId?: string };

  assert.equal(FIREBASE_DATABASE_ID, config.firestoreDatabaseId);
});
