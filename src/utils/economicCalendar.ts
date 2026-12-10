import type { EconomicEvent } from '../types/trading.js';

export interface EconomicCalendarFeedResponse {
  events: EconomicEvent[];
  syncedAt: number;
  provider: string;
  cached?: boolean;
}

export function formatGhanaMacroTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Time TBD';

  const parts = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Africa/Accra',
  }).formatToParts(date);
  const getPart = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? '';
  const dayPeriod = getPart('dayPeriod').toUpperCase();

  return `${getPart('day')} ${getPart('month')} ${getPart('year')}, ${getPart(
    'hour'
  )}:${getPart('minute')} ${dayPeriod} Ghana time`;
}

export function parseGhanaDateTimeInput(value: string): string | null {
  const match = value.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/
  );
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute
  ) {
    return null;
  }
  return date.toISOString();
}

export async function fetchAutoEconomicCalendar(
  forceRefresh = false
): Promise<EconomicCalendarFeedResponse> {
  const query = forceRefresh ? '?refresh=1' : '';
  const resp = await fetch(`/api/economic-calendar${query}`, {
    headers: { Accept: 'application/json' },
  });
  if (!resp.ok) {
    throw new Error(`Calendar feed unavailable (${resp.status})`);
  }
  const data = (await resp.json()) as Partial<EconomicCalendarFeedResponse>;
  return {
    events: Array.isArray(data.events) ? data.events : [],
    syncedAt: typeof data.syncedAt === 'number' ? data.syncedAt : Date.now(),
    provider:
      typeof data.provider === 'string' && data.provider
        ? data.provider
        : 'Live Macro Feed',
    cached: Boolean(data.cached),
  };
}
