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
