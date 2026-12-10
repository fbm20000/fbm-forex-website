import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SITE_THEME_SETTINGS,
  THEME_PRESETS,
  THEME_COLOR_MODE_STORAGE_KEY,
  getThemeColorsForMode,
  getThemePreviewId,
  localDateTimeToEpoch,
  parseSiteThemeSettings,
  persistSiteThemeSettings,
  readThemeColorMode,
  resolveActiveTheme,
  selectCustomThemeColorForPreview,
  selectThemePresetForPreview,
  validateThemeSettings,
  writeThemeColorMode,
} from './dynamicTheme.js';
import type { SiteThemeSettings } from './dynamicTheme.js';

function settings(overrides: Partial<SiteThemeSettings>): SiteThemeSettings {
  return {
    ...DEFAULT_SITE_THEME_SETTINGS,
    ...overrides,
  };
}

function contrastRatio(first: string, second: string): number {
  const luminance = (color: string) => {
    const channels = color.slice(1).match(/../g);
    assert.ok(channels);
    const [red, green, blue] = channels
      .map((channel) => parseInt(channel, 16) / 255)
      .map((channel) =>
        channel <= 0.04045
          ? channel / 12.92
          : ((channel + 0.055) / 1.055) ** 2.4
      );
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const firstLuminance = luminance(first);
  const secondLuminance = luminance(second);
  return (
    (Math.max(firstLuminance, secondLuminance) + 0.05) /
    (Math.min(firstLuminance, secondLuminance) + 0.05)
  );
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

test('selecting a preset updates the immediate preview without changing schedule mode', () => {
  const scheduled = settings({
    mode: 'scheduled',
    scheduledTheme: {
      ...DEFAULT_SITE_THEME_SETTINGS.scheduledTheme,
      themeId: 'platinum-silver',
    },
  });
  const selection = selectThemePresetForPreview(scheduled, 'emerald-green');

  assert.equal(selection.previewThemeId, 'emerald-green');
  assert.equal(selection.settings.manualThemeId, 'emerald-green');
  assert.equal(selection.settings.mode, 'scheduled');
  assert.equal(getThemePreviewId(selection.settings), 'platinum-silver');
});

test('editing a custom color immediately selects the custom preview', () => {
  const selection = selectCustomThemeColorForPreview(
    DEFAULT_SITE_THEME_SETTINGS,
    'accent',
    '#7954C7'
  );
  assert.equal(selection.previewThemeId, 'custom');
  assert.equal(selection.settings.manualThemeId, 'custom');
  assert.equal(selection.settings.customTheme.colors.accent, '#7954C7');
});

test('persists validated theme settings and resolves them after synchronization', async () => {
  const selection = selectThemePresetForPreview(
    DEFAULT_SITE_THEME_SETTINGS,
    'royal-blue'
  ).settings;
  let persisted: SiteThemeSettings | null = null;
  await persistSiteThemeSettings(selection, async (document) => {
    persisted = document;
  });

  assert.ok(persisted);
  const synchronized = parseSiteThemeSettings(persisted);
  assert.equal(synchronized.manualThemeId, 'royal-blue');
  assert.equal(resolveActiveTheme(synchronized, Date.now()).id, 'royal-blue');
});

test('light and dark preference persists locally without changing shared theme settings', () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
  const sharedSettings = { ...DEFAULT_SITE_THEME_SETTINGS };
  assert.equal(readThemeColorMode(storage), 'dark');

  writeThemeColorMode('light', storage);
  assert.equal(values.get(THEME_COLOR_MODE_STORAGE_KEY), 'light');
  assert.equal(readThemeColorMode(storage), 'light');
  assert.equal(sharedSettings.mode, 'manual');
  assert.equal(sharedSettings.manualThemeId, 'champagne-gold');

  const lightColors = getThemeColorsForMode(
    THEME_PRESETS[0].colors,
    'light'
  );
  const darkColors = getThemeColorsForMode(
    THEME_PRESETS[0].colors,
    'dark'
  );
  assert.equal(lightColors.background, '#F4F2ED');
  assert.notEqual(lightColors.accent, darkColors.accent);
  assert.equal(darkColors.accent, THEME_PRESETS[0].colors.accent);

  for (const preset of THEME_PRESETS) {
    const colors = getThemeColorsForMode(preset.colors, 'light');
    assert.ok(contrastRatio(colors.accent, colors.background) >= 4.5);
    assert.ok(contrastRatio(colors.accentHover, colors.background) >= 4.5);
  }
});
