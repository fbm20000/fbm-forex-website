import {
  jsonResponse,
  methodNotAllowedResponse,
} from '../server/shared/http.js';
import { getLiveQuotesPayload } from '../server/shared/quotes.js';

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'GET') {
      return methodNotAllowedResponse(['GET']);
    }

    const url = new URL(req.url);
    const rawSymbols = url.searchParams.get('symbols') || '';
    const payload = await getLiveQuotesPayload(rawSymbols);

    return jsonResponse(200, payload, {
      'Cache-Control': 'public, max-age=5, s-maxage=10',
    });
  },
};
