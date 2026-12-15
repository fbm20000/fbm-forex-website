import { FIREBASE_PROJECT_ID } from './auth.js';
import { getFirebaseAdminAccessToken } from './firebaseAdmin.js';

export async function countFirebaseAuthenticationUsers(
  projectId: string,
  accessToken: string,
  fetcher: typeof fetch = fetch,
  options?: { quotaProjectId?: string }
): Promise<number> {
  if (!projectId.trim() || !accessToken.trim()) {
    throw new Error('Firebase Authentication count request is misconfigured.');
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };
  if (options?.quotaProjectId?.trim()) {
    headers['x-goog-user-project'] = options.quotaProjectId.trim();
  }

  const response = await fetcher(
    `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/accounts:query`,
    {
      method: 'POST',
      headers,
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
    return 0;
  }
  try {
    const accessToken = await getFirebaseAdminAccessToken();
    const useAdcQuotaProject = !process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
    try {
      return await countFirebaseAuthenticationUsers(
        FIREBASE_PROJECT_ID,
        accessToken,
        fetch,
        useAdcQuotaProject ? { quotaProjectId: FIREBASE_PROJECT_ID } : undefined
      );
    } catch (firstErr) {
      if (useAdcQuotaProject) {
        return await countFirebaseAuthenticationUsers(FIREBASE_PROJECT_ID, accessToken);
      }
      throw firstErr;
    }
  } catch (err) {
    console.warn(
      'Unable to load registered user count (Firebase Admin service account not configured):',
      err instanceof Error ? err.message : err
    );
    return 0;
  }
}
