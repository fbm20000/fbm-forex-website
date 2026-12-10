import { formatGhanaMacroTime } from '../../src/utils/economicCalendar.js';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character];
  });
}

function safeWebsiteUrl(value: string): string {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password
      ? url.toString()
      : '';
  } catch {
    return '';
  }
}

export function buildMacroEventAlertMessage(input: {
  currency: string;
  impact: string;
  title: string;
  scheduledAt: string;
  forecast: string;
  previous: string;
  pauseTrading: boolean;
  includeWebsiteLink: boolean;
  websiteUrl: string;
}): {
  htmlText: string;
  plainText: string;
  replyMarkup?: { inline_keyboard: Array<Array<{ text: string; url: string }>> };
} {
  const currency = input.currency || 'USD';
  const impact = input.impact || 'HIGH';
  const title = input.title;
  const scheduledAt = formatGhanaMacroTime(input.scheduledAt);
  const markets =
    currency === 'USD' ? 'USD pairs and XAUUSD (Gold)' : `${currency} markets`;
  const riskReminder =
    'Expect volatility; keep risk controlled and avoid impulsive entries.';
  const tradingNotice = input.pauseTrading
    ? '⏸ Signals paused near release.'
    : '';
  const lines = [
    `📅 <b>FBM FOREX · MACRO ALERT</b>`,
    `<b>${escapeHtml(currency)} · ${escapeHtml(impact)}</b>`,
    `<b>${escapeHtml(title)}</b>`,
    `🕒 Scheduled release: ${escapeHtml(scheduledAt)}`,
    `Markets to watch: ${escapeHtml(markets)}`,
    `⚠️ Risk reminder: ${escapeHtml(riskReminder)}`,
    tradingNotice,
  ].filter(Boolean);
  const plainLines = [
    '📅 FBM FOREX · MACRO ALERT',
    `${currency} · ${impact}`,
    title,
    `🕒 Scheduled release: ${scheduledAt}`,
    `Markets to watch: ${markets}`,
    `⚠️ Risk reminder: ${riskReminder}`,
    tradingNotice,
  ].filter(Boolean);
  const websiteUrl = input.includeWebsiteLink
    ? safeWebsiteUrl(input.websiteUrl)
    : '';

  return {
    htmlText: lines.join('\n'),
    plainText: plainLines.join('\n'),
    ...(websiteUrl
      ? {
          replyMarkup: {
            inline_keyboard: [[{ text: 'Open Website', url: websiteUrl }]],
          },
        }
      : {}),
  };
}
