import type {
  CampaignCategory,
  CampaignFrequency,
  ScheduledCampaign,
  ScheduledCampaignMessage,
  SharedTrade,
} from '../types/trading.js';
import { escapeTelegramHtml } from './telegramPreview.js';

export const DAY_OF_WEEK_OPTIONS: Array<{ value: number; label: string; gasEnum: string }> = [
  { value: 0, label: 'Sunday', gasEnum: 'SUNDAY' },
  { value: 1, label: 'Monday', gasEnum: 'MONDAY' },
  { value: 2, label: 'Tuesday', gasEnum: 'TUESDAY' },
  { value: 3, label: 'Wednesday', gasEnum: 'WEDNESDAY' },
  { value: 4, label: 'Thursday', gasEnum: 'THURSDAY' },
  { value: 5, label: 'Friday', gasEnum: 'FRIDAY' },
  { value: 6, label: 'Saturday', gasEnum: 'SATURDAY' },
];

export const TIMEZONE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'UTC', label: 'UTC (London Winter)' },
  { value: 'Africa/Lagos', label: 'West Africa Time (Africa/Lagos · WAT)' },
  { value: 'Africa/Johannesburg', label: 'South Africa Time (Africa/Johannesburg · SAST)' },
  { value: 'Africa/Nairobi', label: 'East Africa Time (Africa/Nairobi · EAT)' },
  { value: 'Europe/London', label: 'London (Europe/London · GMT/BST)' },
  { value: 'Europe/Berlin', label: 'Central Europe (Europe/Berlin · CET)' },
  { value: 'America/New_York', label: 'New York (America/New_York · EST/EDT)' },
  { value: 'America/Chicago', label: 'Chicago (America/Chicago · CST/CDT)' },
  { value: 'America/Los_Angeles', label: 'Los Angeles (America/Los_Angeles · PST/PDT)' },
  { value: 'Asia/Dubai', label: 'Dubai (Asia/Dubai · GST)' },
  { value: 'Asia/Singapore', label: 'Singapore (Asia/Singapore · SGT)' },
  { value: 'Asia/Tokyo', label: 'Tokyo (Asia/Tokyo · JST)' },
  { value: 'Australia/Sydney', label: 'Sydney (Australia/Sydney · AEST)' },
];

export const CAMPAIGN_CATEGORY_META: Record<
  CampaignCategory,
  { badge: string; heading: string; label: string }
> = {
  BROKER_RECOMMENDATION: {
    badge: '🏦',
    heading: 'BROKER RECOMMENDATION',
    label: 'Broker Recommendation',
  },
  MOTIVATION: {
    badge: '💡',
    heading: 'TRADER MINDSET & MOTIVATION',
    label: 'Motivation',
  },
  MARKET_NOTE: {
    badge: '📣',
    heading: 'DESK ANNOUNCEMENT',
    label: 'Market Note',
  },
  WEEKLY_RECAP: {
    badge: '📊',
    heading: 'WEEKLY PERFORMANCE RECAP',
    label: 'Weekly Recap',
  },
};

export function buildWeeklyRecapStatsBlock(
  trades: SharedTrade[],
  nowMs = Date.now()
): string | null {
  const realTrades = trades.filter((t) => !t.isSeedPreview);
  if (realTrades.length === 0) return null;

  const sevenDaysAgo = nowMs - 7 * 24 * 60 * 60 * 1000;
  const recentSettled = realTrades.filter((t) => {
    const ts = t.updatedAt || t.createdAt || 0;
    return (
      ts >= sevenDaysAgo &&
      (t.status === 'CLOSED_WIN' ||
        t.status === 'CLOSED_LOSS' ||
        t.status === 'TP1_HIT')
    );
  });

  const scopeTrades =
    recentSettled.length > 0
      ? recentSettled
      : realTrades.filter(
          (t) =>
            t.status === 'CLOSED_WIN' ||
            t.status === 'CLOSED_LOSS' ||
            t.status === 'TP1_HIT'
        );

  if (scopeTrades.length === 0) return null;

  const scopeLabel =
    recentSettled.length > 0 ? 'Last 7 Days Summary' : 'Desk Track Record Summary';

  let wins = 0;
  let losses = 0;
  let tp1Secured = 0;
  let netPips = 0;
  const pairTotals: Record<string, number> = {};

  for (const t of scopeTrades) {
    let tradePips = 0;
    if (t.status === 'CLOSED_WIN') {
      wins += 1;
      tradePips = typeof t.resultPips === 'number' ? t.resultPips : 0;
    } else if (t.status === 'CLOSED_LOSS') {
      losses += 1;
      tradePips =
        typeof t.resultPips === 'number' ? -Math.abs(t.resultPips) : 0;
    } else if (t.status === 'TP1_HIT') {
      tp1Secured += 1;
      tradePips = typeof t.partialPips === 'number' ? t.partialPips : 0;
    }
    netPips += tradePips;
    pairTotals[t.symbol] = (pairTotals[t.symbol] || 0) + tradePips;
  }

  const closedCount = wins + losses;
  const winRatePct =
    closedCount > 0 ? Math.round((wins / closedCount) * 100) : 0;
  const formattedNet = `${netPips >= 0 ? '+' : ''}${Math.round(netPips)} pips`;

  const topEntry = Object.entries(pairTotals).sort((a, b) => b[1] - a[1])[0];
  const topPairLine =
    topEntry && topEntry[1] > 0
      ? `• Top Pair: ${topEntry[0]} (+${Math.round(topEntry[1])} pips)`
      : '';

  const outcomeLine =
    closedCount > 0
      ? `• Record: ${wins}W / ${losses}L (${winRatePct}% Win Rate)${
          tp1Secured > 0 ? ` · ${tp1Secured} TP1 Secured` : ''
        }`
      : `• TP1 Secured: ${tp1Secured} setup(s) locked in profit`;

  return [
    `📈 ${scopeLabel}`,
    outcomeLine,
    `• Net Result: ${formattedNet}`,
    topPairLine,
  ]
    .filter(Boolean)
    .join('\n');
}

