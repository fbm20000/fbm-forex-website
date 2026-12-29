import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import {
  buildOutcomeCardSvg,
  buildSignalCardSvg,
  getSignalCardMeta,
  type OutcomeCardInput,
  type SignalCardInput,
} from './src/utils/signalCardSvg.ts';
import { getLiveQuotesPayload } from './server/shared/quotes.ts';
import { handleTelegramAuth } from './server/shared/telegramAuth.ts';
import {
  dispatchOwnerAlerts,
  getOwnerAlertConfigStatus,
  getPublicTelegramStatsPayload,
  getTelegramReactionsPayload,
  pollTelegramReactions,
  processTelegramWebhook,
  setupTelegramWebhook,
  type DispatchPayload,
} from './server/shared/telegram.ts';
import { handleMacroAlertRequest } from './server/shared/macroAlertScheduler.ts';
import {
  claimPendingDelivery,
  getTradeTriggerSchedulerStatus,
  settleOwnerDelivery,
} from './server/shared/tradeTriggerScheduler.ts';
import { getTradeTriggerWatchdogStatus } from './server/shared/tradeTriggerWatchdog.ts';
import { getRegisteredUserCount } from './server/shared/registeredUsers.ts';
import { getFirebaseAdminFirestore } from './server/shared/firebaseAdmin.ts';
import {
  getWebPushPublicConfig,
  handleWebPushSubscription,
} from './server/shared/webPush.ts';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const OWNER_EMAIL = (
  process.env.OWNER_EMAIL?.trim() || 'ma12mobright@gmail.com'
).toLowerCase();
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

