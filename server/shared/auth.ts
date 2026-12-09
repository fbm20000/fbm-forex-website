import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadFirebaseProjectId(): string {
  const envId = process.env.FIREBASE_PROJECT_ID?.trim() || '';
  if (envId) return envId;

  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(__dirname, '..', '..', 'firebase-applet-config.json'),
    '/var/task/firebase-applet-config.json',
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as {
          projectId?: unknown;
        };
        if (typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
          return parsed.projectId.trim();
        }
      }
    } catch {
      // Try next candidate
    }
  }
  return '';
}

export const OWNER_EMAIL = (
  process.env.OWNER_EMAIL?.trim() || 'ma12mobright@gmail.com'
).toLowerCase();

export const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(GOOGLE_CERTS_URL, {
    signal: AbortSignal.timeout(4000),
  });
  if (!resp.ok) {
    throw new Error(`Unable to fetch Firebase verification certs (${resp.status})`);
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = now + Math.max(60, maxAgeSec) * 1000;
  return cachedCerts;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const jsonStr = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(jsonStr) as T;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export async function verifyFirebaseToken(
  authHeader: string | null | undefined,
  requireOwner = false
): Promise<VerifiedFirebaseUser> {
  if (!FIREBASE_PROJECT_ID || typeof FIREBASE_PROJECT_ID !== 'string') {
    throw new Error('SERVER_MISCONFIGURED: Missing Firebase projectId');
  }
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('UNAUTHORIZED: Missing Bearer token');
  }
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('UNAUTHORIZED: Malformed JWT');
  }
  const [encodedHeader, encodedPayload, encodedSig] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(encodedHeader);
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('UNAUTHORIZED: Unsupported token algorithm');
  }

  const certs = await getGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('UNAUTHORIZED: Unknown signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${encodedHeader}.${encodedPayload}`);
  verifier.end();

  const sigBuf = Buffer.from(
    encodedSig.replace(/-/g, '+').replace(/_/g, '/'),
    'base64'
  );
  const isValidSig = verifier.verify(certPem, sigBuf);
  if (!isValidSig) {
    throw new Error('UNAUTHORIZED: Invalid token signature');
  }

  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  }>(encodedPayload);

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('UNAUTHORIZED: Invalid token audience');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('UNAUTHORIZED: Invalid token issuer');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('UNAUTHORIZED: Token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) {
    throw new Error('UNAUTHORIZED: Invalid token issued-at time');
  }
  if (
    !payload.sub ||
    typeof payload.sub !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(payload.sub)
  ) {
    throw new Error('UNAUTHORIZED: Missing or invalid subject');
  }
  if (
    payload.email_verified !== true ||
    typeof payload.email !== 'string' ||
    !payload.email
  ) {
    throw new Error('UNAUTHORIZED: Verified email account required');
  }

  const normalizedEmail = payload.email.trim().toLowerCase();
  if (requireOwner && normalizedEmail !== OWNER_EMAIL) {
    throw new Error('FORBIDDEN: Owner authority required');
  }

  return {
    uid: payload.sub,
    email: payload.email.trim(),
    emailVerified: true,
  };
}

export async function tryVerifyOwner(
  authHeader: string | null | undefined
): Promise<boolean> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  try {
    await verifyFirebaseToken(authHeader, true);
    return true;
  } catch {
    return false;
  }
}

export function authErrorStatus(err: unknown): number {
  const msg = err instanceof Error ? err.message : 'Unauthorized';
  if (msg.startsWith('FORBIDDEN')) return 403;
  if (msg.startsWith('SERVER_MISCONFIGURED')) return 500;
  return 401;
}
