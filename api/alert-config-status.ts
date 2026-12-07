import { authErrorStatus, verifyFirebaseToken } from '../server/shared/auth.ts';
import {
  jsonResponse,
  methodNotAllowedResponse,
} from '../server/shared/http.ts';
import { getOwnerAlertConfigStatus } from '../server/shared/telegram.ts';

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'GET') {
      return methodNotAllowedResponse(['GET']);
    }

    try {
      await verifyFirebaseToken(req.headers.get('authorization'), true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unauthorized';
      return jsonResponse(authErrorStatus(err), { error: msg });
    }

    const url = new URL(req.url);
    const forceRefresh = url.searchParams.get('refresh') === '1';
    const payload = await getOwnerAlertConfigStatus(forceRefresh);

    return jsonResponse(200, payload);
  },
};
