import assert from 'node:assert/strict';
import test from 'node:test';
import type { LiveChatSession } from '../types/trading.js';
import { searchEndedLiveChatSessions } from './liveChatArchive.js';

const session = (
  id: string,
  status: LiveChatSession['status'],
  createdAt: number,
  title: string,
  topic: string
): LiveChatSession => ({
  id,
  ownerId: 'owner',
  ownerName: 'Owner',
  title,
  topic,
  durationMinutes: 15,
  expiresAtMs: createdAt,
  extensionCount: 0,
  status,
  createdAt,
  updatedAt: createdAt,
});

test('searches and orders ended Q&A sessions by title or topic', () => {
  const sessions = [
    session('older', 'ENDED', 10, 'Market outlook', 'EUR/USD'),
    session('newer', 'ENDED', 20, 'Risk review', 'Gold and FX'),
    session('live', 'LIVE', 30, 'Gold Q&A', 'Gold and FX'),
  ];

  assert.deepEqual(
    searchEndedLiveChatSessions(sessions, 'gold').map(({ id }) => id),
    ['newer']
  );
  assert.deepEqual(
    searchEndedLiveChatSessions(sessions, '').map(({ id }) => id),
    ['newer', 'older']
  );
});
