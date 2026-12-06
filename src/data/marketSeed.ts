import {
  CommunityPost,
  EconomicEvent,
  SharedTrade,
  SocialChannel,
} from '../types/trading';

export const PRESET_SYMBOLS = [
  'XAU/USD',
  'EUR/USD',
  'GBP/USD',
  'USD/JPY',
  'GBP/JPY',
  'EUR/JPY',
  'AUD/USD',
  'USD/CHF',
  'NAS100',
  'US30',
  'BTC/USD',
];

export const INITIAL_SHARED_TRADES: SharedTrade[] = [];

export const INITIAL_SOCIALS: SocialChannel[] = [
  {
    id: 'soc-telegram',
    platform: 'Telegram',
    handle: '@fbmforex',
    url: 'https://t.me/fbmforex',
    description:
      'Instant automated trade alerts, TP/SL updates, market outlook, and timed Live Q&A announcements.',
    followers: 0,
    isFollowing: false,
    cadence: 'Live trade alerts',
  },
  {
    id: 'soc-x',
    platform: 'X',
    handle: '@fbmforex',
    url: 'https://x.com/fbmforex',
    description:
      'Session market outlook, macro notes, and key technical levels across Majors and Gold.',
    followers: 0,
    isFollowing: false,
    cadence: 'Session updates',
  },
];

export const INITIAL_POSTS: CommunityPost[] = [];

export const INITIAL_ECONOMIC_EVENTS: EconomicEvent[] = [];
