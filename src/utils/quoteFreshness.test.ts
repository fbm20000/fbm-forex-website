import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getLiveQuoteAgeMs,
  isLiveQuoteFresh,
  MAX_AUTOMATED_QUOTE_AGE_MS,
} from './quoteFreshness.js';

test('accepts fresh quote timestamps and reports their age', () => {
  const now = 100_000;
  const quote = { updatedAt: now - 12_000 };
  assert.equal(getLiveQuoteAgeMs(quote, now), 12_000);
  assert.equal(isLiveQuoteFresh(quote, now), true);
});

test('rejects stale, missing, invalid, and future quote timestamps', () => {
  const now = 100_000;
  assert.equal(
    isLiveQuoteFresh({ updatedAt: now - MAX_AUTOMATED_QUOTE_AGE_MS - 1 }, now),
    false
  );
  assert.equal(isLiveQuoteFresh(undefined, now), false);
  assert.equal(isLiveQuoteFresh({ updatedAt: Number.NaN }, now), false);
  assert.equal(isLiveQuoteFresh({ updatedAt: now + 5_001 }, now), false);
});
