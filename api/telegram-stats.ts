import {
  jsonResponse,
  methodNotAllowedResponse,
} from '../server/shared/http.js';
import { getPublicTelegramStatsPayload } from '../server/shared/telegram.js';

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'GET') {
      return methodNotAllowedResponse(['GET']);
    }

    const url = new URL(req.url);
    const forceRefresh = url.searchParams.get('refresh') === '1';
    const payload = await getPublicTelegramStatsPayload(forceRefresh);

    return jsonResponse(200, payload, {
      'Cache-Control': 'public, max-age=30, s-maxage=45',
    });
  },
};
