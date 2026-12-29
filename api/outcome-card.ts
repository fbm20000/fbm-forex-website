import { renderOutcomeCardPngBuffer } from '../server/shared/cards.js';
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
      const status = url.searchParams.get('status') || 'CLOSED_WIN';
      const timeframe = url.searchParams.get('timeframe') || '';
      const rawResultParam = url.searchParams.get('resultPips');
      const rawPartialParam = url.searchParams.get('partialPips');
      const rawFloatingParam = url.searchParams.get('floatingPips');
      const outcomeHint = url.searchParams.get('outcomeHint') || undefined;
      const rawResult = rawResultParam !== null ? Number(rawResultParam) : undefined;
      const rawPartial = rawPartialParam !== null ? Number(rawPartialParam) : undefined;
      const rawFloating =
        rawFloatingParam !== null ? Number(rawFloatingParam) : undefined;
      const isVip = url.searchParams.get('isVip')?.toLowerCase() === 'true';

      const { buffer } = await renderOutcomeCardPngBuffer({
        symbol,
        side,
        orderType,
        status,
        timeframe,
        resultPips:
          typeof rawResult === 'number' && Number.isFinite(rawResult)
            ? rawResult
            : undefined,
        partialPips:
          typeof rawPartial === 'number' && Number.isFinite(rawPartial)
            ? rawPartial
            : undefined,
        floatingPips:
          typeof rawFloating === 'number' && Number.isFinite(rawFloating)
            ? rawFloating
            : undefined,
        isVip,
        ...(outcomeHint === 'FULL_TP_HIT' ||
        outcomeHint === 'TP2_HIT' ||
        outcomeHint === 'BREAKEVEN' ||
        outcomeHint === 'MANUAL_CLOSE'
          ? { outcomeHint }
          : {}),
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
        error: err instanceof Error ? err.message : 'Unable to render outcome card',
      });
    }
  },
};
