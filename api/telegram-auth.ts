import { authErrorStatus, verifyFirebaseToken } from '../server/shared/auth.js';
import {
  getTelegramAccountLink,
  saveTelegramAccountLink,
  TelegramAccountLinkError,
} from '../server/shared/firebaseAdmin.js';
import {
  jsonResponse,
  methodNotAllowedResponse,
  parseJsonBody,
} from '../server/shared/http.js';
import {
  TelegramLoginVerificationError,
  verifyTelegramLoginPayload,
} from '../server/shared/telegramLogin.js';

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'GET' && req.method !== 'POST') {
      return methodNotAllowedResponse(['GET', 'POST']);
    }

    let firebaseUser;
    try {
      firebaseUser = await verifyFirebaseToken(req.headers.get('authorization'));
    } catch (err) {
      return jsonResponse(authErrorStatus(err), {
        error: err instanceof Error ? err.message : 'Unauthorized',
      });
    }

    if (req.method === 'GET') {
      try {
        const account = await getTelegramAccountLink(firebaseUser.uid);
        return jsonResponse(200, { ok: true, account });
      } catch {
        return jsonResponse(503, {
          error:
            'Telegram linking is not configured. Add the Firebase service-account secret to the server environment.',
        });
      }
    }

    const parsed = await parseJsonBody<unknown>(req);
    if (!parsed.ok) return parsed.response;

    let verifiedAccount;
    try {
      verifiedAccount = verifyTelegramLoginPayload(
        parsed.data,
        process.env.TELEGRAM_BOT_TOKEN?.trim() || ''
      );
    } catch (err) {
      const status =
        err instanceof TelegramLoginVerificationError
          ? err.statusCode
          : 400;
      return jsonResponse(status, {
        error:
          err instanceof Error
            ? err.message
            : 'Telegram login verification failed.',
      });
    }

    try {
      const account = await saveTelegramAccountLink(
        firebaseUser.uid,
        verifiedAccount
      );
      return jsonResponse(200, { ok: true, account });
    } catch (err) {
      if (err instanceof TelegramAccountLinkError) {
        return jsonResponse(err.statusCode, { error: err.message });
      }
      return jsonResponse(503, {
        error:
          'Unable to save the Telegram link. Check the Firebase service-account configuration.',
      });
    }
  },
};
