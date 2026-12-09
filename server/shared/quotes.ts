export interface CachedQuote {
  symbol: string;
  price: number;
  previousClose?: number;
  changePct?: number;
  provider: string;
  updatedAt: number;
}

const QUOTE_CACHE_TTL_MS = 8_000;
const STALE_QUOTE_MAX_MS = 5 * 60_000;
const quoteCache = new Map<string, { data: CachedQuote; expiresAt: number }>();
const staleQuoteCache = new Map<string, CachedQuote>();

let twelveDataBlockedUntil = 0;

const YAHOO_SYMBOL_MAP: Record<string, string> = {
  'XAU/USD': 'GC=F',
  XAUUSD: 'GC=F',
  GOLD: 'GC=F',
  'XAG/USD': 'SI=F',
  XAGUSD: 'SI=F',
  NAS100: 'NQ=F',
  NDX: 'NQ=F',
  US100: 'NQ=F',
  US30: 'YM=F',
  DJ30: 'YM=F',
  US500: 'ES=F',
  SPX: 'ES=F',
  SPX500: 'ES=F',
  'BTC/USD': 'BTC-USD',
  BTCUSD: 'BTC-USD',
  'ETH/USD': 'ETH-USD',
  ETHUSD: 'ETH-USD',
};

const INDEX_ALIASES = new Set([
  'NAS100',
  'NDX',
  'US100',
  'US30',
  'DJ30',
  'US500',
  'SPX',
  'SPX500',
]);

function roundQuotePrice(symbol: string, rawPrice: number): number {
  const upper = symbol.trim().toUpperCase();
  if (upper.includes('XAU') || upper.includes('GOLD')) {
    return Number(rawPrice.toFixed(2));
  }
  if (upper.includes('XAG') || upper.includes('SILVER')) {
    return Number(rawPrice.toFixed(3));
  }
  if (upper.includes('JPY')) {
    return Number(rawPrice.toFixed(3));
  }
  if (INDEX_ALIASES.has(upper.replace(/[^A-Z0-9]/g, ''))) {
    return Number(rawPrice.toFixed(2));
  }
  if (upper.includes('BTC') || upper.includes('ETH')) {
    return Number(rawPrice.toFixed(2));
  }
  return Number(rawPrice.toFixed(5));
}

function toSwissquotePair(
  symbol: string
): { base: string; quote: string; isMetal: 'XAU' | 'XAG' | null } | null {
  const compact = symbol.trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (compact === 'XAUUSD' || compact === 'GOLD') {
    return { base: 'XAU', quote: 'USD', isMetal: 'XAU' };
  }
  if (compact === 'XAGUSD' || compact === 'SILVER') {
    return { base: 'XAG', quote: 'USD', isMetal: 'XAG' };
  }
  if (
    /^[A-Z]{6}$/.test(compact) &&
    !compact.startsWith('BTC') &&
    !compact.startsWith('ETH')
  ) {
    return {
      base: compact.slice(0, 3),
      quote: compact.slice(3, 6),
      isMetal: null,
    };
  }
  return null;
}

async function fetchSwissquoteBboQuote(
  symbol: string
): Promise<CachedQuote | null> {
  const mapped = toSwissquotePair(symbol);
  if (!mapped) return null;
  try {
    const resp = await fetch(
      `https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${mapped.base}/${mapped.quote}`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(3500),
      }
    );
    if (!resp.ok) return null;
    const servers = (await resp.json()) as Array<{
      spreadProfilePrices?: Array<{
        spreadProfile?: string;
        bid?: number;
        ask?: number;
      }>;
      ts?: number;
    }>;
    if (!Array.isArray(servers) || servers.length === 0) return null;
    const profiles = servers[0]?.spreadProfilePrices;
    if (!Array.isArray(profiles) || profiles.length === 0) return null;
    const preferred =
      profiles.find((p) => p.spreadProfile === 'elite') ||
      profiles.find((p) => p.spreadProfile === 'prime') ||
      profiles[0];
    if (
      typeof preferred?.bid !== 'number' ||
      typeof preferred?.ask !== 'number' ||
      !Number.isFinite(preferred.bid) ||
      !Number.isFinite(preferred.ask) ||
      preferred.bid <= 0 ||
      preferred.ask <= 0
    ) {
      return null;
    }
    const mid = roundQuotePrice(symbol, (preferred.bid + preferred.ask) / 2);
    return {
      symbol,
      price: mid,
      provider:
        mapped.isMetal === 'XAU'
          ? 'Spot Gold Feed'
          : mapped.isMetal === 'XAG'
          ? 'Spot Silver Feed'
          : 'FX Live BBO',
      updatedAt:
        typeof servers[0]?.ts === 'number' && servers[0].ts > 0
          ? servers[0].ts
          : Date.now(),
    };
  } catch {
    return null;
  }
}

