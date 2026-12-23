import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TradeTimelineEvent } from '../types/trading';
import { mergeTradeTimelineEvents } from './tradeTimeline';

function event(
  id: string,
  createdAt: number,
  note = id
): TradeTimelineEvent {
  return {
    id,
    tradeId: 'trade-1',
    authorId: 'owner-1',
    kind: 'RUNNING',
    status: 'IN_PROFIT',
    note,
    createdAt,
  };
}

test('merges retained public and VIP history in chronological order', () => {
  const publicEvent = event('public-1', 1);
  const vipEvent = event('vip-1', 2);

  assert.deepEqual(
    mergeTradeTimelineEvents([publicEvent], [vipEvent], true),
    [publicEvent, vipEvent]
  );
});

test('does not expose embedded VIP history when viewer is not authorised', () => {
  const publicEvent = event('public-1', 1);
  const vipEvent = event('vip-1', 2, 'VIP-only note');

  assert.deepEqual(
    mergeTradeTimelineEvents([publicEvent], [vipEvent], false),
    [publicEvent]
  );
});

test('does not duplicate events with the same ID when merging timelines', () => {
  const publicEvent = event('shared-id', 1, 'public copy');
  const vipEvent = event('shared-id', 1, 'VIP copy');

  assert.deepEqual(
    mergeTradeTimelineEvents([publicEvent], [vipEvent], true),
    [vipEvent]
  );
});
