import { authErrorStatus, verifyFirebaseToken } from '../server/shared/auth.js';
import {
  jsonResponse,
  methodNotAllowedResponse,
  parseJsonBody,
} from '../server/shared/http.js';
import {
  getOwnerAlertConfigStatus,
  setupTelegramWebhook,
} from '../server/shared/telegram.js';

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'GET' && req.method !== 'POST') {
      return methodNotAllowedResponse(['GET', 'POST']);
    }

    try {
      await verifyFirebaseToken(req.headers.get('authorization'), true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized';
      return jsonResponse(authErrorStatus(err), { error: msg });
    }

    const url = new URL(req.url);

    if (req.method === 'POST') {
      const parsed = await parseJsonBody<{
        action?: unknown;
        siteUrl?: unknown;
      }>(req);
      if (!parsed.ok) return parsed.response;

      const result = await setupTelegramWebhook({
        action: parsed.data.action,
        bodySiteUrl: parsed.data.siteUrl,
        requestOriginMeta: {
          forwardedProto: req.headers.get('x-forwarded-proto') || undefined,
          host:
            req.headers.get('x-forwarded-host') || req.headers.get('host') || url.host,
          protocol: url.protocol.replace(':', ''),
        },
      });
      return jsonResponse(result.status, result.body);
    }

    const forceRefresh = url.searchParams.get('refresh') === '1';
    const payload = await getOwnerAlertConfigStatus(forceRefresh);

    return jsonResponse(200, payload);
  },
};

