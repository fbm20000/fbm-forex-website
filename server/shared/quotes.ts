export interface CachedQuote {
  symbol: string;
  price: number;
  previousClose?: number;
  changePct?: number;
  provider: string;
  updatedAt: number;
}

const QUOTE_CACHE_TTL_MS = 10_000;
const quoteCache = new Map<string, { data: CachedQuote; expiresAt: number }>();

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
          signal: AbortSignal.timeout(3800),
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
        price,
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

let openErCache: { rates: Record<string, number>; expiresAt: number } | null = null;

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

async function fetchMetalFallbackQuote(symbol: string): Promise<CachedQuote | null> {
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
      price,
      provider: metal === 'XAU' ? 'Spot Gold Feed' : 'Spot Silver Feed',
      updatedAt: Date.now(),
    };
  } catch {
    return null;
  }
}

async function fetchFxFallbackQuote(symbol: string): Promise<CachedQuote | null> {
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
  const price = rQuote / rBase;
  return {
    symbol,
    price,
    provider: 'FX Spot Feed',
    updatedAt: Date.now(),
  };
}

async function fetchCoinbaseSpotQuote(symbol: string): Promise<CachedQuote | null> {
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
      price,
      provider: 'Coinbase Spot',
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
  const mappedPairs = symbols.map((orig) => {
    const clean = orig.trim().toUpperCase();
    const tdSym = clean.includes('/')
      ? clean
      : /^[A-Z]{6}$/.test(clean)
      ? `${clean.slice(0, 3)}/${clean.slice(3)}`
      : clean;
    return { orig, tdSym };
  });

  try {
    const queryStr = mappedPairs.map((p) => p.tdSym).join(',');
    const resp = await fetch(
      `https://api.twelvedata.com/price?symbol=${encodeURIComponent(
        queryStr
      )}&apikey=${encodeURIComponent(apiKey)}`,
      { signal: AbortSignal.timeout(4500) }
    );
    if (!resp.ok) return result;
    const raw = (await resp.json()) as Record<string, unknown>;
    const now = Date.now();

    if (mappedPairs.length === 1 && typeof raw.price === 'string') {
      const p = Number(raw.price);
      if (Number.isFinite(p) && p > 0) {
        result[mappedPairs[0].orig] = {
          symbol: mappedPairs[0].orig,
          price: p,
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
          price: p,
          provider: 'Twelve Data',
          updatedAt: now,
        };
      }
    }
  } catch {
    // Fallback gracefully to public market feeds below
  }
  return result;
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
  if (missing.length > 0 && twelveKey) {
    const tdQuotes = await fetchTwelveDataQuotes(missing, twelveKey);
    for (const [sym, q] of Object.entries(tdQuotes)) {
      quotes[sym] = q;
      quoteCache.set(sym, { data: q, expiresAt: now + QUOTE_CACHE_TTL_MS });
    }
  }

  const stillMissing = missing.filter((sym) => !quotes[sym]);
  if (stillMissing.length > 0) {
    const fetchedList = await Promise.all(
      stillMissing.map(async (sym) => {
        const yahoo = await fetchYahooQuote(sym);
        if (yahoo) return yahoo;
        const metal = await fetchMetalFallbackQuote(sym);
        if (metal) return metal;
        const fx = await fetchFxFallbackQuote(sym);
        if (fx) return fx;
        const coinbase = await fetchCoinbaseSpotQuote(sym);
        if (coinbase) return coinbase;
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
      }
    }
  }

  return {
    quotes,
    fetchedAt: Date.now(),
    providerMode: twelveKey ? 'twelvedata' : 'market_feed',
  };
}