function toYahooSymbol(symbol: string): string | null {
  const upper = symbol.trim().toUpperCase();
  if (YAHOO_SYMBOL_MAP[upper]) return YAHOO_SYMBOL_MAP[upper];
  const compact = upper.replace(/[^A-Z0-9]/g, '');
  if (YAHOO_SYMBOL_MAP[compact]) return YAHOO_SYMBOL_MAP[compact];
  if (/^[A-Z]{6}$/.test(compact)) {
    return `${compact}=X`;
  }
  return null;
}

async function fetchYahooQuote(symbol: string): Promise<CachedQuote | null> {
  const yahooTicker = toYahooSymbol(symbol);
  if (!yahooTicker) return null;
  const hosts = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
  for (const host of hosts) {
    try {
      const resp = await fetch(
        `https://${host}/v8/finance/chart/${encodeURIComponent(
          yahooTicker
        )}?interval=1m&range=1d`,
        {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            Accept: 'application/json,text/plain,*/*',
          },
          signal: AbortSignal.timeout(3600),
        }
      );
      if (!resp.ok) continue;
      const json = (await resp.json()) as {
        chart?: {
          result?: Array<{
            meta?: {
              regularMarketPrice?: number;
              chartPreviousClose?: number;
              previousClose?: number;
            };
          }>;
        };
      };
      const meta = json.chart?.result?.[0]?.meta;
      const price = meta?.regularMarketPrice;
      if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
        continue;
      }
      const prev = meta?.chartPreviousClose ?? meta?.previousClose;
      const changePct =
        typeof prev === 'number' && prev > 0
          ? ((price - prev) / prev) * 100
          : undefined;
      return {
        symbol,
        price: roundQuotePrice(symbol, price),
        previousClose: typeof prev === 'number' && prev > 0 ? prev : undefined,
        changePct,
        provider: yahooTicker === 'GC=F' ? 'COMEX Gold Feed' : 'Market Feed',
        updatedAt: Date.now(),
      };
    } catch {
      // Try next host / fallback
    }
  }
  return null;
}

