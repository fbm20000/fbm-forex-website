import type { AlertPreferences, DeskAlertFeedItem } from '../types/trading.js';

export const DEFAULT_ALERT_PREFERENCES: AlertPreferences = {
  tradeAlerts: true,
  updateAlerts: true,
  liveQaAlerts: true,
  economicAlerts: true,
  symbols: [],
  quietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '07:00',
};

function isWithinQuietHours(
  preferences: AlertPreferences,
  now: Date
): boolean {
  if (!preferences.quietHoursEnabled) return false;
  const [startHour, startMinute] = preferences.quietHoursStart
    .split(':')
    .map(Number);
  const [endHour, endMinute] = preferences.quietHoursEnd.split(':').map(Number);
  const currentMinute = now.getHours() * 60 + now.getMinutes();
  const start = startHour * 60 + startMinute;
  const end = endHour * 60 + endMinute;

  if (start === end) return false;
  if (start < end) return currentMinute >= start && currentMinute < end;
  return currentMinute >= start || currentMinute < end;
}

export function shouldDeliverDeskAlert(
  item: Omit<DeskAlertFeedItem, 'read'>,
  preferences: AlertPreferences,
  now = new Date()
): boolean {
  if (isWithinQuietHours(preferences, now)) return false;

  if (item.kind === 'TRADE' && !preferences.tradeAlerts) return false;
  if (item.kind === 'UPDATE' && !preferences.updateAlerts) return false;
  if (item.kind === 'LIVE_QA' && !preferences.liveQaAlerts) return false;
  if (item.kind === 'ECONOMIC' && !preferences.economicAlerts) return false;

  if (preferences.symbols.length === 0 || !item.symbol) return true;

  const normalizedSymbol = item.symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (item.kind === 'ECONOMIC') {
    if (normalizedSymbol === 'ALL') return true;
    return preferences.symbols.some((symbol) =>
      symbol
        .toUpperCase()
        .split(/[\/_-]/)
        .some((currency) => currency === normalizedSymbol || currency === 'ALL')
    );
  }
  return preferences.symbols.some(
    (symbol) => symbol.toUpperCase().replace(/[^A-Z0-9]/g, '') === normalizedSymbol
  );
}

export function parseAlertPreferences(
  data: Record<string, unknown> | undefined
): AlertPreferences {
  if (!data) return DEFAULT_ALERT_PREFERENCES;
  const symbolsCsv =
    typeof data.symbolsCsv === 'string' ? data.symbolsCsv : '';
  return {
    tradeAlerts:
      typeof data.tradeAlerts === 'boolean'
        ? data.tradeAlerts
        : DEFAULT_ALERT_PREFERENCES.tradeAlerts,
    updateAlerts:
      typeof data.updateAlerts === 'boolean'
        ? data.updateAlerts
        : DEFAULT_ALERT_PREFERENCES.updateAlerts,
    liveQaAlerts:
      typeof data.liveQaAlerts === 'boolean'
        ? data.liveQaAlerts
        : DEFAULT_ALERT_PREFERENCES.liveQaAlerts,
    economicAlerts:
      typeof data.economicAlerts === 'boolean'
        ? data.economicAlerts
        : DEFAULT_ALERT_PREFERENCES.economicAlerts,
    symbols: symbolsCsv
      ? symbolsCsv
          .split(',')
          .map((symbol) => symbol.trim())
          .filter(Boolean)
          .slice(0, 30)
      : [],
    quietHoursEnabled:
      typeof data.quietHoursEnabled === 'boolean'
        ? data.quietHoursEnabled
        : DEFAULT_ALERT_PREFERENCES.quietHoursEnabled,
    quietHoursStart:
      typeof data.quietHoursStart === 'string' &&
      /^([01]\d|2[0-3]):[0-5]\d$/.test(data.quietHoursStart)
        ? data.quietHoursStart
        : DEFAULT_ALERT_PREFERENCES.quietHoursStart,
    quietHoursEnd:
      typeof data.quietHoursEnd === 'string' &&
      /^([01]\d|2[0-3]):[0-5]\d$/.test(data.quietHoursEnd)
        ? data.quietHoursEnd
        : DEFAULT_ALERT_PREFERENCES.quietHoursEnd,
  };
}