const WEEKDAY_SHORT_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function getZonedDateParts(ms: number, timezone: string): {
  year: number;
  month: number;
  day: number;
  weekday: number;
  hour: number;
  minute: number;
} {
  const safeTz = isValidTimeZone(timezone) ? timezone : 'UTC';
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = fmt.formatToParts(new Date(ms));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  const hourRaw = Number(get('hour'));
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    weekday: WEEKDAY_SHORT_MAP[get('weekday')] ?? 0,
    hour: hourRaw === 24 ? 0 : hourRaw,
    minute: Number(get('minute')),
  };
}

export function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function zonedWallClockToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone: string
): number {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const p1 = getZonedDateParts(utcGuess, timezone);
  const rendered1 = Date.UTC(p1.year, p1.month - 1, p1.day, p1.hour, p1.minute, 0, 0);
  const adjusted1 = utcGuess - (rendered1 - utcGuess);

  // Second pass handles DST transition boundaries accurately
  const p2 = getZonedDateParts(adjusted1, timezone);
  const rendered2 = Date.UTC(p2.year, p2.month - 1, p2.day, p2.hour, p2.minute, 0, 0);
  return adjusted1 - (rendered2 - adjusted1);
}

export function parseTimeOfDay(raw: string): { hour: number; minute: number } {
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return { hour: 9, minute: 0 };
  const hour = Math.min(23, Math.max(0, Number(match[1])));
  const minute = Math.min(59, Math.max(0, Number(match[2])));
  return { hour, minute };
}

export function computeNextRunAtMs(params: {
  nowMs?: number;
  frequency: CampaignFrequency;
  intervalDays: number;
  dayOfWeek: number;
  timeOfDay: string;
  timezone: string;
  afterSend?: boolean;
}): number {
  const nowMs = params.nowMs ?? Date.now();
  const safeTz = isValidTimeZone(params.timezone) ? params.timezone : 'UTC';
  const { hour, minute } = parseTimeOfDay(params.timeOfDay);
  const safeDayOfWeek = Math.min(6, Math.max(0, Math.round(params.dayOfWeek)));
  const safeInterval = Math.min(90, Math.max(1, Math.round(params.intervalDays || 7)));

  const localNow = getZonedDateParts(nowMs, safeTz);

  const buildForDayOffset = (offsetDays: number): number => {
    const targetUtcDate = new Date(
      Date.UTC(localNow.year, localNow.month - 1, localNow.day + offsetDays)
    );
    return zonedWallClockToUtcMs(
      targetUtcDate.getUTCFullYear(),
      targetUtcDate.getUTCMonth() + 1,
      targetUtcDate.getUTCDate(),
      hour,
      minute,
      safeTz
    );
  };

  if (params.frequency === 'WEEKLY') {
    let deltaDays = (safeDayOfWeek - localNow.weekday + 7) % 7;
    if (params.afterSend && deltaDays === 0) {
      deltaDays = 7;
    }
    let candidate = buildForDayOffset(deltaDays);
    if (candidate <= nowMs + 1000) {
      candidate = buildForDayOffset(deltaDays + 7);
    }
    return candidate;
  }

  if (params.frequency === 'DAILY') {
    let candidate = buildForDayOffset(params.afterSend ? 1 : 0);
    if (candidate <= nowMs + 1000) {
      candidate = buildForDayOffset(1);
    }
    return candidate;
  }

  // EVERY_N_DAYS
  if (params.afterSend) {
    return buildForDayOffset(safeInterval);
  }
  let candidate = buildForDayOffset(0);
  if (candidate <= nowMs + 1000) {
    candidate = buildForDayOffset(safeInterval);
  }
  return candidate;
}

