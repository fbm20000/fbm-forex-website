import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SITE_THEME_SETTINGS,
  THEME_PRESETS,
  localDateTimeToEpoch,
  resolveActiveTheme,
  validateThemeSettings,
} from './dynamicTheme.js';
import type { SiteThemeSettings } from './dynamicTheme.js';

function settings(overrides: Partial<SiteThemeSettings>): SiteThemeSettings {
  return {
    ...DEFAULT_SITE_THEME_SETTINGS,
    ...overrides,
  };
}

test('resolves manual and monthly themes deterministically', () => {
  const manual = settings({ mode: 'manual', manualThemeId: 'rose-gold' });
  assert.equal(resolveActiveTheme(manual, Date.UTC(2026, 0, 1)).id, 'rose-gold');

  const monthly = settings({
    mode: 'monthly',
    monthlyRotation: {
      themeIds: ['platinum-silver', 'emerald-green'],
      startsAtLocal: '2026-01-15T10:00',
      timezone: 'Africa/Accra',
    },
  });
  assert.equal(
    resolveActiveTheme(monthly, Date.UTC(2026, 0, 15, 9, 59)).id,
    'champagne-gold'
  );
  assert.equal(
    resolveActiveTheme(monthly, Date.UTC(2026, 0, 15, 10)).id,
    'platinum-silver'
  );
  assert.equal(
    resolveActiveTheme(monthly, Date.UTC(2026, 1, 1)).id,
    'emerald-green'
  );
});

test('activates and expires a scheduled theme using its configured timezone', () => {
  const scheduled = settings({
    mode: 'scheduled',
    manualThemeId: 'champagne-gold',
    scheduledTheme: {
      themeId: 'copper',
      startsAtLocal: '2026-04-02T09:00',
      endsAtLocal: '2026-04-02T11:30',
      timezone: 'Africa/Accra',
      recurrence: 'none',
      repeatUntilLocal: '',
    },
  });
  assert.equal(
    resolveActiveTheme(scheduled, Date.UTC(2026, 3, 2, 8, 59)).id,
    'champagne-gold'
  );
  assert.equal(
    resolveActiveTheme(scheduled, Date.UTC(2026, 3, 2, 9)).id,
    'copper'
  );
  assert.equal(
    resolveActiveTheme(scheduled, Date.UTC(2026, 3, 2, 11, 30)).id,
    'champagne-gold'
  );
});

test('repeats recurring schedules in local time across daylight-saving changes', () => {
  const recurring = settings({
    mode: 'scheduled',
    scheduledTheme: {
      themeId: 'royal-blue',
      startsAtLocal: '2024-03-09T02:30',
      endsAtLocal: '2024-03-09T03:30',
      timezone: 'America/New_York',
      recurrence: 'daily',
      repeatUntilLocal: '',
    },
  });
  assert.equal(
    resolveActiveTheme(recurring, Date.parse('2024-03-10T07:15:00Z')).id,
    'champagne-gold'
  );
  assert.equal(
    resolveActiveTheme(recurring, Date.parse('2024-03-10T07:45:00Z')).id,
    'royal-blue'
  );
  assert.equal(
    resolveActiveTheme(recurring, Date.parse('2024-03-10T08:30:00Z')).id,
    'champagne-gold'
  );
});

test('resolves daylight-saving gaps forward and overlaps to the earlier instant', () => {
  assert.equal(
    localDateTimeToEpoch('2024-03-10T02:30', 'America/New_York'),
    Date.parse('2024-03-10T07:30:00Z')
  );
  assert.equal(
    localDateTimeToEpoch('2024-11-03T01:30', 'America/New_York'),
    Date.parse('2024-11-03T05:30:00Z')
  );
});

test('accepts readable preset palettes and rejects inaccessible custom colors', () => {
  for (const preset of THEME_PRESETS) {
    validateThemeSettings(
      settings({
        manualThemeId: 'custom',
        customTheme: { ...preset, id: 'custom' },
      })
    );
  }

  const lowContrast = settings({
    manualThemeId: 'custom',
    customTheme: {
      ...DEFAULT_SITE_THEME_SETTINGS.customTheme,
      colors: {
        ...DEFAULT_SITE_THEME_SETTINGS.customTheme.colors,
        text: '#FFFFFF',
        background: '#FFFFFF',
      },
    },
  });
  assert.throws(
    () => validateThemeSettings(lowContrast),
    /4.5:1 contrast ratio/
  );
});
