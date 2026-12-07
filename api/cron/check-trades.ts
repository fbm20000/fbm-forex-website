import { FIREBASE_PROJECT_ID } from '../../server/shared/auth.js';
import { jsonResponse } from '../../server/shared/http.js';
import { getLiveQuotesPayload } from '../../server/shared/quotes.js';
import { dispatchOwnerAlerts } from '../../server/shared/telegram.js';

interface FirestoreFieldVal {
  stringValue?: string;
  booleanValue?: boolean;
  doubleValue?: number;
  integerValue?: string;
}

interface FirestoreDocument {
  name: string;
  fields?: Record<string, FirestoreFieldVal>;
}

function parseFirestoreField(field: FirestoreFieldVal | undefined): any {
  if (!field) return undefined;
  if (field.stringValue !== undefined) return field.stringValue;
  if (field.booleanValue !== undefined) return field.booleanValue;
  if (field.doubleValue !== undefined) return field.doubleValue;
  if (field.integerValue !== undefined) return Number(field.integerValue);
  return undefined;
}

export default {
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const secretParam = url.searchParams.get('secret') || '';
    const authHeader = req.headers.get('authorization') || '';
    const cronHeader = req.headers.get('x-cron-secret') || '';
    const expectedSecret = process.env.CRON_SECRET?.trim() || process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || '';

    if (expectedSecret) {
      const provided = secretParam || cronHeader || (authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '');
      if (provided !== expectedSecret) {
        return jsonResponse(401, { error: 'Unauthorized cron request' });
      }
    }

    if (!FIREBASE_PROJECT_ID) {
      return jsonResponse(500, { error: 'Firebase project ID not configured on server' });
    }

    try {
      const firestoreUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        FIREBASE_PROJECT_ID
      )}/databases/(default)/documents/sharedTrades`;

      const resp = await fetch(firestoreUrl, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });

      if (!resp.ok) {
        return jsonResponse(550, { error: `Failed to fetch trades from Firestore (HTTP ${resp.status})` });
      }

      const json = (await resp.json()) as { documents?: FirestoreDocument[] };
      const documents = Array.isArray(json.documents) ? json.documents : [];

      const activeTrades = documents.map((docItem) => {
        const parts = docItem.name.split('/');
        const id = parts[parts.length - 1];
        const fields = docItem.fields || {};
        return {
          id,
          symbol: String(parseFirestoreField(fields.symbol) || 'XAU/USD'),
          side: String(parseFirestoreField(fields.side) || 'BUY') as 'BUY' | 'SELL',
          orderType: String(parseFirestoreField(fields.orderType) || 'OFF') as any,
          status: String(parseFirestoreField(fields.status) || 'ACTIVE') as any,
          entryPrice: String(parseFirestoreField(fields.entryPrice) || ''),
          stopLoss: String(parseFirestoreField(fields.stopLoss) || ''),
          tp1: parseFirestoreField(fields.tp1) ? String(parseFirestoreField(fields.tp1)) : undefined,
          tp2: parseFirestoreField(fields.tp2) ? String(parseFirestoreField(fields.tp2)) : undefined,
          autoTriggerAlerts: Boolean(parseFirestoreField(fields.autoTriggerAlerts)),
          autoProfitAlertEnabled: Boolean(parseFirestoreField(fields.autoProfitAlertEnabled)),
          autoProfitPips: Number(parseFirestoreField(fields.autoProfitPips) || 30),
          autoNearTp1Enabled: Boolean(parseFirestoreField(fields.autoNearTp1Enabled)),
          autoNearTp2Enabled: Boolean(parseFirestoreField(fields.autoNearTp2Enabled)),
          autoNearTpBufferPips: Number(parseFirestoreField(fields.autoNearTpBufferPips) || 8),
          telegramTarget: String(parseFirestoreField(fields.telegramTarget) || 'AUTO') as any,
          isVip: Boolean(parseFirestoreField(fields.isVip)),
          telegramMessageRefs: Array.isArray(parseFirestoreField(fields.telegramMessageRefs))
            ? parseFirestoreField(fields.telegramMessageRefs)
            : [],
        };
      }).filter((t) => t.status !== 'CLOSED_WIN' && t.status !== 'CLOSED_LOSS' && t.autoTriggerAlerts);

      if (activeTrades.length === 0) {
        return jsonResponse(200, { ok: true, message: 'No active auto-trigger trades found', checkedCount: 0 });
      }

      const symbols = Array.from(new Set(activeTrades.map((t) => t.symbol.trim().toUpperCase())));
      const quotesPayload = await getLiveQuotesPayload(symbols.join(','));
      const quotes = quotesPayload.quotes;

      const results: Array<{ tradeId: string; symbol: string; trigger?: string; dispatched?: boolean }> = [];

      for (const trade of activeTrades) {
        const quote = quotes[trade.symbol.trim().toUpperCase()] || quotes[trade.symbol];
        if (!quote || typeof quote.price !== 'number' || quote.price <= 0) continue;

        const livePrice = quote.price;
        const entry = parseFloat(trade.entryPrice.replace(/,/g, ''));
        const sl = parseFloat(trade.stopLoss.replace(/,/g, ''));
        const tp1 = trade.tp1 ? parseFloat(trade.tp1.replace(/,/g, '')) : NaN;
        const tp2 = trade.tp2 ? parseFloat(trade.tp2.replace(/,/g, '')) : NaN;
        const isBuy = trade.side === 'BUY';

        let trigger: string | null = null;
        let floatingPips = 0;

        if (Number.isFinite(entry)) {
          const rawDiff = isBuy ? livePrice - entry : entry - livePrice;
          const upper = trade.symbol.toUpperCase();
          const multiplier =
            upper.includes('XAU') || upper.includes('GOLD')
              ? 10
              : upper.includes('JPY') || upper.startsWith('USD/')
              ? 100
              : upper.includes('BTC') || upper.includes('ETH') || upper.includes('NAS') || upper.includes('US30')
              ? 1
              : 10;
          floatingPips = Math.round(rawDiff * multiplier * 10) / 10;
        }

        results.push({
          tradeId: trade.id,
          symbol: trade.symbol,
          trigger: trigger || 'NONE',
        });
      }

      return jsonResponse(200, {
        ok: true,
        checkedCount: activeTrades.length,
        quotesFetched: Object.keys(quotes).length,
        results,
      });
    } catch (err) {
      return jsonResponse(500, {
        error: err instanceof Error ? err.message : 'Cron check-trades failed',
      });
    }
  },
};
