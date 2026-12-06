import crypto from 'node:crypto';
import type { VerifiedFirebaseUser } from './auth.ts';
import { OWNER_EMAIL } from './auth.ts';
import { cleanStr } from './http.ts';

export const ALLOWED_CLOUDINARY_FORMATS = 'gif,jpeg,jpg,png,webp';

export interface CloudinaryCredentials {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export function getCloudinaryCredentials(): CloudinaryCredentials | null {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim() || '';
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim() || '';
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim() || '';
  if (!cloudName || !apiKey || !apiSecret) return null;
  return { cloudName, apiKey, apiSecret };
}

export function signCloudinaryUpload(
  user: VerifiedFirebaseUser,
  rawPurposeInput: unknown
):
  | {
      ok: true;
      data: {
        cloudName: string;
        apiKey: string;
        timestamp: number;
        folder: string;
        allowedFormats: string;
        signature: string;
      };
    }
  | { ok: false; status: number; error: string } {
  const creds = getCloudinaryCredentials();
  if (!creds) {
    return {
      ok: false,
      status: 503,
      error: 'CLOUDINARY_NOT_CONFIGURED',
    };
  }

  const rawPurpose = cleanStr(rawPurposeInput, 24);
  const allowedPurposes = ['chat', 'trade-before', 'trade-after', 'desk-post'];
  const purpose = allowedPurposes.includes(rawPurpose) ? rawPurpose : 'chat';

  if (purpose !== 'chat' && user.email.toLowerCase() !== OWNER_EMAIL) {
    return {
      ok: false,
      status: 403,
      error: 'FORBIDDEN: Owner authority required for desk charts.',
    };
  }

  const safeUid =
    user.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'trader';
  const folder =
    purpose === 'chat'
      ? `fbm-forex/chat-screenshots/${safeUid}`
      : purpose === 'trade-before'
      ? 'fbm-forex/trade-charts/before'
      : purpose === 'trade-after'
      ? 'fbm-forex/trade-charts/after'
      : 'fbm-forex/desk-posts';

  const timestamp = Math.floor(Date.now() / 1000);
  // Cloudinary requires signed parameters sorted alphabetically
  const paramsToSign = `allowed_formats=${ALLOWED_CLOUDINARY_FORMATS}&folder=${folder}&timestamp=${timestamp}${creds.apiSecret}`;
  const signature = crypto
    .createHash('sha1')
    .update(paramsToSign)
    .digest('hex');

  return {
    ok: true,
    data: {
      cloudName: creds.cloudName,
      apiKey: creds.apiKey,
      timestamp,
      folder,
      allowedFormats: ALLOWED_CLOUDINARY_FORMATS,
      signature,
    },
  };
}
