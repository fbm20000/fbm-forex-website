import type { LiveMarketQuote } from '../types/trading.js';

export const MAX_AUTOMATED_QUOTE_AGE_MS = 90_000;

export function getLiveQuoteAgeMs(
  quote: Pick<LiveMarketQuote, 'updatedAt'> | null | undefined,
  now = Date.now()
): number | null {
  if (
    !quote ||
    !Number.isFinite(quote.updatedAt) ||
    quote.updatedAt <= 0 ||
    quote.updatedAt > now + 5_000
  ) {
    return null;
  }
  return Math.max(0, now - quote.updatedAt);
}

export function isLiveQuoteFresh(
  quote: Pick<LiveMarketQuote, 'updatedAt'> | null | undefined,
  now = Date.now()
): boolean {
  const age = getLiveQuoteAgeMs(quote, now);
  return age !== null && age <= MAX_AUTOMATED_QUOTE_AGE_MS;
}
