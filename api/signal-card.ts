import { renderSignalCardPngBuffer } from '../server/shared/cards.js';
import {
  jsonResponse,
  methodNotAllowedResponse,
  SECURITY_HEADERS,
} from '../server/shared/http.js';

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
      const status = url.searchParams.get('status');
      const timeframe = url.searchParams.get('timeframe');
      const setupType = url.searchParams.get('setupType');
      const entryPrice = url.searchParams.get('entryPrice');
      const stopLoss = url.searchParams.get('stopLoss');
      const tp1 = url.searchParams.get('tp1');
      const tp2 = url.searchParams.get('tp2');
      const distanceToEntry = url.searchParams.get('distanceToEntry');
      const isVip = url.searchParams.get('isVip')?.toLowerCase() === 'true';
      const { buffer } = await renderSignalCardPngBuffer({
        symbol,
        side,
        orderType,
        status,
        timeframe,
        setupType,
        entryPrice,
        stopLoss,
        tp1,
        tp2,
        distanceToEntry,
        isVip,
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
