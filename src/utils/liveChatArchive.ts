import type { LiveChatSession } from '../types/trading.js';

export function searchEndedLiveChatSessions(
  sessions: LiveChatSession[],
  search: string
): LiveChatSession[] {
  const query = search.trim().toLocaleLowerCase();
  return sessions
    .filter((session) => session.status === 'ENDED')
    .filter(
      (session) =>
        !query ||
        session.title.toLocaleLowerCase().includes(query) ||
        session.topic.toLocaleLowerCase().includes(query)
    )
    .sort((left, right) => right.createdAt - left.createdAt);
}
