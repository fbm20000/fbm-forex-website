import { tryVerifyOwner } from '../server/shared/auth.ts';
import {
  jsonResponse,
  methodNotAllowedResponse,
} from '../server/shared/http.ts';
import { getTelegramReactionsPayload } from '../server/shared/telegram.ts';

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'GET') {
      return methodNotAllowedResponse(['GET']);
    }

    const url = new URL(req.url);
    const forceRequested = url.searchParams.get('refresh') === '1';
    const isOwner = forceRequested
      ? await tryVerifyOwner(req.headers.get('authorization'))
      : false;
    const payload = await getTelegramReactionsPayload(forceRequested, isOwner);

    return jsonResponse(200, payload, {
      'Cache-Control': forceRequested
        ? 'no-store'
        : 'public, max-age=10, s-maxage=15',
    });
  },
};
