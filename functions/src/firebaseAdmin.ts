import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import type { Firestore } from 'firebase-admin/firestore';

export const WELCOME_DATABASE_ID =
  'ai-studio-fbmforex-3537127e-86b0-450f-bc16-4caca9550980';

export function getWelcomeFirestore(
  projectId: string,
  databaseId: string,
  appName = 'fbm-welcome-email'
): Firestore {
  if (!projectId.trim()) {
    throw new Error('A Firebase project ID is required.');
  }
  if (databaseId === '(default)') {
    throw new Error('The welcome email must use the configured named Firestore database.');
  }
  if (databaseId !== WELCOME_DATABASE_ID) {
    throw new Error('The welcome email must use the configured named Firestore database.');
  }

  const existingApp = getApps().find((app) => app.name === appName);
  const app = existingApp
    ? existingApp
    : initializeApp({ projectId }, appName);
  if (app.options.projectId !== projectId) {
    throw new Error('The existing Firebase Admin app targets a different project.');
  }
  return getFirestore(app, databaseId);
}