export function formatScheduledTime(ms: number, timezone: string): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const safeTz = isValidTimeZone(timezone) ? timezone : 'UTC';
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: safeTz,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toUTCString();
  }
}

export function buildFormattedCampaignAlert(input: {
  category: CampaignCategory;
  title: string;
  body: string;
  ctaLabel?: string;
  ctaUrl?: string;
}): {
  headline: string;
  htmlText: string;
  plainText: string;
} {
  const meta = CAMPAIGN_CATEGORY_META[input.category] ?? CAMPAIGN_CATEGORY_META.BROKER_RECOMMENDATION;
  const cleanTitle = input.title.trim();
  const cleanBody = input.body.trim();
  const cleanCtaLabel = (input.ctaLabel || '').trim() || 'Learn More';
  const cleanCtaUrl = (input.ctaUrl || '').trim();
  const hasCta = /^https:\/\/[^\s]+$/i.test(cleanCtaUrl);

  const headline = `${meta.label}: ${cleanTitle}`.slice(0, 160);

  const htmlSections = [
    `${meta.badge} <b>FBM FOREX — ${escapeTelegramHtml(meta.heading)}</b>`,
    `<b>${escapeTelegramHtml(cleanTitle)}</b>`,
    escapeTelegramHtml(cleanBody),
    hasCta
      ? `👉 <a href="${escapeTelegramHtml(cleanCtaUrl)}">${escapeTelegramHtml(cleanCtaLabel)}</a>`
      : '',
  ].filter(Boolean);

  const plainSections = [
    `FBM FOREX — ${meta.heading}`,
    cleanTitle,
    cleanBody,
    hasCta ? `${cleanCtaLabel}: ${cleanCtaUrl}` : '',
  ].filter(Boolean);

  return {
    headline,
    htmlText: htmlSections.join('\n\n'),
    plainText: plainSections.join('\n\n'),
  };
}

