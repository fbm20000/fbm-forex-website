import { EconomicEvent } from '../types/trading';

export interface EconomicCalendarFeedResponse {
  events: EconomicEvent[];
  syncedAt: number;
  provider: string;
  cached?: boolean;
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