async function fetchMetalFallbackQuote(
  symbol: string
): Promise<CachedQuote | null> {
  const compact = symbol.trim().toUpperCase().replace(/[^A-Z]/g, '');
  const metal =
    compact === 'XAUUSD' || compact === 'GOLD'
      ? 'XAU'
      : compact === 'XAGUSD' || compact === 'SILVER'
      ? 'XAG'
      : null;
  if (!metal) return null;
  try {
    const resp = await fetch(`https://api.gold-api.com/price/${metal}`, {
      signal: AbortSignal.timeout(3200),
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { price?: number };
    const price = Number(json.price);
    if (!Number.isFinite(price) || price <= 0) return null;
    return {
      symbol,
      price: roundQuotePrice(symbol, price),
      provider: metal === 'XAU' ? 'Spot Gold Feed' : 'Spot Silver Feed',
      updatedAt: Date.now(),
    };
  } catch {
    return null;
  }
}

let openErCache: { rates: Record<string, number>; expiresAt: number } | null =
  null;

async function fetchOpenErUsdRates(): Promise<Record<string, number> | null> {
  const now = Date.now();
  if (openErCache && openErCache.expiresAt > now) {
    return openErCache.rates;
  }
  try {
    const resp = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: AbortSignal.timeout(3500),
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      result?: string;
      rates?: Record<string, number>;
    };
    if (json.result !== 'success' || !json.rates) return null;
    openErCache = { rates: json.rates, expiresAt: now + 60_000 };
    return json.rates;
  } catch {
    return null;
  }
}

async function fetchFxFallbackQuote(
  symbol: string
): Promise<CachedQuote | null> {
  const compact = symbol.trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (!/^[A-Z]{6}$/.test(compact)) return null;
  const base = compact.slice(0, 3);
  const quote = compact.slice(3, 6);
  const rates = await fetchOpenErUsdRates();
  if (!rates) return null;
  const rBase = base === 'USD' ? 1 : rates[base];
  const rQuote = quote === 'USD' ? 1 : rates[quote];
  if (
    typeof rBase !== 'number' ||
    typeof rQuote !== 'number' ||
    !Number.isFinite(rBase) ||
    !Number.isFinite(rQuote) ||
    rBase <= 0 ||
    rQuote <= 0
  ) {
    return null;
  }
  return {
    symbol,
    price: roundQuotePrice(symbol, rQuote / rBase),
    provider: 'FX Spot Feed',
    updatedAt: Date.now(),
  };
}

async function fetchCoinbaseSpotQuote(
  symbol: string
): Promise<CachedQuote | null> {
  const upper = symbol.trim().toUpperCase().replace(/[^A-Z]/g, '');
  const base = upper.startsWith('BTC')
    ? 'BTC'
    : upper.startsWith('ETH')
    ? 'ETH'
    : null;
  if (!base) return null;
  try {
    const resp = await fetch(
      `https://api.coinbase.com/v2/prices/${base}-USD/spot`,
      { signal: AbortSignal.timeout(3000) }
    );
    if (!resp.ok) return null;
    const json = (await resp.json()) as { data?: { amount?: string } };
    const price = Number(json.data?.amount);
    if (!Number.isFinite(price) || price <= 0) return null;
    return {
      symbol,
      price: roundQuotePrice(symbol, price),
      provider: 'Coinbase Spot',
      updatedAt: Date.now(),
    };
  } catch {
    return null;
  }
}

async function fetchIndexFallbackQuote(
  symbol: string
): Promise<CachedQuote | null> {
  const compact = symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (compact !== 'US30' && compact !== 'DJ30') return null;
  try {
    const resp = await fetch('https://scanner.tradingview.com/cfd/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbols: { tickers: ['OANDA:US30USD'] },
        columns: ['close', 'change'],
      }),
      signal: AbortSignal.timeout(3200),
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      data?: Array<{ s?: string; d?: Array<number | null> }>;
    };
    const row = json.data?.[0];
    const price = row?.d?.[0];
    const changePct = row?.d?.[1];
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
      return null;
    }
    return {
      symbol,
      price: roundQuotePrice(symbol, price),
      changePct:
        typeof changePct === 'number' && Number.isFinite(changePct)
          ? changePct
          : undefined,
      provider: 'Market Feed',
      updatedAt: Date.now(),
    };
  } catch {
    return null;
  }
}

async function fetchTwelveDataQuotes(
  symbols: string[],
  apiKey: string
): Promise<Record<string, CachedQuote>> {
  const result: Record<string, CachedQuote> = {};
  if (Date.now() < twelveDataBlockedUntil) {
    return result;
  }

  const mappedPairs = symbols
    .map((orig) => {
      const clean = orig.trim().toUpperCase();
      const compact = clean.replace(/[^A-Z0-9]/g, '');
      if (INDEX_ALIASES.has(compact)) {
        return null;
      }
      const tdSym =
        compact === 'GOLD'
          ? 'XAU/USD'
          : compact === 'SILVER'
          ? 'XAG/USD'
          : clean.includes('/')
          ? clean
          : /^[A-Z]{6}$/.test(compact)
          ? `${compact.slice(0, 3)}/${compact.slice(3)}`
          : clean;
      return { orig, tdSym };
    })
    .filter((item): item is { orig: string; tdSym: string } => Boolean(item))
    .slice(0, 8);

  if (mappedPairs.length === 0) return result;

  try {
    const queryStr = mappedPairs.map((p) => p.tdSym).join(',');
    const resp = await fetch(
      `https://api.twelvedata.com/price?symbol=${encodeURIComponent(
        queryStr
      )}&apikey=${encodeURIComponent(apiKey)}`,
      { signal: AbortSignal.timeout(4500) }
    );
    if (!resp.ok) {
      if (resp.status === 429) {
        twelveDataBlockedUntil = Date.now() + 60_000;
      }
      return result;
    }
    const raw = (await resp.json()) as Record<string, unknown>;
    if (raw.code === 429 || raw.status === 'error') {
      if (raw.code === 429) {
        twelveDataBlockedUntil = Date.now() + 60_000;
      }
    }
    const now = Date.now();

    if (mappedPairs.length === 1 && typeof raw.price === 'string') {
      const p = Number(raw.price);
      if (Number.isFinite(p) && p > 0) {
        result[mappedPairs[0].orig] = {
          symbol: mappedPairs[0].orig,
          price: roundQuotePrice(mappedPairs[0].orig, p),
          provider: 'Twelve Data',
          updatedAt: now,
        };
      }
      return result;
    }

    for (const pair of mappedPairs) {
      const entry = raw[pair.tdSym] as { price?: string } | undefined;
      const p = entry ? Number(entry.price) : NaN;
      if (Number.isFinite(p) && p > 0) {
        result[pair.orig] = {
          symbol: pair.orig,
          price: roundQuotePrice(pair.orig, p),
          provider: 'Twelve Data',
          updatedAt: now,
        };
      }
    }
  } catch {
    // Fallback gracefully to live public spot feeds below
  }
  return result;
}

