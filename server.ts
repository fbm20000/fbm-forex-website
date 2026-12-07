import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import {
  buildFormattedRecapAlert,
  buildFormattedTradeAlert,
} from './src/utils/telegramPreview.ts';
import { buildFormattedCampaignAlert } from './src/utils/scheduleMath.ts';
import {
  buildOutcomeCardSvg,
  buildSignalCardSvg,
  getSignalCardMeta,
} from './src/utils/signalCardSvg.ts';
import type { CampaignCategory } from './src/types/trading.ts';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const OWNER_EMAIL = 'ma12mobright@gmail.com';
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface FirebaseAppletConfig {
  projectId: string;
}

function loadFirebaseProjectId(): string {
  const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw) as FirebaseAppletConfig;
  if (!parsed.projectId || typeof parsed.projectId !== 'string') {
    throw new Error('Missing projectId in firebase-applet-config.json');
  }
  return parsed.projectId;
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(GOOGLE_CERTS_URL);
  if (!resp.ok) {
    throw new Error(`Unable to fetch Firebase verification certs (${resp.status})`);
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = now + Math.max(60, maxAgeSec) * 1000;
  return cachedCerts;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const jsonStr = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(jsonStr) as T;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyFirebaseToken(
  authHeader: string | undefined,
  requireOwner = false
): Promise<VerifiedFirebaseUser> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('UNAUTHORIZED: Missing Bearer token');
  }
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('UNAUTHORIZED: Malformed JWT');
  }
  const [encodedHeader, encodedPayload, encodedSig] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(encodedHeader);
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('UNAUTHORIZED: Unsupported token algorithm');
  }

  const certs = await getGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('UNAUTHORIZED: Unknown signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${encodedHeader}.${encodedPayload}`);
  verifier.end();

  const sigBuf = Buffer.from(
    encodedSig.replace(/-/g, '+').replace(/_/g, '/'),
    'base64'
  );
  const isValidSig = verifier.verify(certPem, sigBuf);
  if (!isValidSig) {
    throw new Error('UNAUTHORIZED: Invalid token signature');
  }

  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  }>(encodedPayload);

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('UNAUTHORIZED: Invalid token audience');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('UNAUTHORIZED: Invalid token issuer');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('UNAUTHORIZED: Token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) {
    throw new Error('UNAUTHORIZED: Invalid token issued-at time');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('UNAUTHORIZED: Missing subject');
  }
  if (payload.email_verified !== true || typeof payload.email !== 'string' || !payload.email) {
    throw new Error('UNAUTHORIZED: Verified email account required');
  }
  if (requireOwner && payload.email !== OWNER_EMAIL) {
    throw new Error('FORBIDDEN: Owner authority required');
  }

  return {
    uid: payload.sub,
    email: payload.email,
    emailVerified: true,
  };
}

interface AuthedRequest extends Request {
  ownerUser?: VerifiedFirebaseUser;
  firebaseUser?: VerifiedFirebaseUser;
}

async function requireOwnerAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await verifyFirebaseToken(req.headers.authorization, true);
    req.ownerUser = user;
    req.firebaseUser = user;
    next();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unauthorized';
    const statusCode = msg.startsWith('FORBIDDEN') ? 403 : 401;
    res.status(statusCode).json({ error: msg });
  }
}

async function requireVerifiedUserAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    req.firebaseUser = await verifyFirebaseToken(req.headers.authorization, false);
    next();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unauthorized';
    const statusCode = msg.startsWith('FORBIDDEN') ? 403 : 401;
    res.status(statusCode).json({ error: msg });
  }
}

interface DispatchPayload {
  isTest?: unknown;
  alertType?: unknown;
  eventKind?: unknown;
  symbol?: unknown;
  side?: unknown;
  orderType?: unknown;
  timeframe?: unknown;
  status?: unknown;
  entryPrice?: unknown;
  stopLoss?: unknown;
  tp1?: unknown;
  tp2?: unknown;
  riskPct?: unknown;
  notes?: unknown;
  snapshotUrl?: unknown;
  outcomeImageUrl?: unknown;
  movedToBreakeven?: unknown;
  includeLinks?: unknown;
  isVip?: unknown;
  resultPips?: unknown;
  partialPips?: unknown;
  floatingPips?: unknown;
  nearTpRemainingPips?: unknown;
  periodLabel?: unknown;
  totalClosed?: unknown;
  wins?: unknown;
  losses?: unknown;
  winRatePct?: unknown;
  netPips?: unknown;
  topPair?: unknown;
  topPairPips?: unknown;
  deskNote?: unknown;
  headline?: unknown;
  body?: unknown;
  bias?: unknown;
  channelPlatform?: unknown;
  title?: unknown;
  topic?: unknown;
  durationMinutes?: unknown;
  extraMinutes?: unknown;
  chatEvent?: unknown;
  sessionId?: unknown;
  siteUrl?: unknown;
  currency?: unknown;
  impact?: unknown;
  scheduledAt?: unknown;
  pauseTrading?: unknown;
  recipients?: unknown;
  category?: unknown;
  ctaLabel?: unknown;
  ctaUrl?: unknown;
  imageUrl?: unknown;
  targetChannel?: unknown;
}

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function getCloudinaryCredentials(): {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
} | null {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim() || '';
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim() || '';
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim() || '';
  if (!cloudName || !apiKey || !apiSecret) return null;
  return { cloudName, apiKey, apiSecret };
}

function normalizeHttpOrigin(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'MY_APP_URL') return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
}

function toPublicShareOrigin(origin: string): string {
  if (!origin) return '';
  if (/^https:\/\/ais-dev-[a-z0-9-]+\.run\.app$/i.test(origin)) {
    return origin.replace(/^https:\/\/ais-dev-/i, 'https://ais-pre-');
  }
  return origin;
}