async function renderSignalCardPngBuffer(
  input: SignalCardInput
): Promise<{ buffer: Buffer; fileName: string }> {
  const meta = getSignalCardMeta(input);
  const cacheKey = `signal|${JSON.stringify(meta)}`;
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

async function renderOutcomeCardPngBuffer(
  input: OutcomeCardInput
): Promise<{ buffer: Buffer; fileName: string }> {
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
  const fPips =
    typeof input.floatingPips === 'number' && Number.isFinite(input.floatingPips)
      ? input.floatingPips
      : 'none';
  const cacheKey = `outcome|${meta.cleanSymbol}|${meta.side}|${meta.orderType}|${status}|${rPips}|${pPips}|${fPips}|${tf}|vip:${Boolean(input.isVip)}`;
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
    res.set('Cache-Control', 'no-store, max-age=0');
    const webPushConfig = getWebPushPublicConfig();
    res.json({
      serverNowMs: Date.now(),
      cloudinaryConfigured: Boolean(getCloudinaryCredentials()),
      webPushConfigured: webPushConfig.configured,
      ...(webPushConfig.publicKey
        ? { webPushPublicKey: webPushConfig.publicKey }
        : {}),
    });
  });

  app.get('/api/signal-card.png', async (req, res) => {
    try {
      const symbol =
        typeof req.query.symbol === 'string' ? req.query.symbol : 'XAU/USD';
      const side = typeof req.query.side === 'string' ? req.query.side : 'BUY';
      const orderType =
        typeof req.query.orderType === 'string' ? req.query.orderType : 'OFF';
      const status =
        typeof req.query.status === 'string' ? req.query.status : undefined;
      const timeframe =
        typeof req.query.timeframe === 'string' ? req.query.timeframe : undefined;
      const setupType =
        typeof req.query.setupType === 'string' ? req.query.setupType : undefined;
      const entryPrice =
        typeof req.query.entryPrice === 'string' ? req.query.entryPrice : undefined;
      const stopLoss =
        typeof req.query.stopLoss === 'string' ? req.query.stopLoss : undefined;
      const tp1 = typeof req.query.tp1 === 'string' ? req.query.tp1 : undefined;
      const tp2 = typeof req.query.tp2 === 'string' ? req.query.tp2 : undefined;
      const distanceToEntry =
        typeof req.query.distanceToEntry === 'string'
          ? req.query.distanceToEntry
          : undefined;
      const isVip =
        typeof req.query.isVip === 'string' && req.query.isVip.toLowerCase() === 'true';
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
      const rawFloating =
        typeof req.query.floatingPips === 'string'
          ? Number(req.query.floatingPips)
          : undefined;
      const isVip =
        typeof req.query.isVip === 'string' && req.query.isVip.toLowerCase() === 'true';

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
    const payload = await getLiveQuotesPayload(rawSymbols);
    res.json(payload);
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

  app.post('/api/telegram-webhook', async (req, res) => {
    const secretHeader = req.get('x-telegram-bot-api-secret-token');
    const result = await processTelegramWebhook(secretHeader, req.body);
    res.status(result.status).json(result.body);
  });

  const toFetchRequest = (req: Request): globalThis.Request => {
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (typeof value === 'string') headers.set(name, value);
    }
    const requestUrl = new URL(
      req.originalUrl,
      `${req.protocol}://${req.get('host') || 'localhost'}`
    );
    return new Request(requestUrl, {
      method: req.method,
      headers,
      ...(req.method === 'GET' || req.method === 'HEAD'
        ? {}
        : { body: JSON.stringify(req.body ?? {}) }),
    });
  };

  app.all('/api/telegram-auth', async (req, res) => {
    const response = await handleTelegramAuth(toFetchRequest(req));
    response.headers.forEach((value, name) => res.setHeader(name, value));
    res.status(response.status).send(await response.text());
  });

  app.all('/api/telegram-reactions', async (req, res) => {
    if (req.query.handler === 'telegram-auth') {
      const response = await handleTelegramAuth(toFetchRequest(req));
      response.headers.forEach((value, name) => res.setHeader(name, value));
      res.status(response.status).send(await response.text());
      return;
    }
    if (req.query.handler === 'web-push') {
      const response = await handleWebPushSubscription(toFetchRequest(req));
      response.headers.forEach((value, name) => res.setHeader(name, value));
      res.status(response.status).send(await response.text());
      return;
    }
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      res.status(405).json({ error: 'Method Not Allowed' });
      return;
    }
    const forceRequested = req.query.refresh === '1';
    let isOwner = false;
    if (forceRequested && req.headers.authorization?.startsWith('Bearer ')) {
      try {
        await verifyFirebaseToken(req.headers.authorization, true);
        isOwner = true;
      } catch {
        isOwner = false;
      }
    }
    const payload = await getTelegramReactionsPayload(forceRequested, isOwner);
    res.setHeader(
      'Cache-Control',
      forceRequested ? 'no-store' : 'public, max-age=10, s-maxage=15'
    );
    res.json(payload);
  });

  app.get('/api/telegram-stats', async (req, res) => {
    const forceRefresh = req.query.refresh === '1';
    const payload = await getPublicTelegramStatsPayload(forceRefresh);
    res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=45');
    res.json(payload);
  });

  app.get('/api/alert-config-status', requireOwnerAuth, async (req, res) => {
    if (req.query.registeredUsers === '1') {
      res.setHeader('Cache-Control', 'private, no-store');
      try {
        const registeredUsers = await getRegisteredUserCount();
        res.json({ registeredUsers });
      } catch (error) {
        console.error('Registered Users count request failed:', error);
        res.status(500).json({
          error: 'Unable to load Registered Users count.',
        });
      }
      return;
    }
    const forceRefresh = req.query.refresh === '1';
    const [payload, tradeTriggerScheduler, tradeTriggerWatchdog] = await Promise.all([
      getOwnerAlertConfigStatus(forceRefresh),
      getTradeTriggerSchedulerStatus(),
      getTradeTriggerWatchdogStatus(),
    ]);
    let firestoreAdminConnected = false;
    let firestoreAdminError: string | null = null;
    try {
      await getFirebaseAdminFirestore()
        .collection('liveChatSessions')
        .limit(1)
        .get();
      firestoreAdminConnected = true;
    } catch (err) {
      firestoreAdminConnected = false;
      firestoreAdminError =
        err instanceof Error && err.message.startsWith('SERVER_MISCONFIGURED:')
          ? err.message
          : 'Firebase Admin Firestore health check failed.';
    }
    res.json({
      ...payload,
      tradeTriggerScheduler,
      tradeTriggerWatchdog,
      firestoreAdminConnected,
      firestoreAdminError,
      webPushConfigured: getWebPushPublicConfig().configured,
    });
  });

  app.post('/api/alert-config-status', requireOwnerAuth, async (req, res) => {
    const body = (req.body || {}) as { action?: unknown; siteUrl?: unknown };
    const result = await setupTelegramWebhook({
      action: body.action,
      bodySiteUrl: body.siteUrl,
      requestOriginMeta: {
        forwardedProto: String(req.headers['x-forwarded-proto'] || '')
          .split(',')[0]
          .trim(),
        host:
          String(req.headers['x-forwarded-host'] || '')
            .split(',')[0]
            .trim() ||
          req.get('host') ||
          undefined,
        protocol: req.protocol,
      },
    });
    res.status(result.status).json(result.body);
  });

  app.all('/api/dispatch-alerts', async (req, res, next) => {
    if (!req.query.macro) {
      next();
      return;
    }

    try {
      const headers = new Headers();
      const authorization = req.headers.authorization;
      const schedulerSecret = req.headers['x-macro-scheduler-secret'];
      if (authorization) headers.set('authorization', authorization);
      if (typeof schedulerSecret === 'string') {
        headers.set('x-macro-scheduler-secret', schedulerSecret);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        headers.set('content-type', 'application/json');
      }
      const requestUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      const body =
        req.method === 'GET' || req.method === 'HEAD'
          ? undefined
          : JSON.stringify(req.body || {});
      const response = await handleMacroAlertRequest(
        new Request(requestUrl, {
          method: req.method,
          headers,
          ...(body ? { body } : {}),
        })
      );
      res.status(response.status);
      response.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(await response.text());
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/dispatch-alerts', requireOwnerAuth, async (req: AuthedRequest, res) => {
    const ownerUser = req.ownerUser;
    if (!ownerUser) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    const body = (req.body || {}) as DispatchPayload;
    const eventId =
      typeof body.schedulerEventId === 'string'
        ? body.schedulerEventId
        : undefined;
    const firestore = eventId ? getFirebaseAdminFirestore() : undefined;
    const claimed = eventId && firestore
      ? await claimPendingDelivery(
          firestore,
          firestore.collection('tradeAlertDeliveries').doc(eventId),
          Date.now()
        )
      : null;
    if (eventId && !claimed) {
      res.status(200).json({ ok: true, skipped: true });
      return;
    }
    const result = await dispatchOwnerAlerts({
      ownerUser,
      body: claimed?.payload ?? body,
      requestOriginMeta: {
        forwardedProto: String(req.headers['x-forwarded-proto'] || '')
          .split(',')[0]
          .trim(),
        host:
          String(req.headers['x-forwarded-host'] || '')
            .split(',')[0]
            .trim() ||
          req.get('host') ||
          undefined,
        protocol: req.protocol,
      },
    });
    if (eventId && firestore && claimed) {
      await settleOwnerDelivery(
        firestore,
        eventId,
        claimed.attempts,
        claimed.createdAt,
        Date.now(),
        result.body
      );
    }
    res.status(result.status).json(result.body);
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
        void getOwnerAlertConfigStatus(false).then(() => pollTelegramReactions(false));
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