async function resolveFallbackQuote(sym: string): Promise<CachedQuote | null> {
  const upper = sym.trim().toUpperCase();
  const compact = upper.replace(/[^A-Z0-9]/g, '');

  // Crypto: real-time Coinbase spot first, then Yahoo
  if (compact.startsWith('BTC') || compact.startsWith('ETH')) {
    const coinbase = await fetchCoinbaseSpotQuote(sym);
    if (coinbase) return coinbase;
    return fetchYahooQuote(sym);
  }

  // Spot Metals & FX: live Swissquote BBO mid-price first (keeps XAU/USD on Spot rather than GC=F Futures)
  if (toSwissquotePair(sym)) {
    const bbo = await fetchSwissquoteBboQuote(sym);
    if (bbo) return bbo;
    const metal = await fetchMetalFallbackQuote(sym);
    if (metal) return metal;
    const yahoo = await fetchYahooQuote(sym);
    if (yahoo) return yahoo;
    return fetchFxFallbackQuote(sym);
  }

  // Indices & other CFDs: Yahoo chart first, then TradingView CFD fallback
  const yahoo = await fetchYahooQuote(sym);
  if (yahoo) return yahoo;
  return fetchIndexFallbackQuote(sym);
}

export async function getLiveQuotesPayload(rawSymbolsInput: string): Promise<{
  quotes: Record<string, CachedQuote>;
  fetchedAt: number;
  providerMode: string;
}> {
  const symbols = Array.from(
    new Set(
      rawSymbolsInput
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter((s) => /^[A-Z0-9/_-]{2,20}$/.test(s))
    )
  ).slice(0, 25);

  if (symbols.length === 0) {
    return { quotes: {}, fetchedAt: Date.now(), providerMode: 'none' };
  }

  const now = Date.now();
  const quotes: Record<string, CachedQuote> = {};
  const missing: string[] = [];

  for (const sym of symbols) {
    const cached = quoteCache.get(sym);
    if (cached && cached.expiresAt > now) {
      quotes[sym] = cached.data;
    } else {
      missing.push(sym);
    }
  }

  const twelveKey = process.env.TWELVE_DATA_API_KEY?.trim() || '';
  if (missing.length > 0 && twelveKey && Date.now() >= twelveDataBlockedUntil) {
    const tdQuotes = await fetchTwelveDataQuotes(missing, twelveKey);
    for (const [sym, q] of Object.entries(tdQuotes)) {
      quotes[sym] = q;
      quoteCache.set(sym, { data: q, expiresAt: now + QUOTE_CACHE_TTL_MS });
      staleQuoteCache.set(sym, q);
    }
  }

  const stillMissing = missing.filter((sym) => !quotes[sym]);
  if (stillMissing.length > 0) {
    const fetchedList = await Promise.all(
      stillMissing.map(async (sym) => {
        const fresh = await resolveFallbackQuote(sym);
        if (fresh) return fresh;
        const stale = staleQuoteCache.get(sym);
        if (stale && now - stale.updatedAt <= STALE_QUOTE_MAX_MS) {
          return stale;
        }
        return null;
      })
    );
    for (const item of fetchedList) {
      if (item) {
        quotes[item.symbol] = item;
        quoteCache.set(item.symbol, {
          data: item,
          expiresAt: now + QUOTE_CACHE_TTL_MS,
        });
        staleQuoteCache.set(item.symbol, item);
      }
    }
  }

  const usedTwelveData = Object.values(quotes).some(
    (q) => q.provider === 'Twelve Data'
  );

  return {
    quotes,
    fetchedAt: Date.now(),
    providerMode: usedTwelveData ? 'twelvedata' : 'market_feed',
  };
}
