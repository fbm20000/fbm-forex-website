import { FIREBASE_PROJECT_ID } from './auth.js';
import { getFirebaseAdminAccessToken } from './firebaseAdmin.js';

export async function countFirebaseAuthenticationUsers(
  projectId: string,
  accessToken: string,
  fetcher: typeof fetch = fetch
): Promise<number> {
  if (!projectId.trim() || !accessToken.trim()) {
    throw new Error('Firebase Authentication count request is misconfigured.');
  }

  const response = await fetcher(
    `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/accounts:query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ returnUserInfo: false }),
      signal: AbortSignal.timeout(8000),
    }
  );
  if (!response.ok) {
    throw new Error(
      `Firebase Authentication count request failed (HTTP ${response.status}).`
    );
  }

  const payload = (await response.json()) as { recordsCount?: unknown };
  const count =
    typeof payload.recordsCount === 'string' &&
    /^\d+$/.test(payload.recordsCount)
      ? Number(payload.recordsCount)
      : payload.recordsCount;
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
    throw new Error('Firebase Authentication returned an invalid account count.');
  }
  return count;
}

export async function getRegisteredUserCount(): Promise<number> {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Firebase project ID is unavailable.');
  }
  const accessToken = await getFirebaseAdminAccessToken();
  return countFirebaseAuthenticationUsers(FIREBASE_PROJECT_ID, accessToken);
}
