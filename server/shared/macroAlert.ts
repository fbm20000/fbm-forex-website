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

function formatUtcTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Time TBD';
  const formatted = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  }).format(date);
  return `${formatted} UTC`;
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
  const scheduledAt = formatUtcTime(input.scheduledAt);
  const forecast = input.forecast || '—';
  const previous = input.previous || '—';
  const tradingNotice = input.pauseTrading
    ? '⏸ Signals paused near release.'
    : '';
  const lines = [
    `📅 <b>FBM FOREX · MACRO ALERT</b>`,
    `<b>${escapeHtml(currency)} · ${escapeHtml(impact)}</b>`,
    `<b>${escapeHtml(title)}</b>`,
    `🕒 ${escapeHtml(scheduledAt)}`,
    `Forecast: ${escapeHtml(forecast)} · Previous: ${escapeHtml(previous)}`,
    tradingNotice,
  ].filter(Boolean);
  const plainLines = [
    '📅 FBM FOREX · MACRO ALERT',
    `${currency} · ${impact}`,
    title,
    `🕒 ${scheduledAt}`,
    `Forecast: ${forecast} · Previous: ${previous}`,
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