function resolvePublicSiteUrl(req: Request, bodySiteUrl: unknown): string {
  const envOrigin = normalizeHttpOrigin(process.env.APP_URL || '');
  if (envOrigin) return toPublicShareOrigin(envOrigin);

  const clientOrigin = normalizeHttpOrigin(cleanStr(bodySiteUrl, 300));
  if (clientOrigin) return toPublicShareOrigin(clientOrigin);

  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim();
  const host = req.get('host')?.trim() || '';
  if (host) {
    const proto =
      forwardedProto === 'http' || forwardedProto === 'https'
        ? forwardedProto
        : req.protocol === 'https'
        ? 'https'
        : 'http';
    return toPublicShareOrigin(normalizeHttpOrigin(`${proto}://${host}`));
  }
  return '';
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildTelegramLinksBlock(options: {
  tradesUrl: string;
  liveChatUrl: string;
  primaryPromptHtml: string;
  primaryPromptPlain: string;
}): { html: string; plain: string } {
  const { tradesUrl, liveChatUrl, primaryPromptHtml, primaryPromptPlain } = options;
  if (!liveChatUrl && !tradesUrl) {
    return { html: '', plain: '' };
  }
  const hasHttpsChat = liveChatUrl.startsWith('https://');
  const hasHttpsTrades = tradesUrl.startsWith('https://');

  if (hasHttpsChat || hasHttpsTrades) {
    const plainTargets = [
      tradesUrl ? `Website: ${tradesUrl}` : '',
      liveChatUrl ? `Live Q&A: ${liveChatUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    return {
      html: primaryPromptHtml,
      plain: `${primaryPromptPlain}\n${plainTargets}`,
    };
  }

  const fallbackUrls = [
    tradesUrl ? `Website: ${tradesUrl}` : '',
    liveChatUrl ? `Live Q&A: ${liveChatUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    html: `${primaryPromptHtml}\n${escapeHtml(fallbackUrls)}`,
    plain: `${primaryPromptPlain}\n${fallbackUrls}`,
  };
}

interface CachedQuote {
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
  try {
    const resp = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
        yahooTicker
      )}?interval=1m&range=1d`,
      {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(4500),
      }
    );
    if (!resp.ok) return null;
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
      return null;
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
    return null;
  }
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
      { signal: AbortSignal.timeout(3500) }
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
      { signal: AbortSignal.timeout(5000) }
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

let resvgInitPromise: Promise<void> | null = null;
let cachedFontBuffers: Uint8Array[] | null = null;
const signalCardPngCache = new Map<string, Buffer>();

async function ensureResvgInitialized(): Promise<Uint8Array[]> {
  if (!resvgInitPromise) {
    resvgInitPromise = (async () => {
      const wasmPath = path.resolve(
        __dirname,
        'node_modules',
        '@resvg',
        'resvg-wasm',
        'index_bg.wasm'
      );
      const wasmBuffer = fs.readFileSync(wasmPath);
      await initWasm(new Uint8Array(wasmBuffer));
    })();
  }
  await resvgInitPromise;

  if (!cachedFontBuffers) {
    const fontFiles = [
      'LiberationSans-Bold.ttf',
      'LiberationSans-Regular.ttf',
      'JetBrainsMono-Bold.ttf',
      'JetBrainsMono-ExtraBold.ttf',
    ];
    const fontsDir = path.resolve(__dirname, 'assets', 'fonts');
    const loaded: Uint8Array[] = [];
    for (const fileName of fontFiles) {
      const fullPath = path.resolve(fontsDir, fileName);
      if (fs.existsSync(fullPath)) {
        loaded.push(new Uint8Array(fs.readFileSync(fullPath)));
      }
    }
    cachedFontBuffers = loaded;
  }
  return cachedFontBuffers;
}

async function renderSignalCardPngBuffer(input: {
  symbol?: string | null;
  side?: string | null;
  orderType?: string | null;
}): Promise<{ buffer: Buffer; fileName: string }> {
  const meta = getSignalCardMeta(input);
  const cacheKey = `${meta.cleanSymbol}|${meta.side}|${meta.orderType}`;
  const fileName = `${meta.cleanSymbol.toLowerCase()}-${meta.side.toLowerCase()}-${meta.orderType.toLowerCase()}.png`;

  const cached = signalCardPngCache.get(cacheKey);
  if (cached) {
    return { buffer: cached, fileName };
  }

  const fontBuffers = await ensureResvgInitialized();
  const svg = buildSignalCardSvg(input);
  const resvg = new Resvg(svg, {
    font: {
      fontBuffers,
      defaultFontFamily: 'Liberation Sans',
      sansSerifFamily: 'Liberation Sans',
      monospaceFamily: 'JetBrains Mono',
    },
  });
  const rendered = resvg.render();
  const pngBuffer = Buffer.from(rendered.asPng());
  rendered.free();
  resvg.free();

  if (signalCardPngCache.size >= 120) {
    const oldestKey = signalCardPngCache.keys().next().value;
    if (oldestKey) signalCardPngCache.delete(oldestKey);
  }
  signalCardPngCache.set(cacheKey, pngBuffer);
  return { buffer: pngBuffer, fileName };
}

async function renderOutcomeCardPngBuffer(input: {
  symbol?: string | null;
  side?: string | null;
  orderType?: string | null;
  status?: string | null;
  resultPips?: number;
  partialPips?: number;
  timeframe?: string | null;
}): Promise<{ buffer: Buffer; fileName: string }> {
  const meta = getSignalCardMeta(input);
  const status = String(input.status || 'CLOSED_WIN').toUpperCase();
  const tf = String(input.timeframe || '').trim().toUpperCase();
  const rPips =
    typeof input.resultPips === 'number' && Number.isFinite(input.resultPips)
      ? input.resultPips
      : 'none';
  const pPips =
    typeof input.partialPips === 'number' && Number.isFinite(input.partialPips)
      ? input.partialPips
      : 'none';
  const cacheKey = `outcome|${meta.cleanSymbol}|${meta.side}|${meta.orderType}|${status}|${rPips}|${pPips}|${tf}`;
  const fileName = `${meta.cleanSymbol.toLowerCase()}-${status.toLowerCase()}.png`;

  const cached = signalCardPngCache.get(cacheKey);
  if (cached) {
    return { buffer: cached, fileName };
  }

  const fontBuffers = await ensureResvgInitialized();
  const svg = buildOutcomeCardSvg(input);
  const resvg = new Resvg(svg, {
    font: {
      fontBuffers,
      defaultFontFamily: 'Liberation Sans',
      sansSerifFamily: 'Liberation Sans',
      monospaceFamily: 'JetBrains Mono',
    },
  });
  const rendered = resvg.render();
  const pngBuffer = Buffer.from(rendered.asPng());
  rendered.free();
  resvg.free();

  if (signalCardPngCache.size >= 120) {
    const oldestKey = signalCardPngCache.keys().next().value;
    if (oldestKey) signalCardPngCache.delete(oldestKey);
  }
  signalCardPngCache.set(cacheKey, pngBuffer);
  return { buffer: pngBuffer, fileName };
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/media-config-status', (_req, res) => {
    res.json({
      cloudinaryConfigured: Boolean(getCloudinaryCredentials()),
    });
  });

  app.get('/api/signal-card.png', async (req, res) => {
    try {
      const symbol =
        typeof req.query.symbol === 'string' ? req.query.symbol : 'XAU/USD';
      const side = typeof req.query.side === 'string' ? req.query.side : 'BUY';
      const orderType =
        typeof req.query.orderType === 'string' ? req.query.orderType : 'OFF';
      const { buffer } = await renderSignalCardPngBuffer({
        symbol,
        side,
        orderType,
      });
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to render signal card',
      });
    }
  });

  app.get('/api/outcome-card.png', async (req, res) => {
    try {
      const symbol =
        typeof req.query.symbol === 'string' ? req.query.symbol : 'XAU/USD';
      const side = typeof req.query.side === 'string' ? req.query.side : 'BUY';
      const orderType =
        typeof req.query.orderType === 'string' ? req.query.orderType : 'OFF';
      const status =
        typeof req.query.status === 'string' ? req.query.status : 'CLOSED_WIN';
      const timeframe =
        typeof req.query.timeframe === 'string' ? req.query.timeframe : '';
      const rawResult =
        typeof req.query.resultPips === 'string'
          ? Number(req.query.resultPips)
          : undefined;
      const rawPartial =
        typeof req.query.partialPips === 'string'
          ? Number(req.query.partialPips)
          : undefined;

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
      });
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to render outcome card',
      });
    }
  });

  app.get('/api/live-quotes', async (req, res) => {
    const rawSymbols =
      typeof req.query.symbols === 'string' ? req.query.symbols : '';
    const symbols = Array.from(
      new Set(
        rawSymbols
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter((s) => /^[A-Z0-9/_-]{2,20}$/.test(s))
      )
    ).slice(0, 25);

    if (symbols.length === 0) {
      res.json({ quotes: {}, fetchedAt: Date.now(), providerMode: 'none' });
      return;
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

    res.json({
      quotes,
      fetchedAt: Date.now(),
      providerMode: twelveKey ? 'twelvedata' : 'market_feed',
    });
  });

  type CalendarCurrency =
    | 'USD'
    | 'EUR'
    | 'GBP'
    | 'JPY'
    | 'AUD'
    | 'CAD'
    | 'CHF'
    | 'ALL';

  interface NormalizedCalendarEvent {
    id: string;
    currency: CalendarCurrency;
    impact: 'HIGH' | 'MEDIUM';
    title: string;
    scheduledAt: string;
    forecast?: string;
    previous?: string;
    actual?: string;
    actualTone?: 'BEAT' | 'MISS' | 'INLINE';
    reference?: string;
    pauseTrading: boolean;
    updatedAt: number;
    source: 'AUTO';
  }

  interface CachedCalendarPayload {
    events: NormalizedCalendarEvent[];
    syncedAt: number;
    provider: string;
  }

  const CALENDAR_CACHE_TTL_MS = 5 * 60_000;
  const CALENDAR_MIN_REFRESH_MS = 25_000;
  let calendarCache: { data: CachedCalendarPayload; expiresAt: number } | null =
    null;

  const FXEMPIRE_COUNTRY_TO_CURRENCY: Record<string, CalendarCurrency> = {
    'united-states': 'USD',
    'euro-area': 'EUR',
    germany: 'EUR',
    france: 'EUR',
    italy: 'EUR',
    spain: 'EUR',
    'united-kingdom': 'GBP',
    japan: 'JPY',
    australia: 'AUD',
    canada: 'CAD',
    switzerland: 'CHF',
  };

  function stripXmlTags(raw: string): string {
    return raw
      .replace(/^<!\[CDATA\[/, '')
      .replace(/\]\]>$/, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .trim();
  }

  function parseFfXmlDateUtc(dateStr: string, timeStr: string): string | null {
    // FairEconomy XML outputs MM-DD-YYYY and e.g. "8:30am" in US Eastern (-05:00)
    const mDate = dateStr.match(/^(\d{2})-(\d{2})-(\d{4})$/);
    if (!mDate) return null;
    const [, mm, dd, yyyy] = mDate;
    let hours = 0;
    let minutes = 0;
    const mTime = timeStr.toLowerCase().match(/^(\d{1,2}):(\d{2})(am|pm)$/);
    if (mTime) {
      hours = Number(mTime[1]) % 12;
      if (mTime[3] === 'pm') hours += 12;
      minutes = Number(mTime[2]);
    }
    const hh = String(hours).padStart(2, '0');
    const min = String(minutes).padStart(2, '0');
    const iso = `${yyyy}-${mm}-${dd}T${hh}:${min}:00-05:00`;
    const parsed = new Date(iso);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }

  async function fetchFxEmpireCalendar(): Promise<NormalizedCalendarEvent[]> {
    const now = new Date();
    const from = new Date(now.getTime() - 24 * 3600_000)
      .toISOString()
      .slice(0, 10);
    const to = new Date(now.getTime() + 7 * 24 * 3600_000)
      .toISOString()
      .slice(0, 10);
    const countries =
      'united-states,euro-area,united-kingdom,japan,australia,canada,switzerland';

    const collected: NormalizedCalendarEvent[] = [];
    const seenIds = new Set<string>();
    const syncTs = Date.now();

    for (let page = 1; page <= 2; page++) {
      const url = `https://www.fxempire.com/api/v1/en/economic-calendar?dateFrom=${from}&dateTo=${to}&country=${countries}&impact=3,2&page=${page}`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(5500),
      });
      if (!resp.ok) break;
      const json = (await resp.json()) as {
        calendar?: Array<{
          events?: Array<{
            id?: number | string;
            date?: string;
            name?: string;
            impact?: number;
            country?: string;
            forecast?: string | null;
            previous?: string | null;
            actual?: string | null;
            reference?: string | null;
            color?: string | null;
          }>;
        }>;
        last?: boolean;
      };

      const days = Array.isArray(json.calendar) ? json.calendar : [];
      for (const day of days) {
        const events = Array.isArray(day.events) ? day.events : [];
        for (const ev of events) {
          const currency =
            FXEMPIRE_COUNTRY_TO_CURRENCY[
              String(ev.country || '').toLowerCase()
            ];
          if (!currency) continue;
          const impact: 'HIGH' | 'MEDIUM' | null =
            ev.impact === 3 ? 'HIGH' : ev.impact === 2 ? 'MEDIUM' : null;
          if (!impact) continue;

          const title = cleanStr(ev.name, 120);
          if (title.length < 3) continue;

          const dt = new Date(String(ev.date || ''));
          if (Number.isNaN(dt.getTime())) continue;

          const rawId = String(ev.id ?? `${currency}_${dt.getTime()}_${title}`)
            .replace(/[^a-zA-Z0-9_-]/g, '')
            .slice(0, 48);
          const id = `auto_${rawId || dt.getTime()}`;
          if (seenIds.has(id)) continue;
          seenIds.add(id);

          const forecast = cleanStr(ev.forecast, 32);
          const previous = cleanStr(ev.previous, 32);
          const actual = cleanStr(ev.actual, 32);
          const reference = cleanStr(ev.reference, 24);
          let actualTone: 'BEAT' | 'MISS' | 'INLINE' | undefined;
          if (actual) {
            if (ev.color === 'above') actualTone = 'BEAT';
            else if (ev.color === 'below') actualTone = 'MISS';
            else actualTone = 'INLINE';
          }

          collected.push({
            id,
            currency,
            impact,
            title,
            scheduledAt: dt.toISOString(),
            ...(forecast ? { forecast } : {}),
            ...(previous ? { previous } : {}),
            ...(actual ? { actual, actualTone } : {}),
            ...(reference ? { reference } : {}),
            pauseTrading: false,
            updatedAt: syncTs,
            source: 'AUTO',
          });
        }
      }

      if (json.last) break;
    }

    return collected.sort((a, b) =>
      a.scheduledAt.localeCompare(b.scheduledAt)
    );
  }

  async function fetchFairEconomyFallbackCalendar(): Promise<
    NormalizedCalendarEvent[]
  > {
    const resp = await fetch(
      'https://nfs.faireconomy.media/ff_calendar_thisweek.xml',
      {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(5500),
      }
    );
    if (!resp.ok) return [];
    const xml = await resp.text();
    const eventBlocks = xml.match(/<event>[\s\S]*?<\/event>/g) || [];
    const allowedCurrencies = new Set<CalendarCurrency>([
      'USD',
      'EUR',
      'GBP',
      'JPY',
      'AUD',
      'CAD',
      'CHF',
      'ALL',
    ]);
    const syncTs = Date.now();
    const out: NormalizedCalendarEvent[] = [];

    for (let i = 0; i < eventBlocks.length; i++) {
      const block = eventBlocks[i];
      const readTag = (tag: string): string => {
        const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'i'));
        return m ? stripXmlTags(m[1]) : '';
      };
      const rawCountry = readTag('country').toUpperCase();
      const currency = (rawCountry === 'ALL' ? 'ALL' : rawCountry) as CalendarCurrency;
      if (!allowedCurrencies.has(currency)) continue;

      const rawImpact = readTag('impact').toUpperCase();
      if (rawImpact !== 'HIGH' && rawImpact !== 'MEDIUM') continue;

      const title = cleanStr(readTag('title'), 120);
      if (title.length < 3) continue;

      const iso = parseFfXmlDateUtc(readTag('date'), readTag('time'));
      if (!iso) continue;

      const forecast = cleanStr(readTag('forecast'), 32);
      const previous = cleanStr(readTag('previous'), 32);
      const slug = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 28);
      const id = `auto_ff_${currency.toLowerCase()}_${new Date(iso).getTime()}_${slug || i}`;

      out.push({
        id,
        currency,
        impact: rawImpact as 'HIGH' | 'MEDIUM',
        title,
        scheduledAt: iso,
        ...(forecast ? { forecast } : {}),
        ...(previous ? { previous } : {}),
        pauseTrading: false,
        updatedAt: syncTs,
        source: 'AUTO',
      });
    }

    return out.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  }

  app.get('/api/economic-calendar', async (req, res) => {
    const now = Date.now();
    const forceRefresh = req.query.refresh === '1';

    if (
      calendarCache &&
      (!forceRefresh || now - calendarCache.data.syncedAt < CALENDAR_MIN_REFRESH_MS) &&
      now < calendarCache.expiresAt
    ) {
      res.json({ ...calendarCache.data, cached: true });
      return;
    }

    try {
      let events = await fetchFxEmpireCalendar();
      let provider = 'FXEmpire Macro Feed';

      if (events.length === 0) {
        events = await fetchFairEconomyFallbackCalendar();
        provider = 'ForexFactory Weekly Feed';
      }

      if (events.length > 0) {
        const payload: CachedCalendarPayload = {
          events,
          syncedAt: Date.now(),
          provider,
        };
        calendarCache = {
          data: payload,
          expiresAt: Date.now() + CALENDAR_CACHE_TTL_MS,
        };
        res.json({ ...payload, cached: false });
        return;
      }

      if (calendarCache) {
        res.json({ ...calendarCache.data, cached: true });
        return;
      }

      res.json({
        events: [],
        syncedAt: Date.now(),
        provider: 'Unavailable',
        cached: false,
      });
    } catch {
      if (calendarCache) {
        res.json({ ...calendarCache.data, cached: true });
        return;
      }
      res.status(502).json({
        error: 'Failed to sync upstream economic calendar.',
        events: [],
        syncedAt: Date.now(),
        provider: 'Unavailable',
      });
    }
  });

  app.post('/api/cloudinary/sign', requireVerifiedUserAuth, (req: AuthedRequest, res) => {
    const creds = getCloudinaryCredentials();
    if (!creds) {
      res.status(503).json({
        error: 'CLOUDINARY_NOT_CONFIGURED',
      });
      return;
    }

    const body = (req.body || {}) as { purpose?: unknown };
    const rawPurpose = cleanStr(body.purpose, 24);
    const allowedPurposes = ['chat', 'trade-before', 'trade-after', 'desk-post'];
    const purpose = allowedPurposes.includes(rawPurpose) ? rawPurpose : 'chat';

    const user = req.firebaseUser;
    if (!user) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }

    if (purpose !== 'chat' && user.email !== OWNER_EMAIL) {
      res.status(403).json({ error: 'FORBIDDEN: Owner authority required for desk charts.' });
      return;
    }

    const safeUid = user.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'trader';
    const folder =
      purpose === 'chat'
        ? `fbm-forex/chat-screenshots/${safeUid}`
        : purpose === 'trade-before'
        ? 'fbm-forex/trade-charts/before'
        : purpose === 'trade-after'
        ? 'fbm-forex/trade-charts/after'
        : 'fbm-forex/desk-posts';

    const timestamp = Math.floor(Date.now() / 1000);
    const paramsToSign = `folder=${folder}&timestamp=${timestamp}${creds.apiSecret}`;
    const signature = crypto
      .createHash('sha1')
      .update(paramsToSign)
      .digest('hex');

    res.json({
      cloudName: creds.cloudName,
      apiKey: creds.apiKey,
      timestamp,
      folder,
      signature,
    });
  });

  interface TelegramSingleChatStats {
    memberCount: number | null;
    title?: string;
    username?: string;
    numericChatId?: string;
    error?: string;
  }

  interface TelegramStatsSnapshot {
    fetchedAt: number;
    free: TelegramSingleChatStats;
    vip: TelegramSingleChatStats;
  }

  const TELEGRAM_STATS_CACHE_TTL_MS = 45_000;
  let telegramStatsCache: TelegramStatsSnapshot | null = null;
  let freeNumericChatId: string | null =
    process.env.TELEGRAM_CHAT_ID?.trim() && /^-?\d+$/.test(process.env.TELEGRAM_CHAT_ID.trim())
      ? process.env.TELEGRAM_CHAT_ID.trim()
      : null;
  let vipNumericChatId: string | null =
    process.env.TELEGRAM_VIP_CHAT_ID?.trim() && /^-?\d+$/.test(process.env.TELEGRAM_VIP_CHAT_ID.trim())
      ? process.env.TELEGRAM_VIP_CHAT_ID.trim()
      : null;

  interface TelegramStoredReaction {
    totalCount: number;
    byEmoji: Record<string, number>;
    userReactions?: Record<string, string[]>;
    updatedAt: number;
  }

  interface TelegramReactionUpdatePayload {
    update_id?: number;
    message_reaction_count?: {
      chat?: { id?: number | string };
      message_id?: number;
      reactions?: Array<{
        type?: { type?: string; emoji?: string; custom_emoji_id?: string };
        total_count?: number;
      }>;
    };
    message_reaction?: {
      chat?: { id?: number | string };
      message_id?: number;
      user?: { id?: number | string };
      actor_chat?: { id?: number | string };
      new_reaction?: Array<{ type?: string; emoji?: string; custom_emoji_id?: string }>;
    };
  }

  const TELEGRAM_REACTIONS_CACHE_PATH = path.join(
    os.tmpdir(),
    'fbm_tg_reactions_cache.json'
  );
  const telegramReactionsStore = new Map<string, TelegramStoredReaction>();
  try {
    if (fs.existsSync(TELEGRAM_REACTIONS_CACHE_PATH)) {
      const parsed = JSON.parse(
        fs.readFileSync(TELEGRAM_REACTIONS_CACHE_PATH, 'utf8')
      ) as Record<string, TelegramStoredReaction>;
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (v && typeof v.totalCount === 'number' && v.byEmoji) {
            telegramReactionsStore.set(k, v);
          }
        }
      }
    }
  } catch {
    // Ignore non-fatal cache load error
  }

  const persistTelegramReactionsCache = () => {
    try {
      const obj: Record<string, TelegramStoredReaction> = {};
      for (const [k, v] of telegramReactionsStore.entries()) {
        obj[k] = v;
      }
      fs.writeFileSync(TELEGRAM_REACTIONS_CACHE_PATH, JSON.stringify(obj), 'utf8');
    } catch {
      // Ignore non-fatal cache write error
    }
  };

  let telegramReactionUpdateOffset = 0;
  let telegramReactionLastPolledAt = 0;
  let telegramReactionPollError: string | null = null;
  let telegramReactionMode: 'polling' | 'webhook' | 'unconfigured' | 'conflict' =
    process.env.TELEGRAM_BOT_TOKEN?.trim() ? 'polling' : 'unconfigured';
  let telegramReactionWebhookCheckedAt = 0;
  let telegramReactionWebhookActive = false;
  let telegramReactionPollInFlight: Promise<void> | null = null;

  const reactionTypeLabel = (
    rt: { type?: string; emoji?: string; custom_emoji_id?: string } | undefined
  ): string => {
    if (!rt) return '👍';
    if (rt.type === 'emoji' && typeof rt.emoji === 'string' && rt.emoji) {
      return rt.emoji;
    }
    if (rt.type === 'paid') return '⭐';
    return '✨';
  };

  const applyTelegramReactionUpdate = (update: TelegramReactionUpdatePayload) => {
    let changed = false;
    const countEv = update.message_reaction_count;
    if (
      countEv &&
      countEv.chat?.id !== undefined &&
      typeof countEv.message_id === 'number'
    ) {
      const key = `${String(countEv.chat.id)}:${Math.trunc(countEv.message_id)}`;
      const byEmoji: Record<string, number> = {};
      let totalCount = 0;
      const list = Array.isArray(countEv.reactions) ? countEv.reactions : [];
      for (const item of list) {
        const count =
          typeof item?.total_count === 'number' && item.total_count > 0
            ? Math.trunc(item.total_count)
            : 0;
        if (count <= 0) continue;
        const emoji = reactionTypeLabel(item.type);
        byEmoji[emoji] = (byEmoji[emoji] ?? 0) + count;
        totalCount += count;
      }
      const prev = telegramReactionsStore.get(key);
      telegramReactionsStore.set(key, {
        totalCount,
        byEmoji,
        userReactions: prev?.userReactions,
        updatedAt: Date.now(),
      });
      changed = true;
    }

    const userEv = update.message_reaction;
    if (
      userEv &&
      userEv.chat?.id !== undefined &&
      typeof userEv.message_id === 'number'
    ) {
      const key = `${String(userEv.chat.id)}:${Math.trunc(userEv.message_id)}`;
      const actorId =
        userEv.actor_chat?.id !== undefined
          ? `chat:${String(userEv.actor_chat.id)}`
          : userEv.user?.id !== undefined
          ? `user:${String(userEv.user.id)}`
          : 'anon';
      const existing = telegramReactionsStore.get(key) ?? {
        totalCount: 0,
        byEmoji: {},
        userReactions: {},
        updatedAt: Date.now(),
      };
      const userMap: Record<string, string[]> = { ...(existing.userReactions ?? {}) };
      const emojis = (Array.isArray(userEv.new_reaction) ? userEv.new_reaction : []).map(
        (r) => reactionTypeLabel(r)
      );
      if (emojis.length > 0) {
        userMap[actorId] = emojis;
      } else {
        delete userMap[actorId];
      }
      const byEmoji: Record<string, number> = {};
      let totalCount = 0;
      for (const arr of Object.values(userMap)) {
        for (const em of arr) {
          byEmoji[em] = (byEmoji[em] ?? 0) + 1;
          totalCount += 1;
        }
      }
      telegramReactionsStore.set(key, {
        totalCount,
        byEmoji,
        userReactions: userMap,
        updatedAt: Date.now(),
      });
      changed = true;
    }
    if (changed) {
      persistTelegramReactionsCache();
    }
  };

  const fetchSingleTelegramChatStats = async (
    tgToken: string,
    chatId: string
  ): Promise<TelegramSingleChatStats> => {
    if (!tgToken || !chatId) {
      return { memberCount: null };
    }
    const base = `https://api.telegram.org/bot${encodeURIComponent(tgToken)}`;
    const encodedChat = encodeURIComponent(chatId);
    try {
      const [countRes, chatRes] = await Promise.all([
        fetch(`${base}/getChatMemberCount?chat_id=${encodedChat}`),
        fetch(`${base}/getChat?chat_id=${encodedChat}`),
      ]);
      let memberCount: number | null = null;
      let error: string | undefined;
      if (countRes.ok) {
        const countJson = (await countRes.json()) as {
          ok?: boolean;
          result?: number;
          description?: string;
        };
        if (countJson.ok && typeof countJson.result === 'number') {
          memberCount = countJson.result;
        } else if (countJson.description) {
          error = String(countJson.description).slice(0, 140);
        }
      } else {
        try {
          const errJson = (await countRes.json()) as { description?: string };
          error = String(
            errJson.description || `Telegram HTTP ${countRes.status}`
          ).slice(0, 140);
        } catch {
          error = `Telegram HTTP ${countRes.status}`;
        }
      }

      let title: string | undefined;
      let username: string | undefined;
      let numericChatId: string | undefined;
      if (chatRes.ok) {
        const chatJson = (await chatRes.json()) as {
          ok?: boolean;
          result?: { id?: number | string; title?: string; username?: string };
        };
        if (chatJson.ok && chatJson.result) {
          if (chatJson.result.id !== undefined) {
            numericChatId = String(chatJson.result.id);
          }
          if (typeof chatJson.result.title === 'string' && chatJson.result.title.trim()) {
            title = chatJson.result.title.trim().slice(0, 80);
          }
          if (typeof chatJson.result.username === 'string' && chatJson.result.username.trim()) {
            username = `@${chatJson.result.username.trim().replace(/^@/, '')}`;
          }
        }
      }

      return { memberCount, title, username, numericChatId, error };
    } catch (err) {
      return {
        memberCount: null,
        error:
          err instanceof Error
            ? err.message.slice(0, 140)
            : 'Unable to query Telegram stats',
      };
    }
  };

  const getTelegramStatsSnapshot = async (
    forceRefresh = false
  ): Promise<TelegramStatsSnapshot> => {
    const now = Date.now();
    if (
      !forceRefresh &&
      telegramStatsCache &&
      now - telegramStatsCache.fetchedAt < TELEGRAM_STATS_CACHE_TTL_MS
    ) {
      return telegramStatsCache;
    }

    const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
    const tgChatId = process.env.TELEGRAM_CHAT_ID?.trim() || '';
    const tgVipChatId = process.env.TELEGRAM_VIP_CHAT_ID?.trim() || '';

    const [free, vip] = await Promise.all([
      fetchSingleTelegramChatStats(tgToken, tgChatId),
      fetchSingleTelegramChatStats(tgToken, tgVipChatId),
    ]);

    if (free.numericChatId) freeNumericChatId = free.numericChatId;
    if (vip.numericChatId) vipNumericChatId = vip.numericChatId;

    const snapshot: TelegramStatsSnapshot = {
      fetchedAt: now,
      free,
      vip,
    };
    telegramStatsCache = snapshot;
    return snapshot;
  };

  const pollTelegramReactions = async (force = false): Promise<void> => {
    const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
    if (!tgToken) {
      telegramReactionMode = 'unconfigured';
      return;
    }
    const now = Date.now();
    if (!force && now - telegramReactionLastPolledAt < 12_000) {
      return;
    }
    if (telegramReactionPollInFlight) {
      return telegramReactionPollInFlight;
    }

    const run = async () => {
      const base = `https://api.telegram.org/bot${encodeURIComponent(tgToken)}`;
      try {
        if (force || Date.now() - telegramReactionWebhookCheckedAt > 300_000) {
          telegramReactionWebhookCheckedAt = Date.now();
          const whRes = await fetch(`${base}/getWebhookInfo`);
          if (whRes.ok) {
            const whJson = (await whRes.json()) as {
              ok?: boolean;
              result?: { url?: string };
            };
            const hasWh = Boolean(whJson.ok && whJson.result?.url?.trim());
            telegramReactionWebhookActive = hasWh;
            if (hasWh) {
              telegramReactionMode = 'webhook';
              telegramReactionLastPolledAt = Date.now();
              telegramReactionPollError = null;
              return;
            }
          }
        } else if (telegramReactionWebhookActive) {
          telegramReactionMode = 'webhook';
          telegramReactionLastPolledAt = Date.now();
          return;
        }

        const updatesRes = await fetch(`${base}/getUpdates`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            offset: telegramReactionUpdateOffset,
            limit: 100,
            timeout: 0,
            allowed_updates: ['message_reaction_count', 'message_reaction'],
          }),
        });

        telegramReactionLastPolledAt = Date.now();
        if (updatesRes.status === 409) {
          telegramReactionMode = 'conflict';
          telegramReactionWebhookActive = true;
          telegramReactionPollError =
            'Telegram webhook active on bot; polling paused.';
          return;
        }
        if (!updatesRes.ok) {
          telegramReactionPollError = `Telegram HTTP ${updatesRes.status}`;
          return;
        }
        const updatesJson = (await updatesRes.json()) as {
          ok?: boolean;
          description?: string;
          result?: TelegramReactionUpdatePayload[];
        };
        if (!updatesJson.ok || !Array.isArray(updatesJson.result)) {
          telegramReactionPollError = updatesJson.description
            ? String(updatesJson.description).slice(0, 140)
            : 'Unable to fetch Telegram reaction updates';
          return;
        }

        telegramReactionMode = 'polling';
        telegramReactionPollError = null;
        let maxUpdateId = telegramReactionUpdateOffset - 1;
        for (const upd of updatesJson.result) {
          if (typeof upd.update_id === 'number' && upd.update_id > maxUpdateId) {
            maxUpdateId = upd.update_id;
          }
          applyTelegramReactionUpdate(upd);
        }
        if (maxUpdateId >= telegramReactionUpdateOffset) {
          telegramReactionUpdateOffset = maxUpdateId + 1;
        }
      } catch (err) {
        telegramReactionLastPolledAt = Date.now();
        telegramReactionPollError =
          err instanceof Error
            ? err.message.slice(0, 140)
            : 'Network error polling Telegram reactions';
      }
    };

    telegramReactionPollInFlight = run().finally(() => {
      telegramReactionPollInFlight = null;
    });
    return telegramReactionPollInFlight;
  };

  app.post('/api/telegram-webhook', (req, res) => {
    const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
    if (expectedSecret) {
      const provided = req.headers['x-telegram-bot-api-secret-token'];
      if (provided !== expectedSecret) {
        res.status(401).json({ error: 'Invalid webhook secret token' });
        return;
      }
    }
    const body = req.body as TelegramReactionUpdatePayload | undefined;
    if (body && typeof body === 'object') {
      applyTelegramReactionUpdate(body);
      telegramReactionMode = 'webhook';
      telegramReactionWebhookActive = true;
      telegramReactionLastPolledAt = Date.now();
    }
    res.json({ ok: true });
  });

  app.get('/api/telegram-reactions', async (req, res) => {
    const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
    const tgChatId = process.env.TELEGRAM_CHAT_ID?.trim() || '';
    const tgVipChatId = process.env.TELEGRAM_VIP_CHAT_ID?.trim() || '';
    if (!tgToken || (!tgChatId && !tgVipChatId)) {
      res.json({
        ok: true,
        configured: false,
        mode: 'unconfigured',
        lastPolledAt: 0,
        error: null,
        reactionsByRef: {},
      });
      return;
    }

    const force = req.query.refresh === '1';
    if ((tgChatId && !freeNumericChatId) || (tgVipChatId && !vipNumericChatId)) {
      await getTelegramStatsSnapshot(false);
    }
    if (force || Date.now() - telegramReactionLastPolledAt > 18_000) {
      await pollTelegramReactions(force);
    }

    const reactionsByRef: Record<
      string,
      {
        totalCount: number;
        summary: string;
        breakdown: Array<{ emoji: string; count: number }>;
      }
    > = {};

    for (const [storeKey, entry] of telegramReactionsStore.entries()) {
      const sepIdx = storeKey.lastIndexOf(':');
      if (sepIdx <= 0) continue;
      const chatIdStr = storeKey.slice(0, sepIdx);
      const msgIdStr = storeKey.slice(sepIdx + 1);
      if (!/^\d+$/.test(msgIdStr)) continue;

      let refKey: string | null = null;
      if (
        (freeNumericChatId && chatIdStr === freeNumericChatId) ||
        (tgChatId && chatIdStr === tgChatId)
      ) {
        refKey = `free:${msgIdStr}`;
      } else if (
        (vipNumericChatId && chatIdStr === vipNumericChatId) ||
        (tgVipChatId && chatIdStr === tgVipChatId)
      ) {
        refKey = `vip:${msgIdStr}`;
      }
      if (!refKey) continue;

      const breakdown = Object.entries(entry.byEmoji)
        .filter(([, count]) => count > 0)
        .sort((a, b) => b[1] - a[1])
        .map(([emoji, count]) => ({ emoji, count }));
      const summary = breakdown
        .slice(0, 4)
        .map((b) => `${b.emoji} ${b.count}`)
        .join(' · ')
        .slice(0, 120);

      reactionsByRef[refKey] = {
        totalCount: entry.totalCount,
        summary,
        breakdown,
      };
    }

    res.json({
      ok: true,
      configured: true,
      mode: telegramReactionMode,
      lastPolledAt: telegramReactionLastPolledAt,
      error: telegramReactionPollError,
      reactionsByRef,
    });
  });

  app.get('/api/telegram-stats', async (req, res) => {
    const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
    const tgChatId = process.env.TELEGRAM_CHAT_ID?.trim();
    const freeConfigured = Boolean(tgToken && tgChatId);
    if (!freeConfigured) {
      res.json({
        freeConfigured: false,
        freeMemberCount: null,
        updatedAt: Date.now(),
      });
      return;
    }

    const force = req.query.refresh === '1';
    const snapshot = await getTelegramStatsSnapshot(force);
    res.json({
      freeConfigured: true,
      freeMemberCount: snapshot.free.memberCount,
      freeTitle: snapshot.free.title ?? null,
      freeUsername: snapshot.free.username ?? null,
      updatedAt: snapshot.fetchedAt,
    });
  });

  app.get('/api/alert-config-status', requireOwnerAuth, async (req, res) => {
    const telegramConfigured = Boolean(
      process.env.TELEGRAM_BOT_TOKEN?.trim() && process.env.TELEGRAM_CHAT_ID?.trim()
    );
    const vipTelegramConfigured = Boolean(
      process.env.TELEGRAM_BOT_TOKEN?.trim() &&
        process.env.TELEGRAM_VIP_CHAT_ID?.trim()
    );
    const emailEnabled = process.env.ENABLE_EMAIL_ALERTS === 'true';
    const emailConfigured =
      emailEnabled &&
      Boolean(
        process.env.RESEND_API_KEY?.trim() && process.env.ALERT_FROM_EMAIL?.trim()
      );
    const cloudinaryConfigured = Boolean(getCloudinaryCredentials());

    const force = req.query.refresh === '1';
    const stats =
      telegramConfigured || vipTelegramConfigured
        ? await getTelegramStatsSnapshot(force)
        : null;

    res.json({
      telegramConfigured,
      vipTelegramConfigured,
      emailConfigured,
      cloudinaryConfigured,
      freeMemberCount: stats?.free.memberCount ?? null,
      freeChatTitle: stats?.free.title ?? null,
      freeStatsError: stats?.free.error ?? null,
      vipMemberCount: stats?.vip.memberCount ?? null,
      vipChatTitle: stats?.vip.title ?? null,
      vipStatsError: stats?.vip.error ?? null,
      statsUpdatedAt: stats?.fetchedAt ?? null,
    });
  });

  app.post('/api/dispatch-alerts', requireOwnerAuth, async (req: AuthedRequest, res) => {
    const body = (req.body || {}) as DispatchPayload;
    const isTest = body.isTest === true || body.alertType === 'TEST';
    const rawTarget = cleanStr(body.targetChannel, 16).toUpperCase();
    const targetChannel: 'AUTO' | 'VIP_ONLY' | 'FREE_ONLY' | 'BOTH' =
      rawTarget === 'VIP_ONLY' ||
      rawTarget === 'FREE_ONLY' ||
      rawTarget === 'BOTH'
        ? rawTarget
        : 'AUTO';
    const rawAlertType = cleanStr(body.alertType, 20) || (isTest ? 'TEST' : 'TRADE');
    const alertType = [
      'TRADE',
      'DESK_POST',
      'LIVE_CHAT',
      'MACRO_EVENT',
      'RECAP',
      'CAMPAIGN',
      'TEST',
    ].includes(rawAlertType)
      ? rawAlertType
      : 'TRADE';

    const baseSiteUrl = resolvePublicSiteUrl(req, body.siteUrl);
    const rawSessionId = cleanStr(body.sessionId, 128);
    const validSessionId = /^[a-zA-Z0-9_-]{1,128}$/.test(rawSessionId)
      ? rawSessionId
      : '';
    const liveChatUrl = baseSiteUrl
      ? validSessionId
        ? `${baseSiteUrl}/?session=${encodeURIComponent(validSessionId)}#live-chat`
        : `${baseSiteUrl}/#live-chat`
      : '';
    const tradesUrl = baseSiteUrl ? `${baseSiteUrl}/#trades` : '';

    let headline = '';
    let plainText = '';
    let htmlText = '';
    let vipHtmlText = '';
    let replyMarkup:
      | { inline_keyboard: Array<Array<{ text: string; url: string }>> }
      | undefined;
    let tradePhotoSource:
      | { kind: 'local'; filePath: string; fileName: string; mimeType: string }
      | { kind: 'buffer'; buffer: Buffer; fileName: string; mimeType: string }
      | { kind: 'remote'; url: string }
      | null = null;
    let isVipTradeAlert = false;
    let vipPublicTeaserHtml = '';
    let vipPublicTeaserMarkup:
      | { inline_keyboard: Array<Array<{ text: string; url: string }>> }
      | undefined;
    let skipPublicTeaser = false;

    if (alertType === 'TEST') {
      headline = 'Telegram connection test alert';
      const utcTime = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
      const ownerEmail = req.ownerUser?.email ?? OWNER_EMAIL;
      const links = buildTelegramLinksBlock({
        tradesUrl,
        liveChatUrl,
        primaryPromptHtml: liveChatUrl.startsWith('https://')
          ? `👉 <a href="${escapeHtml(liveChatUrl)}">Open fbm forex &amp; Live Q&amp;A</a>`
          : 'Open fbm forex & Live Q&A:',
        primaryPromptPlain: 'Open fbm forex & Live Q&A:',
      });

      htmlText = [
        '✅ <b>FBM FOREX — TELEGRAM ALERTS CONNECTED</b>',
        'Your automated Telegram channel pipeline is active. New trade setups, level updates, market outlook, and live Q&amp;A invitations will be delivered here with clear formatting and direct links.',
        `• <b>Verified Owner:</b> ${escapeHtml(ownerEmail)}\n• <b>Sent:</b> ${escapeHtml(utcTime)}`,
        links.html,
      ]
        .filter(Boolean)
        .join('\n\n');

      plainText = [
        'FBM FOREX — TELEGRAM ALERTS CONNECTED',
        'Your automated Telegram channel pipeline is active. New trade setups, level updates, market outlook, and live Q&A invitations will be delivered here.',
        `Verified Owner: ${ownerEmail}\nSent: ${utcTime}`,
        links.plain,
      ]
        .filter(Boolean)
        .join('\n\n');

      if (liveChatUrl.startsWith('https://')) {
        replyMarkup = {
          inline_keyboard: [
            [{ text: '🚀 Open fbm forex & Live Q&A', url: liveChatUrl }],
          ],
        };
      }
    } else if (alertType === 'DESK_POST') {
      const symbol = cleanStr(body.symbol, 20) || 'MARKET';
      const timeframe = cleanStr(body.timeframe, 10);
      const bias = cleanStr(body.bias, 16) || 'Neutral';
      const postHeadline = cleanStr(body.headline, 140);
      const postBody = cleanStr(body.body, 1000);
      if (postHeadline.length < 3 || postBody.length < 3) {
        res.status(400).json({ error: 'Valid headline and outlook notes are required.' });
        return;
      }
      headline = `Market Outlook (${symbol}${timeframe ? ` · ${timeframe}` : ''} · ${bias}): ${postHeadline}`.slice(0, 160);
      const links = buildTelegramLinksBlock({
        tradesUrl,
        liveChatUrl,
        primaryPromptHtml: liveChatUrl.startsWith('https://')
          ? `💬 Have questions on this market outlook? <a href="${escapeHtml(liveChatUrl)}">Join the Live Q&amp;A &amp; discussion</a> on our website.`
          : 'Have questions on this market outlook? Join the Live Q&A & discussion on our website.',
        primaryPromptPlain:
          'Have questions on this market outlook? Join the Live Q&A & discussion on our website.',
      });

      htmlText = [
        '📝 <b>FBM FOREX — MARKET OUTLOOK</b>',
        `<b>Pair:</b> ${escapeHtml(symbol)}${timeframe ? `   •   <b>Timeframe:</b> ${escapeHtml(timeframe)}` : ''}   •   <b>Bias:</b> ${escapeHtml(bias)}`,
        `<b>${escapeHtml(postHeadline)}</b>\n${escapeHtml(postBody)}`,
        links.html,
      ]
        .filter(Boolean)
        .join('\n\n');

      plainText = [
        'FBM FOREX — MARKET OUTLOOK',
        `Pair: ${symbol}${timeframe ? ` | Timeframe: ${timeframe}` : ''} | Bias: ${bias}`,
        `${postHeadline}\n${postBody}`,
        links.plain,
      ]
        .filter(Boolean)
        .join('\n\n');

      if (tradesUrl.startsWith('https://') && liveChatUrl.startsWith('https://')) {
        replyMarkup = {
          inline_keyboard: [
            [
              { text: '📈 Open Website', url: tradesUrl },
              { text: '💬 Join Live Q&A', url: liveChatUrl },
            ],
          ],
        };
      }

      const imageUrl = cleanStr(body.imageUrl, 500);
      if (/^https:\/\/[^\s]+$/i.test(imageUrl)) {
        tradePhotoSource = { kind: 'remote', url: imageUrl };
      }
    } else if (alertType === 'LIVE_CHAT') {
      const title = cleanStr(body.title, 100);
      const topic = cleanStr(body.topic, 300);
      const chatEvent = cleanStr(body.chatEvent, 16) || 'STARTED';
      const durationMinutes =
        typeof body.durationMinutes === 'number' && Number.isFinite(body.durationMinutes)
          ? Math.max(1, Math.round(body.durationMinutes))
          : 20;
      const extraMinutes =
        typeof body.extraMinutes === 'number' && Number.isFinite(body.extraMinutes)
          ? Math.max(1, Math.round(body.extraMinutes))
          : 10;

      if (!title) {
        res.status(400).json({ error: 'Live Q&A title is required.' });
        return;
      }

      if (chatEvent === 'EXTENDED') {
        headline = `Live Q&A Extended (+${extraMinutes}m): ${title}`.slice(0, 160);
        const links = buildTelegramLinksBlock({
          tradesUrl,
          liveChatUrl,
          primaryPromptHtml: liveChatUrl.startsWith('https://')
            ? `Still have a question or chart screenshot to share?\n👉 <a href="${escapeHtml(liveChatUrl)}">Join the Live Q&amp;A &amp; Discussion</a>`
            : 'Still have a question or chart screenshot to share? Join the Live Q&A & Discussion:',
          primaryPromptPlain:
            'Still have a question or chart screenshot to share? Join the Live Q&A & Discussion:',
        });

        htmlText = [
          `⏳ <b>FBM FOREX — LIVE Q&amp;A EXTENDED (+${extraMinutes} MIN)</b>`,
          `We have extended the current live Q&amp;A session by <b>${extraMinutes} more minutes</b> so more traders can join the discussion.`,
          [
            `• <b>Session:</b> ${escapeHtml(title)}`,
            topic ? `• <b>Focus:</b> ${escapeHtml(topic)}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          links.html,
        ]
          .filter(Boolean)
          .join('\n\n');

        plainText = [
          `FBM FOREX — LIVE Q&A EXTENDED (+${extraMinutes} MIN)`,
          `We have extended the current live Q&A session by ${extraMinutes} more minutes so more traders can join the discussion.`,
          [`Session: ${title}`, topic ? `Focus: ${topic}` : ''].filter(Boolean).join('\n'),
          links.plain,
        ]
          .filter(Boolean)
          .join('\n\n');
      } else {
        headline = `Live Q&A Open (${durationMinutes}m): ${title}`.slice(0, 160);
        const links = buildTelegramLinksBlock({
          tradesUrl,
          liveChatUrl,
          primaryPromptHtml: liveChatUrl.startsWith('https://')
            ? `Tap below to enter the chat room, ask your questions, or upload a chart screenshot:\n👉 <a href="${escapeHtml(liveChatUrl)}">Join Live Q&amp;A &amp; Discussion</a>`
            : 'Tap below to enter the chat room, ask your questions, or upload a chart screenshot:',
          primaryPromptPlain:
            'Tap below to enter the chat room, ask your questions, or upload a chart screenshot:',
        });

        htmlText = [
          '🔴 <b>FBM FOREX — LIVE Q&amp;A IS NOW OPEN</b>',
          `We are live on the website right now for the next <b>${durationMinutes} minutes</b> answering your trading questions and reviewing market setups together.`,
          [
            `• <b>Session:</b> ${escapeHtml(title)}`,
            topic ? `• <b>Topic:</b> ${escapeHtml(topic)}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          links.html,
        ]
          .filter(Boolean)
          .join('\n\n');

        plainText = [
          'FBM FOREX — LIVE Q&A IS NOW OPEN',
          `We are live on the website right now for the next ${durationMinutes} minutes answering your trading questions and reviewing market setups together.`,
          [`Session: ${title}`, topic ? `Topic: ${topic}` : ''].filter(Boolean).join('\n'),
          links.plain,
        ]
          .filter(Boolean)
          .join('\n\n');
      }

      if (liveChatUrl.startsWith('https://')) {
        replyMarkup = {
          inline_keyboard: [
            [{ text: '💬 Join Live Q&A Now', url: liveChatUrl }],
          ],
        };
      }
    } else if (alertType === 'MACRO_EVENT') {
      const currency = cleanStr(body.currency, 8) || 'USD';
      const impact = cleanStr(body.impact, 12) || 'HIGH';
      const title = cleanStr(body.title, 120);
      const scheduledAt = cleanStr(body.scheduledAt, 40);
      const pauseTrading = Boolean(body.pauseTrading);
      if (!title) {
        res.status(400).json({ error: 'Macro event title is required.' });
        return;
      }
      headline = `Macro Alert (${currency} · ${impact}): ${title}`.slice(0, 160);
      const links = buildTelegramLinksBlock({
        tradesUrl,
        liveChatUrl,
        primaryPromptHtml: liveChatUrl.startsWith('https://')
          ? `Follow live updates and trader discussion on <a href="${escapeHtml(liveChatUrl)}">fbm forex Live Q&amp;A</a>.`
          : 'Follow live updates and trader discussion on fbm forex:',
        primaryPromptPlain: 'Follow live updates and trader discussion on fbm forex:',
      });

      htmlText = [
        `⚠️ <b>FBM FOREX — ${escapeHtml(impact)} IMPACT NEWS ALERT</b>`,
        `Please prepare for an upcoming <b>${escapeHtml(impact)} impact</b> economic release for <b>${escapeHtml(currency)}</b>: <b>${escapeHtml(title)}</b>.`,
        [
          scheduledAt ? `• <b>Scheduled Time:</b> ${escapeHtml(scheduledAt)}` : '',
          pauseTrading
            ? '⏸ <b>Trading Notice:</b> New trade alerts are temporarily paused around this release to avoid wide spreads and sudden spikes.'
            : '📌 <i>Manage open positions carefully and allow spreads to stabilize around the announcement.</i>',
        ]
          .filter(Boolean)
          .join('\n'),
        links.html,
      ]
        .filter(Boolean)
        .join('\n\n');

      plainText = [
        `FBM FOREX — ${impact} IMPACT NEWS ALERT`,
        `Please prepare for an upcoming ${impact} impact economic release for ${currency}: ${title}.`,
        [
          scheduledAt ? `Scheduled Time: ${scheduledAt}` : '',
          pauseTrading
            ? 'Trading Notice: New trade alerts are temporarily paused around this release to avoid wide spreads and sudden spikes.'
            : 'Manage open positions carefully and allow spreads to stabilize around the announcement.',
        ]
          .filter(Boolean)
          .join('\n'),
        links.plain,
      ]
        .filter(Boolean)
        .join('\n\n');

      if (liveChatUrl.startsWith('https://')) {
        replyMarkup = {
          inline_keyboard: [
            [{ text: '🌐 Open Website & Live Q&A', url: liveChatUrl }],
          ],
        };
      }
    } else if (alertType === 'RECAP') {
      const periodLabel = cleanStr(body.periodLabel, 40) || 'Weekly Performance';
      const totalClosed =
        typeof body.totalClosed === 'number' && Number.isFinite(body.totalClosed)
          ? Math.max(0, Math.round(body.totalClosed))
          : 0;
      const wins =
        typeof body.wins === 'number' && Number.isFinite(body.wins)
          ? Math.max(0, Math.round(body.wins))
          : 0;
      const losses =
        typeof body.losses === 'number' && Number.isFinite(body.losses)
          ? Math.max(0, Math.round(body.losses))
          : 0;
      const winRatePct =
        typeof body.winRatePct === 'number' && Number.isFinite(body.winRatePct)
          ? body.winRatePct
          : 0;
      const netPips =
        typeof body.netPips === 'number' && Number.isFinite(body.netPips)
          ? body.netPips
          : 0;
      const topPair = cleanStr(body.topPair, 20) || undefined;
      const topPairPips =
        typeof body.topPairPips === 'number' && Number.isFinite(body.topPairPips)
          ? body.topPairPips
          : undefined;
      const deskNote = cleanStr(body.deskNote, 600) || undefined;
      const includeLinks = body.includeLinks === true;
      const trackRecordUrl = baseSiteUrl ? `${baseSiteUrl}/#track-record` : '';

      const built = buildFormattedRecapAlert({
        periodLabel,
        totalClosed,
        wins,
        losses,
        winRatePct,
        netPips,
        topPair,
        topPairPips,
        deskNote,
        includeLinks,
        trackRecordUrl: trackRecordUrl || undefined,
      });
      headline = built.headline.slice(0, 160);
      htmlText = built.htmlText;
      plainText = built.plainText;

      if (includeLinks && trackRecordUrl.startsWith('https://')) {
        replyMarkup = {
          inline_keyboard: [
            [{ text: '📈 Inspect Verified Track Record', url: trackRecordUrl }],
          ],
        };
      }
    } else if (alertType === 'CAMPAIGN') {
      const rawCategory = cleanStr(body.category, 32);
      const category: CampaignCategory =
        rawCategory === 'MOTIVATION' ||
        rawCategory === 'MARKET_NOTE' ||
        rawCategory === 'WEEKLY_RECAP'
          ? rawCategory
          : 'BROKER_RECOMMENDATION';
      const title = cleanStr(body.title, 140);
      const msgBody = cleanStr(body.body, 1500);
      const ctaLabel = cleanStr(body.ctaLabel, 48) || 'Open Link';
      const ctaUrl = cleanStr(body.ctaUrl, 500);
      const imageUrl = cleanStr(body.imageUrl, 500);

      if (title.length < 2 || msgBody.length < 5) {
        res.status(400).json({ error: 'Valid campaign message title and body are required.' });
        return;
      }

      const built = buildFormattedCampaignAlert({
        category,
        title,
        body: msgBody,
        ctaLabel,
        ctaUrl,
      });
      headline = built.headline;
      htmlText = built.htmlText;
      plainText = built.plainText;

      if (/^https:\/\/[^\s]+$/i.test(ctaUrl)) {
        replyMarkup = {
          inline_keyboard: [[{ text: ctaLabel, url: ctaUrl }]],
        };
      }
      if (/^https:\/\/[^\s]+$/i.test(imageUrl)) {
        tradePhotoSource = { kind: 'remote', url: imageUrl };
      }
    } else {
      const resolveLocalAsset = (fileName: string): string | null => {
        if (!fileName || fileName.includes('..')) return null;
        const candidateDirs = [
          path.resolve(__dirname, 'public', 'assets', 'aistudio'),
          path.resolve(__dirname, 'dist', 'assets', 'aistudio'),
        ];
        for (const dir of candidateDirs) {
          const resolved = path.resolve(dir, fileName);
          if (resolved.startsWith(dir + path.sep) && fs.existsSync(resolved)) {
            return resolved;
          }
        }
        return null;
      };

      const resolveTradePhotoSource = async (
        rawSnapshotUrl: string,
        tradeMeta: { symbol: string; side: 'BUY' | 'SELL'; orderType: string }
      ): Promise<
        | { kind: 'local'; filePath: string; fileName: string; mimeType: string }
        | { kind: 'buffer'; buffer: Buffer; fileName: string; mimeType: string }
        | { kind: 'remote'; url: string }
        | null
      > => {
        const trimmed = rawSnapshotUrl.trim();
        const isLegacyDefaultAsset =
          trimmed === '/assets/aistudio/IMG_9705_2749d0c3.PNG' ||
          trimmed === '/assets/aistudio/IMG_9704_c71b0ce6.PNG';
        const isDynamicCardEndpoint = trimmed.startsWith('/api/signal-card.png');

        if (!trimmed || isLegacyDefaultAsset || isDynamicCardEndpoint) {
          let cardSymbol = tradeMeta.symbol;
          let cardSide: string = tradeMeta.side;
          let cardOrderType = tradeMeta.orderType;
          if (isDynamicCardEndpoint) {
            try {
              const parsed = new URL(trimmed, 'http://localhost');
              cardSymbol = parsed.searchParams.get('symbol') || cardSymbol;
              cardSide = parsed.searchParams.get('side') || cardSide;
              cardOrderType = parsed.searchParams.get('orderType') || cardOrderType;
            } catch {
              // Keep tradeMeta defaults
            }
          }
          try {
            const { buffer, fileName } = await renderSignalCardPngBuffer({
              symbol: cardSymbol,
              side: cardSide,
              orderType: cardOrderType,
            });
            return {
              kind: 'buffer',
              buffer,
              fileName,
              mimeType: 'image/png',
            };
          } catch {
            // Fall through to legacy static file fallback if WASM fails
          }
        }

        const localMatch = trimmed.match(/^\/assets\/aistudio\/([a-zA-Z0-9._-]+)$/);
        if (localMatch) {
          const candidateName = localMatch[1];
          const resolved = resolveLocalAsset(candidateName);
          if (resolved) {
            const lower = candidateName.toLowerCase();
            const mimeType =
              lower.endsWith('.jpg') || lower.endsWith('.jpeg')
                ? 'image/jpeg'
                : lower.endsWith('.webp')
                ? 'image/webp'
                : 'image/png';
            return {
              kind: 'local',
              filePath: resolved,
              fileName: candidateName,
              mimeType,
            };
          }
        }
        if (/^https:\/\/[^\s]+$/i.test(trimmed)) {
          return { kind: 'remote', url: trimmed };
        }
        const defaultFileName =
          tradeMeta.side === 'BUY'
            ? 'IMG_9705_2749d0c3.PNG'
            : 'IMG_9704_c71b0ce6.PNG';
        const defaultPath = resolveLocalAsset(defaultFileName);
        if (defaultPath) {
          return {
            kind: 'local',
            filePath: defaultPath,
            fileName: defaultFileName,
            mimeType: 'image/png',
          };
        }
        return null;
      };

      const symbol = cleanStr(body.symbol, 20);
      const side = body.side === 'SELL' ? 'SELL' : body.side === 'BUY' ? 'BUY' : '';
      const rawOrderType = cleanStr(body.orderType, 12);
      const orderType =
        rawOrderType === 'LIMIT' || rawOrderType === 'MARKET' || rawOrderType === 'OFF'
          ? rawOrderType
          : 'OFF';
      const timeframe = cleanStr(body.timeframe, 8);
      const rawStatus = cleanStr(body.status, 20) || 'ACTIVE';
      const status = ['ACTIVE', 'IN_PROFIT', 'TP1_HIT', 'CLOSED_WIN', 'CLOSED_LOSS'].includes(
        rawStatus
      )
        ? rawStatus
        : 'ACTIVE';
      const rawEventKind = cleanStr(body.eventKind, 20) || 'NEW_TRADE';
      const eventKind = [
        'NEW_TRADE',
        'TRADE_UPDATE',
        'OUTCOME_UPDATE',
        'LIMIT_FILLED',
        'NEAR_TP1',
        'NEAR_TP2',
      ].includes(rawEventKind)
        ? rawEventKind
        : 'NEW_TRADE';
      const entryPrice = cleanStr(body.entryPrice, 24);
      const stopLoss = cleanStr(body.stopLoss, 24);
      const tp1 = cleanStr(body.tp1, 24);
      const tp2 = cleanStr(body.tp2, 24);
      const riskPct = cleanStr(body.riskPct, 16) || 'Off';
      const notes = cleanStr(body.notes, 1000);
      const snapshotUrl = cleanStr(body.snapshotUrl, 500);
      const outcomeImageUrl = cleanStr(body.outcomeImageUrl, 500);
      const movedToBreakeven = body.movedToBreakeven === true;
      const includeLinks = body.includeLinks === true;
      const isVip = Boolean(body.isVip);
      const resultPips =
        typeof body.resultPips === 'number' && Number.isFinite(body.resultPips)
          ? body.resultPips
          : undefined;
      const partialPips =
        typeof body.partialPips === 'number' && Number.isFinite(body.partialPips)
          ? body.partialPips
          : undefined;
      const floatingPips =
        typeof body.floatingPips === 'number' && Number.isFinite(body.floatingPips)
          ? body.floatingPips
          : undefined;
      const nearTpRemainingPips =
        typeof body.nearTpRemainingPips === 'number' &&
        Number.isFinite(body.nearTpRemainingPips)
          ? body.nearTpRemainingPips
          : undefined;

      if (symbol.length < 2 || !side || !timeframe) {
        res.status(400).json({ error: 'Valid symbol, side, and timeframe are required.' });
        return;
      }

      if (
        status === 'IN_PROFIT' ||
        status === 'TP1_HIT' ||
        status === 'CLOSED_WIN' ||
        status === 'CLOSED_LOSS'
      ) {
        if (/^https:\/\/[^\s]+$/i.test(outcomeImageUrl)) {
          tradePhotoSource = { kind: 'remote', url: outcomeImageUrl };
        } else {
          try {
            const { buffer, fileName } = await renderOutcomeCardPngBuffer({
              symbol,
              side,
              orderType,
              status,
              resultPips,
              partialPips,
              timeframe,
            });
            tradePhotoSource = {
              kind: 'buffer',
              buffer,
              fileName,
              mimeType: 'image/png',
            };
          } catch {
            tradePhotoSource = null;
          }
        }
      } else if (eventKind === 'NEAR_TP1' || eventKind === 'NEAR_TP2') {
        tradePhotoSource = null;
      } else {
        tradePhotoSource = await resolveTradePhotoSource(snapshotUrl, {
          symbol,
          side,
          orderType,
        });
      }

      isVipTradeAlert = isVip;
      if (isVip) {
        const orderLabel =
          orderType === 'LIMIT'
            ? `${side} LIMIT`
            : orderType === 'MARKET'
            ? `${side} MARKET`
            : side;
        const totalSettled =
          (typeof partialPips === 'number' ? partialPips : 0) +
          (typeof resultPips === 'number' ? resultPips : 0);
        const hasAnySettled =
          typeof partialPips === 'number' || typeof resultPips === 'number';
        const pipBadge = hasAnySettled
          ? `${totalSettled > 0 ? '+' : ''}${
              Number.isInteger(totalSettled)
                ? totalSettled.toFixed(0)
                : totalSettled.toFixed(1)
            } pips`
          : '';

        if (
          status === 'CLOSED_LOSS' ||
          eventKind === 'NEAR_TP1' ||
          eventKind === 'NEAR_TP2'
        ) {
          skipPublicTeaser = true;
        } else if (
          status === 'TP1_HIT' ||
          status === 'CLOSED_WIN' ||
          status === 'IN_PROFIT'
        ) {
          const statusTitle =
            status === 'TP1_HIT'
              ? 'TP1 HIT'
              : status === 'CLOSED_WIN'
              ? 'TARGET HIT · CLOSED WIN'
              : 'IN PROFIT';
          vipPublicTeaserHtml = [
            `🔒 <b>FBM FOREX VIP RESULT — ${escapeHtml(symbol)} (${escapeHtml(timeframe)})</b>`,
            `• <b>Setup:</b> ${escapeHtml(orderLabel)}\n• <b>Outcome:</b> ${escapeHtml(statusTitle)}${
              pipBadge ? ` (<b>${escapeHtml(pipBadge)}</b>)` : ''
            }`,
            '<i>Exact entries, stop loss, and live management alerts are sent first inside VIP.</i>',
            tradesUrl.startsWith('https://')
              ? `👉 <a href="${escapeHtml(tradesUrl)}">Unlock VIP Membership</a>`
              : '',
          ]
            .filter(Boolean)
            .join('\n\n');
        } else {
          vipPublicTeaserHtml = [
            `🔒 <b>NEW VIP SIGNAL POSTED — ${escapeHtml(symbol)}</b>`,
            `• <b>Direction:</b> ${escapeHtml(orderLabel)} (${escapeHtml(timeframe)})\n• <b>Levels:</b> Entry, Stop Loss &amp; Take Profit targets are locked for VIP members.`,
            tradesUrl.startsWith('https://')
              ? `👉 <a href="${escapeHtml(tradesUrl)}">View &amp; Request VIP Access</a>`
              : '',
          ]
            .filter(Boolean)
            .join('\n\n');
        }

        if (tradesUrl.startsWith('https://')) {
          vipPublicTeaserMarkup = {
            inline_keyboard: [[{ text: '🔒 Unlock VIP Access', url: tradesUrl }]],
          };
        }
      }

      const builtLockedOrPublic = buildFormattedTradeAlert({
        symbol,
        side,
        orderType,
        timeframe,
        status,
        eventKind,
        entryPrice,
        stopLoss,
        tp1,
        tp2,
        riskPct,
        notes,
        isVip,
        revealVipLevels: false,
        resultPips,
        partialPips,
        floatingPips,
        nearTpRemainingPips,
        movedToBreakeven,
        includeLinks: false,
      });
      const vipUnlockedBuilt = isVip
        ? buildFormattedTradeAlert({
            symbol,
            side,
            orderType,
            timeframe,
            status,
            eventKind,
            entryPrice,
            stopLoss,
            tp1,
            tp2,
            riskPct,
            notes,
            isVip: true,
            revealVipLevels: true,
            resultPips,
            partialPips,
            floatingPips,
            nearTpRemainingPips,
            movedToBreakeven,
            includeLinks: false,
          })
        : builtLockedOrPublic;

      headline = builtLockedOrPublic.headline;

      if (includeLinks) {
        const links = buildTelegramLinksBlock({
          tradesUrl,
          liveChatUrl,
          primaryPromptHtml:
            tradesUrl.startsWith('https://') && liveChatUrl.startsWith('https://')
              ? `🔗 <a href="${escapeHtml(tradesUrl)}">View Full Setup on Website</a>  •  <a href="${escapeHtml(liveChatUrl)}">Join Live Q&amp;A</a>`
              : 'View full setup and join Live Q&A on the website:',
          primaryPromptPlain: 'View full setup and join Live Q&A on the website:',
        });

        htmlText = [builtLockedOrPublic.htmlText, links.html].filter(Boolean).join('\n\n');
        vipHtmlText = [vipUnlockedBuilt.htmlText, links.html].filter(Boolean).join('\n\n');
        plainText = [vipUnlockedBuilt.plainText, links.plain].filter(Boolean).join('\n\n');

        if (tradesUrl.startsWith('https://') && liveChatUrl.startsWith('https://')) {
          replyMarkup = {
            inline_keyboard: [
              [
                { text: '📊 View Trade Setup', url: tradesUrl },
                { text: '💬 Join Live Q&A', url: liveChatUrl },
              ],
            ],
          };
        }
      } else {
        htmlText = builtLockedOrPublic.htmlText;
        vipHtmlText = vipUnlockedBuilt.htmlText;
        plainText = vipUnlockedBuilt.plainText;
      }
    }

    let telegramStatus: 'sent' | 'not_configured' | 'failed' | 'skipped' =
      'not_configured';
    let telegramError: string | undefined;
    let vipTelegramStatus: 'sent' | 'not_configured' | 'failed' | 'skipped' =
      'not_configured';
    let vipTelegramError: string | undefined;

    const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
    const tgChatId = process.env.TELEGRAM_CHAT_ID?.trim();
    const tgVipChatId = process.env.TELEGRAM_VIP_CHAT_ID?.trim() || '';
    const telegramConfigured = Boolean(tgToken && tgChatId);
    const vipTelegramConfigured = Boolean(tgToken && tgVipChatId);

    const messageRefsSet = new Set<string>();

    const recordMessageRef = (
      kind: 'free' | 'vip',
      res: { ok: boolean; messageIds?: number[]; chatId?: string }
    ) => {
      if (!res.ok) return;
      if (res.chatId) {
        if (kind === 'free') freeNumericChatId = res.chatId;
        else vipNumericChatId = res.chatId;
      }
      for (const msgId of res.messageIds ?? []) {
        if (typeof msgId === 'number' && Number.isFinite(msgId)) {
          messageRefsSet.add(`${kind}:${Math.trunc(msgId)}`);
        }
      }
    };

    const deliverToTelegramChat = async (
      targetChatId: string,
      messageHtml: string,
      photoSource: typeof tradePhotoSource,
      markup: typeof replyMarkup
    ): Promise<{ ok: boolean; error?: string; messageIds?: number[]; chatId?: string }> => {
      if (!tgToken || !targetChatId) {
        return { ok: false, error: 'Missing Telegram credentials' };
      }

      const sendText = async (): Promise<globalThis.Response> =>
        fetch(
          `https://api.telegram.org/bot${encodeURIComponent(tgToken)}/sendMessage`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: targetChatId,
              text: messageHtml,
              parse_mode: 'HTML',
              disable_web_page_preview: true,
              ...(markup ? { reply_markup: markup } : {}),
            }),
          }
        );

      const sendPhoto = async (
        source: NonNullable<typeof tradePhotoSource>,
        captionHtml: string,
        includeButtons: boolean
      ): Promise<globalThis.Response> => {
        const endpoint = `https://api.telegram.org/bot${encodeURIComponent(tgToken)}/sendPhoto`;
        if (source.kind === 'local' || source.kind === 'buffer') {
          const buf =
            source.kind === 'buffer'
              ? source.buffer
              : fs.readFileSync(source.filePath);
          const form = new FormData();
          form.append('chat_id', targetChatId);
          form.append('caption', captionHtml);
          form.append('parse_mode', 'HTML');
          if (includeButtons && markup) {
            form.append('reply_markup', JSON.stringify(markup));
          }
          form.append(
            'photo',
            new Blob([new Uint8Array(buf)], { type: source.mimeType }),
            source.fileName
          );
          return fetch(endpoint, { method: 'POST', body: form });
        }
        return fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: targetChatId,
            photo: source.url,
            caption: captionHtml,
            parse_mode: 'HTML',
            ...(includeButtons && markup ? { reply_markup: markup } : {}),
          }),
        });
      };

      const extractMeta = async (resp: globalThis.Response) => {
        try {
          const okJson = (await resp.json()) as {
            ok?: boolean;
            result?: {
              message_id?: number;
              chat?: { id?: number | string };
            };
          };
          return {
            messageId:
              typeof okJson.result?.message_id === 'number'
                ? okJson.result.message_id
                : undefined,
            chatId:
              okJson.result?.chat?.id !== undefined
                ? String(okJson.result.chat.id)
                : undefined,
          };
        } catch {
          return {};
        }
      };

      try {
        const collectedIds: number[] = [];
        let resolvedChatId: string | undefined;
        let tgResp: globalThis.Response;
        if (photoSource) {
          const fitsSingleCaption = messageHtml.length <= 1024;
          const photoCaption = fitsSingleCaption
            ? messageHtml
            : `📊 <b>${escapeHtml(headline)}</b>`;
          const photoResp = await sendPhoto(
            photoSource,
            photoCaption,
            fitsSingleCaption
          );
          if (photoResp.ok && fitsSingleCaption) {
            tgResp = photoResp;
          } else {
            if (photoResp.ok) {
              const photoMeta = await extractMeta(photoResp);
              if (typeof photoMeta.messageId === 'number') {
                collectedIds.push(photoMeta.messageId);
              }
              if (photoMeta.chatId) resolvedChatId = photoMeta.chatId;
            }
            tgResp = await sendText();
          }
        } else {
          tgResp = await sendText();
        }

        if (tgResp.ok) {
          const mainMeta = await extractMeta(tgResp);
          if (typeof mainMeta.messageId === 'number') {
            collectedIds.push(mainMeta.messageId);
          }
          if (mainMeta.chatId) resolvedChatId = mainMeta.chatId;
          return {
            ok: true,
            messageIds: collectedIds,
            chatId: resolvedChatId,
          };
        }
        try {
          const errJson = (await tgResp.json()) as { description?: string };
          return {
            ok: false,
            error: String(
              errJson.description || `Telegram HTTP ${tgResp.status}`
            ).slice(0, 180),
          };
        } catch {
          return { ok: false, error: `Telegram HTTP ${tgResp.status}` };
        }
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message.slice(0, 180)
              : 'Network error calling Telegram API',
        };
      }
    };

    if (tgToken && (tgChatId || tgVipChatId)) {
      const hasSeparateVipChannel = Boolean(
        tgVipChatId && tgVipChatId !== tgChatId
      );

      const vipChannelBody = vipHtmlText || htmlText;

      if (targetChannel === 'VIP_ONLY') {
        telegramStatus = tgChatId ? 'skipped' : 'not_configured';
        if (tgVipChatId) {
          const vipRes = await deliverToTelegramChat(
            tgVipChatId,
            vipChannelBody,
            tradePhotoSource,
            replyMarkup
          );
          vipTelegramStatus = vipRes.ok ? 'sent' : 'failed';
          recordMessageRef('vip', vipRes);
          if (!vipRes.ok && vipRes.error) {
            vipTelegramError = vipRes.error;
            telegramError = `VIP channel: ${vipRes.error}`;
          }
        } else {
          vipTelegramStatus = 'not_configured';
          vipTelegramError = 'TELEGRAM_VIP_CHAT_ID is not configured in AI Studio Secrets.';
          telegramError = vipTelegramError;
        }
      } else if (targetChannel === 'FREE_ONLY') {
        vipTelegramStatus = vipTelegramConfigured ? 'skipped' : 'not_configured';
        if (tgChatId) {
          const freeHtml =
            isVipTradeAlert && vipPublicTeaserHtml ? vipPublicTeaserHtml : htmlText;
          const freeMarkup =
            isVipTradeAlert && vipPublicTeaserHtml ? vipPublicTeaserMarkup : replyMarkup;
          const pubRes = await deliverToTelegramChat(
            tgChatId,
            freeHtml,
            tradePhotoSource,
            freeMarkup
          );
          telegramStatus = pubRes.ok ? 'sent' : 'failed';
          recordMessageRef('free', pubRes);
          if (!pubRes.ok && pubRes.error) {
            telegramError = pubRes.error;
          }
        }
      } else if (targetChannel === 'BOTH') {
        if (tgChatId) {
          const freeHtml =
            isVipTradeAlert && vipPublicTeaserHtml ? vipPublicTeaserHtml : htmlText;
          const freeMarkup =
            isVipTradeAlert && vipPublicTeaserHtml ? vipPublicTeaserMarkup : replyMarkup;
          const pubRes = await deliverToTelegramChat(
            tgChatId,
            freeHtml,
            tradePhotoSource,
            freeMarkup
          );
          telegramStatus = pubRes.ok ? 'sent' : 'failed';
          recordMessageRef('free', pubRes);
          if (!pubRes.ok && pubRes.error) {
            telegramError = pubRes.error;
          }
        } else {
          telegramStatus = 'not_configured';
        }
        if (tgVipChatId && tgVipChatId !== tgChatId) {
          const vipRes = await deliverToTelegramChat(
            tgVipChatId,
            vipChannelBody,
            tradePhotoSource,
            replyMarkup
          );
          vipTelegramStatus = vipRes.ok ? 'sent' : 'failed';
          recordMessageRef('vip', vipRes);
          if (!vipRes.ok && vipRes.error) {
            vipTelegramError = vipRes.error;
            if (!telegramError) telegramError = `VIP channel: ${vipRes.error}`;
          }
        } else {
          vipTelegramStatus = vipTelegramConfigured ? 'skipped' : 'not_configured';
        }
      } else if (isVipTradeAlert && hasSeparateVipChannel) {
        // AUTO routing for VIP Trade: Full unlocked setup to VIP channel + locked teaser/outcome to Free channel
        const vipRes = await deliverToTelegramChat(
          tgVipChatId,
          vipChannelBody,
          tradePhotoSource,
          replyMarkup
        );
        vipTelegramStatus = vipRes.ok ? 'sent' : 'failed';
        recordMessageRef('vip', vipRes);
        if (!vipRes.ok && vipRes.error) {
          vipTelegramError = vipRes.error;
          telegramError = `VIP channel: ${vipRes.error}`;
        }

        if (tgChatId && !skipPublicTeaser && vipPublicTeaserHtml) {
          const pubRes = await deliverToTelegramChat(
            tgChatId,
            vipPublicTeaserHtml,
            tradePhotoSource,
            vipPublicTeaserMarkup
          );
          telegramStatus = pubRes.ok ? 'sent' : 'failed';
          recordMessageRef('free', pubRes);
          if (!pubRes.ok && pubRes.error && !telegramError) {
            telegramError = pubRes.error;
          }
        } else {
          telegramStatus = tgChatId ? 'skipped' : vipTelegramStatus;
        }
      } else if (tgChatId) {
        const freeHtml =
          isVipTradeAlert && vipPublicTeaserHtml ? vipPublicTeaserHtml : htmlText;
        const freeMarkup =
          isVipTradeAlert && vipPublicTeaserHtml ? vipPublicTeaserMarkup : replyMarkup;
        const pubRes = await deliverToTelegramChat(
          tgChatId,
          freeHtml,
          tradePhotoSource,
          freeMarkup
        );
        telegramStatus = pubRes.ok ? 'sent' : 'failed';
        recordMessageRef('free', pubRes);
        if (!pubRes.ok && pubRes.error) {
          telegramError = pubRes.error;
        }
        if (alertType === 'TEST' && hasSeparateVipChannel) {
          const vipTestRes = await deliverToTelegramChat(
            tgVipChatId,
            htmlText,
            null,
            replyMarkup
          );
          vipTelegramStatus = vipTestRes.ok ? 'sent' : 'failed';
          recordMessageRef('vip', vipTestRes);
          if (!vipTestRes.ok && vipTestRes.error) {
            vipTelegramError = vipTestRes.error;
          }
        } else {
          vipTelegramStatus = vipTelegramConfigured ? 'skipped' : 'not_configured';
        }
      } else if (tgVipChatId) {
        // Fallback when only TELEGRAM_VIP_CHAT_ID is set
        const vipRes = await deliverToTelegramChat(
          tgVipChatId,
          vipChannelBody,
          tradePhotoSource,
          replyMarkup
        );
        vipTelegramStatus = vipRes.ok ? 'sent' : 'failed';
        recordMessageRef('vip', vipRes);
        if (!vipRes.ok && vipRes.error) {
          vipTelegramError = vipRes.error;
          telegramError = `VIP channel: ${vipRes.error}`;
        }
        telegramStatus = 'not_configured';
      }
    }

    // Email alerts are disabled by default (Telegram-only mode).
    // Only send optional Resend emails if explicitly enabled via ENABLE_EMAIL_ALERTS=true.
    let emailStatus: 'sent' | 'not_configured' | 'failed' | 'skipped' = 'skipped';
    let emailError: string | undefined;
    const emailEnabled = process.env.ENABLE_EMAIL_ALERTS === 'true';
    const resendKey = process.env.RESEND_API_KEY?.trim();
    const fromEmail = process.env.ALERT_FROM_EMAIL?.trim();
    const emailConfigured = emailEnabled && Boolean(resendKey && fromEmail);

    const rawRecipients = Array.isArray(body.recipients) ? body.recipients : [];
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const recipients = emailEnabled
      ? Array.from(
          new Set(
            rawRecipients
              .filter((item): item is string => typeof item === 'string')
              .map((item) => item.trim().toLowerCase().slice(0, 160))
              .filter((item) => emailRegex.test(item))
          )
        ).slice(0, 500)
      : [];
    const emailTargetCount = emailConfigured ? (isTest ? 1 : recipients.length) : 0;

    if (emailEnabled && resendKey && fromEmail && (isTest || recipients.length > 0)) {
      try {
        const emailPayload = isTest
          ? {
              from: fromEmail,
              to: [req.ownerUser?.email ?? OWNER_EMAIL],
              subject: `fbm forex | ${headline}`,
              text: plainText,
            }
          : {
              from: fromEmail,
              to: [fromEmail],
              bcc: recipients,
              subject: `fbm forex | ${headline}`,
              text: plainText,
            };

        const emailResp = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(emailPayload),
        });
        if (emailResp.ok) {
          emailStatus = 'sent';
        } else {
          emailStatus = 'failed';
          try {
            const errJson = (await emailResp.json()) as { message?: string };
            emailError = String(
              errJson.message || `Resend HTTP ${emailResp.status}`
            ).slice(0, 180);
          } catch {
            emailError = `Resend HTTP ${emailResp.status}`;
          }
        }
      } catch (err) {
        emailStatus = 'failed';
        emailError =
          err instanceof Error
            ? err.message.slice(0, 180)
            : 'Network error calling Resend API';
      }
    }

    res.json({
      ok: true,
      headline,
      formattedMessage: plainText,
      telegramConfigured,
      vipTelegramConfigured,
      emailConfigured,
      telegramStatus,
      vipTelegramStatus,
      emailStatus,
      telegramError,
      vipTelegramError,
      emailError,
      recipientCount: emailTargetCount,
      telegramMessageRefs: Array.from(messageRefsSet),
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createServerDynamic();
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`fbm forex server listening on http://0.0.0.0:${PORT}`);
    if (process.env.TELEGRAM_BOT_TOKEN?.trim()) {
      setTimeout(() => {
        void getTelegramStatsSnapshot(false).then(() => pollTelegramReactions(false));
      }, 1500);
      setInterval(() => {
        void pollTelegramReactions(false);
      }, 25_000);
    }
  });
}

async function createServerDynamic() {
  const { createServer } = await import('vite');
  return createServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
