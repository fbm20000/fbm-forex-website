import { getEconomicCalendarPayload } from '../server/shared/calendar.ts';
import {
  jsonResponse,
  methodNotAllowedResponse,
} from '../server/shared/http.ts';

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'GET') {
      return methodNotAllowedResponse(['GET']);
    }

    const url = new URL(req.url);
    const forceRefresh = url.searchParams.get('refresh') === '1';
    const result = await getEconomicCalendarPayload(forceRefresh);

    return jsonResponse(result.status, result.body, {
      'Cache-Control': forceRefresh
        ? 'no-store'
        : 'public, max-age=60, s-maxage=120',
    });
  },
};
