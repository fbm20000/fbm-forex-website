import { renderSignalCardPngBuffer } from '../server/shared/cards.ts';
import {
  jsonResponse,
  methodNotAllowedResponse,
  SECURITY_HEADERS,
} from '../server/shared/http.ts';

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'GET') {
      return methodNotAllowedResponse(['GET']);
    }

    try {
      const url = new URL(req.url);
      const symbol = url.searchParams.get('symbol') || 'XAU/USD';
      const side = url.searchParams.get('side') || 'BUY';
      const orderType = url.searchParams.get('orderType') || 'OFF';
      const { buffer } = await renderSignalCardPngBuffer({
        symbol,
        side,
        orderType,
      });

      return new Response(new Uint8Array(buffer), {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'public, max-age=86400',
          ...SECURITY_HEADERS,
        },
      });
    } catch (err) {
      return jsonResponse(500, {
        error: err instanceof Error ? err.message : 'Unable to render signal card',
      });
    }
  },
};
