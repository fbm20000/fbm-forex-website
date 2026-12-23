import type { TradeTimelineEvent } from '../types/trading';

export function mergeTradeTimelineEvents(
  publicEvents: readonly TradeTimelineEvent[] = [],
  vipEvents: readonly TradeTimelineEvent[] = [],
  canReadVipEvents = false
): TradeTimelineEvent[] {
  const eventsById = new Map<string, TradeTimelineEvent>();
  const eventsWithoutId: TradeTimelineEvent[] = [];

  const events = canReadVipEvents
    ? [...publicEvents, ...vipEvents]
    : publicEvents;
  for (const event of events) {
    if (!event.id) {
      eventsWithoutId.push(event);
      continue;
    }
    eventsById.set(event.id, event);
  }

  return [...eventsById.values(), ...eventsWithoutId].sort(
    (left, right) => left.createdAt - right.createdAt
  );
}
