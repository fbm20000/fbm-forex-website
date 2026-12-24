import { defineSecret } from 'firebase-functions/params';
import * as functions from 'firebase-functions/v1';
import { getWelcomeFirestore } from './firebaseAdmin';
import { processGoogleUserCreated } from './welcomeEmail';

const databaseId = process.env.FIREBASE_DATABASE_ID?.trim();
const projectId = process.env.GCLOUD_PROJECT?.trim();

if (!databaseId || databaseId === '(default)') {
  throw new Error('FIREBASE_DATABASE_ID must name the configured Firestore database.');
}
if (!projectId) {
  throw new Error('GCLOUD_PROJECT must be provided by the Firebase Functions runtime.');
}

const firestore = getWelcomeFirestore(projectId, databaseId);
const resendApiKey = defineSecret('RESEND_API_KEY');

export const welcomeGoogleAccount = functions
  .runWith({
    failurePolicy: true,
    timeoutSeconds: 30,
    secrets: [resendApiKey],
  })
  .auth.user()
  .onCreate(async (user) => {
    const enabled = process.env.WELCOME_EMAIL_ENABLED === 'true';
    const result = await processGoogleUserCreated(user, {
      firestore,
      enabled,
      apiKey: enabled ? resendApiKey.value() : '',
      fromEmail: process.env.ALERT_FROM_EMAIL ?? '',
      appUrl: process.env.APP_URL ?? '',
    });
    if (result === 'busy') {
      throw new Error('Welcome email delivery is still held by an active lease.');
    }
    if (result === 'failed' || result === 'ambiguous') {
      functions.logger.error('Welcome email reached a terminal delivery state.', {
        uid: user.uid,
        status: result,
      });
    }
    return result;
  });
