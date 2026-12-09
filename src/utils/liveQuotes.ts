import { LiveMarketQuote } from '../types/trading';

export interface LiveQuotesResponse {
  quotes: Record<string, LiveMarketQuote>;
  fetchedAt: number;
  providerMode: string;
}

export async function fetchLiveQuotes(
  symbols: string[]
): Promise<LiveQuotesResponse> {
  const unique = Array.from(
    new Set(
      symbols
        .map((s) => s.trim().toUpperCase())
        .filter((s) => /^[A-Z0-9/_-]{2,20}$/.test(s))
    )
  ).slice(0, 25);

  if (unique.length === 0) {
    return { quotes: {}, fetchedAt: Date.now(), providerMode: 'none' };
  }

  const params = new URLSearchParams({ symbols: unique.join(',') });
  const resp = await fetch(`/api/live-quotes?${params.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  if (!resp.ok) {
    throw new Error(`Live quotes request failed (${resp.status})`);
  }

  const json = (await resp.json()) as LiveQuotesResponse;
  return {
    quotes: json.quotes || {},
    fetchedAt: json.fetchedAt || Date.now(),
    providerMode: json.providerMode || 'market_feed',
  };
}