export function buildGoogleAppsScriptCode(
  campaign: ScheduledCampaign,
  messages: ScheduledCampaignMessage[]
): string {
  const activeMsgs = messages.filter((m) => m.active);
  const pool = activeMsgs.length > 0 ? activeMsgs : messages;
  const meta = CAMPAIGN_CATEGORY_META[campaign.category] ?? CAMPAIGN_CATEGORY_META.BROKER_RECOMMENDATION;
  const { hour, minute } = parseTimeOfDay(campaign.timeOfDay);
  const dayOption =
    DAY_OF_WEEK_OPTIONS.find((d) => d.value === campaign.dayOfWeek) ??
    DAY_OF_WEEK_OPTIONS[0];
  const safeTz = isValidTimeZone(campaign.timezone) ? campaign.timezone : 'UTC';
  const safeInterval = Math.min(90, Math.max(1, Math.round(campaign.intervalDays || 7)));

  const serializedPool = JSON.stringify(
    pool.map((m) => ({
      title: m.title,
      body: m.body,
      ctaLabel: m.ctaLabel || '',
      ctaUrl: m.ctaUrl || '',
      imageUrl: m.imageUrl || '',
    })),
    null,
    2
  );

  const triggerBuilderLines =
    campaign.frequency === 'WEEKLY'
      ? [
          `    .onWeekDay(ScriptApp.WeekDay.${dayOption.gasEnum})`,
          `    .atHour(${hour})`,
          `    .nearMinute(${minute})`,
          `    .inTimezone(${JSON.stringify(safeTz)})`,
        ].join('\n')
      : campaign.frequency === 'DAILY'
      ? [
          `    .everyDays(1)`,
          `    .atHour(${hour})`,
          `    .nearMinute(${minute})`,
          `    .inTimezone(${JSON.stringify(safeTz)})`,
        ].join('\n')
      : [
          `    .everyDays(${safeInterval})`,
          `    .atHour(${hour})`,
          `    .nearMinute(${minute})`,
          `    .inTimezone(${JSON.stringify(safeTz)})`,
        ].join('\n');

  return `/**
 * fbm forex — 24/7 Free Automated Telegram Rotation Script
 * Campaign: ${campaign.name.replace(/\*\//g, '')} (${meta.label})
 *
 * Setup (takes ~2 minutes):
 * 1. Open https://script.google.com and create a New Project.
 * 2. Paste this entire script and replace BOT_TOKEN and CHAT_ID below.
 * 3. Select "installScheduleTrigger" in the top toolbar and click Run once to authorize.
 *    (Optional: run "sendNextScheduledBroadcast" once to verify an instant Telegram send.)
 */

const BOT_TOKEN = 'PASTE_YOUR_TELEGRAM_BOT_TOKEN_HERE';
const CHAT_ID = 'PASTE_YOUR_TELEGRAM_CHAT_ID_HERE';
const CAMPAIGN_BADGE = ${JSON.stringify(meta.badge)};
const CAMPAIGN_HEADING = ${JSON.stringify(meta.heading)};
const PROP_KEY = 'FBM_ROTATION_IDX_' + ${JSON.stringify(campaign.id)};

const MESSAGES = ${serializedPool};

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sendNextScheduledBroadcast() {
  if (!BOT_TOKEN || BOT_TOKEN.indexOf('PASTE_') === 0 || !CHAT_ID || CHAT_ID.indexOf('PASTE_') === 0) {
    throw new Error('Please set your Telegram BOT_TOKEN and CHAT_ID before running.');
  }
  if (!MESSAGES.length) {
    Logger.log('No messages configured in rotation pool.');
    return;
  }

  const props = PropertiesService.getScriptProperties();
  const currentIdx = Number(props.getProperty(PROP_KEY) || '${campaign.nextIndex || 0}') || 0;
  const item = MESSAGES[currentIdx % MESSAGES.length];

  const hasCta = /^https:\\/\\/[^\\s]+$/i.test(item.ctaUrl || '');
  const ctaLabel = (item.ctaLabel || 'Open Broker Link').trim();
  const lines = [
    CAMPAIGN_BADGE + ' <b>FBM FOREX — ' + escapeHtml(CAMPAIGN_HEADING) + '</b>',
    '<b>' + escapeHtml(item.title) + '</b>',
    escapeHtml(item.body)
  ];
  if (hasCta) {
    lines.push('👉 <a href="' + escapeHtml(item.ctaUrl) + '">' + escapeHtml(ctaLabel) + '</a>');
  }
  const htmlText = lines.join('\\n\\n');
  const replyMarkup = hasCta
    ? { inline_keyboard: [[{ text: ctaLabel, url: item.ctaUrl }]] }
    : undefined;

  const hasImage = /^https:\\/\\/[^\\s]+$/i.test(item.imageUrl || '') && htmlText.length <= 1024;
  let sentOk = false;

  if (hasImage) {
    const photoPayload = {
      chat_id: CHAT_ID,
      photo: item.imageUrl,
      caption: htmlText,
      parse_mode: 'HTML'
    };
    if (replyMarkup) photoPayload.reply_markup = replyMarkup;
    const resp = UrlFetchApp.fetch('https://api.telegram.org/bot' + encodeURIComponent(BOT_TOKEN) + '/sendPhoto', {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(photoPayload),
      muteHttpExceptions: true
    });
    sentOk = resp.getResponseCode() >= 200 && resp.getResponseCode() < 300;
  }

  if (!sentOk) {
    const msgPayload = {
      chat_id: CHAT_ID,
      text: htmlText,
      parse_mode: 'HTML',
      disable_web_page_preview: true
    };
    if (replyMarkup) msgPayload.reply_markup = replyMarkup;
    const resp = UrlFetchApp.fetch('https://api.telegram.org/bot' + encodeURIComponent(BOT_TOKEN) + '/sendMessage', {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(msgPayload),
      muteHttpExceptions: true
    });
    if (resp.getResponseCode() < 200 || resp.getResponseCode() >= 300) {
      throw new Error('Telegram API error: ' + resp.getContentText());
    }
  }

  const nextIdx = (currentIdx + 1) % MESSAGES.length;
  props.setProperty(PROP_KEY, String(nextIdx));
  Logger.log('Sent rotation message #' + ((currentIdx % MESSAGES.length) + 1) + ': ' + item.title);
}

function installScheduleTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === 'sendNextScheduledBroadcast') {
      ScriptApp.deleteTrigger(trigger);
    }
  });

  ScriptApp.newTrigger('sendNextScheduledBroadcast')
    .timeBased()
${triggerBuilderLines}
    .create();

  Logger.log('Installed 24/7 schedule trigger successfully.');
}
`;
}
