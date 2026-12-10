import { cleanStr } from './http.js';

export type CalendarCurrency =
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'JPY'
  | 'AUD'
  | 'CAD'
  | 'CHF'
  | 'ALL';

export interface NormalizedCalendarEvent {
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

export interface CachedCalendarPayload {
  events: NormalizedCalendarEvent[];
  syncedAt: number;
  provider: string;
}

const CALENDAR_CACHE_TTL_MS = 5 * 60_000;
const CALENDAR_MIN_REFRESH_MS = 25_000;
let calendarCache: { data: CachedCalendarPayload; expiresAt: number } | null = null;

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

function getZonedWallTimeParts(
  timestamp: number,
  timeZone: string
): { year: number; month: number; day: number; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(timestamp));
  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
  };
}

function zonedWallTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string
): string | null {
  const wallTimeAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  let timestamp = wallTimeAsUtc;

  for (let attempt = 0; attempt < 4; attempt++) {
    const parts = getZonedWallTimeParts(timestamp, timeZone);
    const representedAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute
    );
    const nextTimestamp = wallTimeAsUtc - (representedAsUtc - timestamp);
    if (nextTimestamp === timestamp) break;
    timestamp = nextTimestamp;
  }

  const resolved = getZonedWallTimeParts(timestamp, timeZone);
  if (
    resolved.year !== year ||
    resolved.month !== month ||
    resolved.day !== day ||
    resolved.hour !== hour ||
    resolved.minute !== minute
  ) {
    return null;
  }
  return new Date(timestamp).toISOString();
}

export function parseForexFactoryDateTimeUtc(
  dateStr: string,
  timeStr: string
): string | null {
  const mDate = dateStr.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (!mDate) return null;
  const [, mm, dd, yyyy] = mDate;
  const month = Number(mm);
  const day = Number(dd);
  const year = Number(yyyy);
  const mTime = timeStr.trim().toLowerCase().match(/^(\d{1,2}):(\d{2})\s*(am|pm)$/);
  if (!mTime) return null;

  const hour12 = Number(mTime[1]);
  const minute = Number(mTime[2]);
  if (hour12 < 1 || hour12 > 12 || minute > 59) return null;
  const hour = (hour12 % 12) + (mTime[3] === 'pm' ? 12 : 0);
  const validDate = new Date(Date.UTC(year, month - 1, day));
  if (
    validDate.getUTCFullYear() !== year ||
    validDate.getUTCMonth() !== month - 1 ||
    validDate.getUTCDate() !== day
  ) {
    return null;
  }
  return zonedWallTimeToUtc(year, month, day, hour, minute, 'America/New_York');
}

function parseProviderUtcDate(value: string): string | null {
  if (/^\d{10,13}$/.test(value)) {
    const numeric = Number(value);
    const timestamp = value.length === 10 ? numeric * 1000 : numeric;
    return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
  }
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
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
      signal: AbortSignal.timeout(3200),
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
          FXEMPIRE_COUNTRY_TO_CURRENCY[String(ev.country || '').toLowerCase()];
        if (!currency) continue;
        const impact: 'HIGH' | 'MEDIUM' | null =
          ev.impact === 3 ? 'HIGH' : ev.impact === 2 ? 'MEDIUM' : null;
        if (!impact) continue;

        const title = cleanStr(ev.name, 120);
        if (title.length < 3) continue;

        const scheduledAt = parseProviderUtcDate(String(ev.date || ''));
        if (!scheduledAt) continue;
        const scheduledAtMs = Date.parse(scheduledAt);

        const rawId = String(ev.id ?? `${currency}_${scheduledAtMs}_${title}`)
          .replace(/[^a-zA-Z0-9_-]/g, '')
          .slice(0, 48);
        const id = `auto_${rawId || scheduledAtMs}`;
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
          scheduledAt,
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

  return collected.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}

async function fetchFairEconomyFallbackCalendar(): Promise<
  NormalizedCalendarEvent[]
> {
  const resp = await fetch(
    'https://nfs.faireconomy.media/ff_calendar_thisweek.xml',
    {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(3200),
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

    const iso = parseForexFactoryDateTimeUtc(readTag('date'), readTag('time'));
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

export async function getEconomicCalendarPayload(
  forceRefresh: boolean
): Promise<{
  ok: boolean;
  status: number;
  body: CachedCalendarPayload & { cached?: boolean; error?: string };
}> {
  const now = Date.now();

  if (
    calendarCache &&
    (!forceRefresh || now - calendarCache.data.syncedAt < CALENDAR_MIN_REFRESH_MS) &&
    now < calendarCache.expiresAt
  ) {
    return { ok: true, status: 200, body: { ...calendarCache.data, cached: true } };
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
      return { ok: true, status: 200, body: { ...payload, cached: false } };
    }

    if (calendarCache) {
      return { ok: true, status: 200, body: { ...calendarCache.data, cached: true } };
    }

    return {
      ok: true,
      status: 200,
      body: {
        events: [],
        syncedAt: Date.now(),
        provider: 'Unavailable',
        cached: false,
      },
    };
  } catch {
    if (calendarCache) {
      return { ok: true, status: 200, body: { ...calendarCache.data, cached: true } };
    }
    return {
      ok: false,
      status: 502,
      body: {
        error: 'Failed to sync upstream economic calendar.',
        events: [],
        syncedAt: Date.now(),
        provider: 'Unavailable',
      },
    };
  }
}
