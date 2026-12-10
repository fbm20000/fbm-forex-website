import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Clock3, Palette, RotateCcw, Save } from 'lucide-react';
import {
  DEFAULT_SITE_THEME_SETTINGS,
  THEME_PRESETS,
  getThemeDefinition,
  getThemeColorsForMode,
  getThemePreviewId,
  selectCustomThemeColorForPreview,
  selectThemePresetForPreview,
  validateThemeSettings,
} from '../utils/dynamicTheme';
import type {
  SiteThemeSettings,
  ThemeColorMode,
  ThemeColors,
  ThemeDefinition,
  ThemeMode,
} from '../utils/dynamicTheme';

interface OwnerAppearanceViewProps {
  settings: SiteThemeSettings;
  activeTheme: ThemeDefinition;
  colorMode: ThemeColorMode;
  isSaving: boolean;
  saveError: string | null;
  loadError: string | null;
  clockSyncError: string | null;
  onApply: (settings: SiteThemeSettings) => Promise<void>;
  onRestoreDefault: () => Promise<void>;
}

const TIMEZONE_SUGGESTIONS = [
  'Africa/Accra',
  'UTC',
  'Europe/London',
  'America/New_York',
  'America/Los_Angeles',
  'Asia/Dubai',
  'Asia/Tokyo',
  'Australia/Sydney',
];

const COLOR_FIELDS: { key: keyof ThemeColors; label: string }[] = [
  { key: 'accent', label: 'Accent' },
  { key: 'accentHover', label: 'Accent hover' },
  { key: 'background', label: 'Background' },
  { key: 'surface', label: 'Surface' },
  { key: 'surfaceElevated', label: 'Elevated surface' },
  { key: 'text', label: 'Primary text' },
  { key: 'muted', label: 'Muted text' },
  { key: 'border', label: 'Border accent' },
  { key: 'buttonText', label: 'Button text' },
];

function themeOptions(customTheme: ThemeDefinition): ThemeDefinition[] {
  return [...THEME_PRESETS, customTheme];
}

function themeStyle(colors: ThemeColors): React.CSSProperties {
  return {
    '--color-accent': colors.accent,
    '--color-accent-hover': colors.accentHover,
    '--color-background': colors.background,
    '--color-surface': colors.surface,
    '--color-surface-elevated': colors.surfaceElevated,
    '--color-text': colors.text,
    '--color-muted': colors.muted,
    '--color-border-accent': colors.border,
    '--color-border': `color-mix(in srgb, ${colors.border} 18%, transparent)`,
    '--color-border-strong': `color-mix(in srgb, ${colors.border} 40%, transparent)`,
    '--color-button-text': colors.buttonText,
    '--fbm-canvas': colors.background,
    '--fbm-surface': colors.surface,
    '--fbm-card': colors.surfaceElevated,
    '--fbm-gold': colors.accent,
    '--fbm-gold-soft': colors.accentHover,
    '--fbm-text': colors.text,
    '--fbm-text-muted': colors.muted,
  } as React.CSSProperties;
}

export const OwnerAppearanceView: React.FC<OwnerAppearanceViewProps> = ({
  settings,
  activeTheme,
  colorMode,
  isSaving,
  saveError,
  loadError,
  clockSyncError,
  onApply,
  onRestoreDefault,
}) => {
  const [draft, setDraft] = useState(settings);
  const [previewThemeId, setPreviewThemeId] = useState(() =>
    getThemePreviewId(settings)
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);

  useEffect(() => {
    setDraft(settings);
    setPreviewThemeId(getThemePreviewId(settings));
  }, [settings]);

  const options = useMemo(
    () => themeOptions(draft.customTheme),
    [draft.customTheme]
  );
  const previewTheme = useMemo(() => {
    return getThemeDefinition(previewThemeId, draft.customTheme);
  }, [draft.customTheme, previewThemeId]);
  const editorTheme = useMemo(
    () => getThemeDefinition(draft.manualThemeId, draft.customTheme),
    [draft.customTheme, draft.manualThemeId]
  );

  const updateThemeColors = (key: keyof ThemeColors, value: string) => {
    const selection = selectCustomThemeColorForPreview(draft, key, value);
    setDraft(selection.settings);
    setPreviewThemeId(selection.previewThemeId);
    setValidationError(null);
  };

  const changeMode = (mode: ThemeMode) => {
    setDraft((current) => ({ ...current, mode }));
    setPreviewThemeId(getThemePreviewId({ ...draft, mode }));
    setValidationError(null);
  };

  const toggleMonthlyTheme = (themeId: string) => {
    const currentIds = draft.monthlyRotation.themeIds;
    const themeIds = currentIds.includes(themeId)
      ? currentIds.filter((id) => id !== themeId)
      : [...currentIds, themeId];
    setDraft((current) => ({
      ...current,
      monthlyRotation: { ...current.monthlyRotation, themeIds },
    }));
    setPreviewThemeId(
      themeIds[0] ?? draft.manualThemeId
    );
    setValidationError(null);
  };

  const moveMonthlyTheme = (themeId: string, direction: 'up' | 'down') => {
    const themeIds = [...draft.monthlyRotation.themeIds];
    const index = themeIds.indexOf(themeId);
    const nextIndex = index + (direction === 'up' ? -1 : 1);
    if (index < 0 || nextIndex < 0 || nextIndex >= themeIds.length) return;
    [themeIds[index], themeIds[nextIndex]] = [
      themeIds[nextIndex],
      themeIds[index],
    ];
    setDraft((current) => ({
      ...current,
      monthlyRotation: { ...current.monthlyRotation, themeIds },
    }));
    setPreviewThemeId(themeIds[0]);
  };

  const handleApply = async () => {
    setValidationError(null);
    try {
      validateThemeSettings(draft);
      await onApply(draft);
    } catch (error) {
      setValidationError(
        error instanceof Error ? error.message : 'Unable to apply theme settings.'
      );
    }
  };

  const handleRestoreDefault = async () => {
    if (!window.confirm('Restore the default Champagne Gold theme for everyone?')) {
      return;
    }
    setRestoreError(null);
    setIsRestoring(true);
    try {
      await onRestoreDefault();
      setDraft(DEFAULT_SITE_THEME_SETTINGS);
    } catch (error) {
      setRestoreError(
        error instanceof Error ? error.message : 'Unable to restore the default theme.'
      );
    } finally {
      setIsRestoring(false);
    }
  };

  const updateScheduled = (
    field: keyof SiteThemeSettings['scheduledTheme'],
    value: string
  ) => {
    setDraft((current) => ({
      ...current,
      scheduledTheme: { ...current.scheduledTheme, [field]: value },
    }));
    setValidationError(null);
  };

  const updateMonthly = (
    field: keyof SiteThemeSettings['monthlyRotation'],
    value: string
  ) => {
    setDraft((current) => ({
      ...current,
      monthlyRotation: { ...current.monthlyRotation, [field]: value },
    }));
    setValidationError(null);
  };

  return (
    <section className="space-y-6" aria-labelledby="appearance-heading">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[var(--color-accent)]">
            <Palette className="h-4 w-4" aria-hidden="true" />
            <span className="text-[10px] font-bold uppercase tracking-[0.18em]">
              Global appearance
            </span>
          </div>
          <h2
            id="appearance-heading"
            className="mt-2 text-xl font-semibold text-[var(--color-text)]"
          >
            Appearance &amp; Themes
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-[var(--color-muted)]">
            Changes are saved to the shared site settings. Visitors see the same
            active theme on every device.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleRestoreDefault()}
            disabled={isSaving || isRestoring}
            className="inline-flex min-h-10 items-center gap-2 rounded-md border border-[var(--color-border)] px-3 text-xs font-semibold text-[var(--color-muted)] hover:text-[var(--color-text)] disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            {isRestoring ? 'Restoring…' : 'Restore Default'}
          </button>
          <button
            type="button"
            onClick={() => void handleApply()}
            disabled={isSaving || isRestoring}
            className="inline-flex min-h-10 items-center gap-2 rounded-md bg-[var(--color-accent)] px-4 text-xs font-bold text-[var(--color-button-text)] hover:bg-[var(--color-accent-hover)] disabled:opacity-50"
          >
            {isSaving ? (
              <Clock3 className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
            ) : (
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {isSaving ? 'Applying…' : 'Apply Theme'}
          </button>
        </div>
      </header>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.65fr)]">
        <div className="space-y-5">
          <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5">
            <div className="mb-4">
              <h3 className="text-sm font-semibold text-[var(--color-text)]">
                Theme presets
              </h3>
              <p className="mt-1 text-xs text-[var(--color-muted)]">
                Choose a palette or edit its colors to create a custom theme.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              {THEME_PRESETS.map((preset) => {
                const selected = draft.manualThemeId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      const selection = selectThemePresetForPreview(
                        draft,
                        preset.id
                      );
                      setDraft(selection.settings);
                      setPreviewThemeId(selection.previewThemeId);
                      setValidationError(null);
                    }}
                    aria-pressed={selected}
                    className={`rounded-md border p-3 text-left transition-colors ${
                      selected
                        ? 'border-[var(--color-accent)]'
                        : 'border-[var(--color-border)] hover:border-[var(--color-accent)]'
                    }`}
                  >
                    <span
                      className="mb-3 block h-10 rounded"
                      style={{
                        background: preset.colors.background,
                        border: `1px solid ${preset.colors.border}`,
                      }}
                    >
                      <span
                        className="ml-2 mt-2 block h-5 w-12 rounded-sm"
                        style={{ background: preset.colors.accent }}
                      />
                    </span>
                    <span className="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--color-text)]">
                      {preset.name}
                      {selected && (
                        <Check
                          className="h-3.5 w-3.5 text-[var(--color-accent)]"
                          aria-label="Selected"
                        />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5">
            <div className="mb-4">
              <h3 className="text-sm font-semibold text-[var(--color-text)]">
                Custom colors
              </h3>
              <p className="mt-1 text-xs text-[var(--color-muted)]">
                Editing a color creates the Custom theme without changing the saved
                global palette until Apply Theme is selected.
              </p>
            </div>
            <label className="mb-4 block max-w-sm text-xs font-medium text-[var(--color-muted)]">
              Custom theme name
              <input
                value={
                  draft.manualThemeId === 'custom'
                    ? draft.customTheme.name
                    : `${editorTheme.name} Custom`
                }
                maxLength={40}
                onChange={(event) => {
                  const name = event.target.value;
                  setDraft((current) => {
                    const source = getThemeDefinition(
                      current.manualThemeId,
                      current.customTheme
                    );
                    return {
                      ...current,
                      manualThemeId: 'custom',
                      customTheme: {
                        id: 'custom',
                        name,
                        colors:
                          current.manualThemeId === 'custom'
                            ? current.customTheme.colors
                            : { ...source.colors },
                      },
                    };
                  });
                  setPreviewThemeId('custom');
                  setValidationError(null);
                }}
                className="mt-1.5 min-h-10 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-sm text-[var(--color-text)] outline-none focus:border-[var(--color-accent)]"
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {COLOR_FIELDS.map(({ key, label }) => (
                <label
                  key={key}
                  className="flex items-center justify-between gap-3 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2.5 text-xs text-[var(--color-text)]"
                >
                  <span>{label}</span>
                  <span className="flex items-center gap-2">
                    <code className="text-[10px] text-[var(--color-muted)]">
                      {editorTheme.colors[key]}
                    </code>
                    <input
                      type="color"
                      aria-label={label}
                      value={editorTheme.colors[key]}
                      onChange={(event) =>
                        updateThemeColors(key, event.target.value.toUpperCase())
                      }
                      className="h-7 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                  </span>
                </label>
              ))}
            </div>
          </section>

          <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5">
            <div className="mb-4">
              <h3 className="text-sm font-semibold text-[var(--color-text)]">
                Activation mode
              </h3>
              <p className="mt-1 text-xs text-[var(--color-muted)]">
                Scheduled changes are resolved from the saved schedule and an
                authoritative server clock.
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              {(
                [
                  ['manual', 'Manual', 'Use the selected theme until changed.'],
                  ['monthly', 'Monthly rotation', 'Rotate in the selected order.'],
                  ['scheduled', 'Scheduled', 'Activate a theme on a schedule.'],
                ] as const
              ).map(([mode, label, description]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => changeMode(mode)}
                  aria-pressed={draft.mode === mode}
                  className={`rounded-md border p-3 text-left ${
                    draft.mode === mode
                      ? 'border-[var(--color-accent)] bg-[var(--color-surface-elevated)]'
                      : 'border-[var(--color-border)]'
                  }`}
                >
                  <span className="block text-xs font-semibold text-[var(--color-text)]">
                    {label}
                  </span>
                  <span className="mt-1 block text-[11px] leading-4 text-[var(--color-muted)]">
                    {description}
                  </span>
                </button>
              ))}
            </div>

            {draft.mode === 'manual' && (
              <label className="mt-4 block max-w-sm text-xs font-medium text-[var(--color-muted)]">
                Theme to use
                <select
                  value={draft.manualThemeId}
                  onChange={(event) => {
                    const themeId = event.target.value;
                    const selection = selectThemePresetForPreview(draft, themeId);
                    setDraft(selection.settings);
                    setPreviewThemeId(selection.previewThemeId);
                  }}
                  className="mt-1.5 min-h-10 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-sm text-[var(--color-text)]"
                >
                  {options.map((theme) => (
                    <option key={theme.id} value={theme.id}>
                      {theme.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {draft.mode === 'monthly' && (
              <div className="mt-5 space-y-4">
                <fieldset>
                  <legend className="mb-2 text-xs font-medium text-[var(--color-muted)]">
                    Rotation order
                  </legend>
                  <div className="space-y-2">
                    {options.map((theme) => {
                      const index = draft.monthlyRotation.themeIds.indexOf(theme.id);
                      return (
                        <div
                          key={theme.id}
                          className="flex min-h-10 items-center gap-2 rounded-md border border-[var(--color-border)] px-3"
                        >
                          <input
                            type="checkbox"
                            checked={index >= 0}
                            onChange={() => toggleMonthlyTheme(theme.id)}
                            aria-label={`Include ${theme.name} in monthly rotation`}
                            className="accent-[var(--color-accent)]"
                          />
                          <span className="flex-1 text-xs text-[var(--color-text)]">
                            {theme.name}
                          </span>
                          {index >= 0 && (
                            <>
                              <span className="text-[10px] text-[var(--color-muted)]">
                                {index + 1}
                              </span>
                              <button
                                type="button"
                                disabled={index === 0}
                                onClick={() => moveMonthlyTheme(theme.id, 'up')}
                                aria-label={`Move ${theme.name} earlier`}
                                className="rounded p-1 text-[var(--color-muted)] disabled:opacity-30"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={index === draft.monthlyRotation.themeIds.length - 1}
                                onClick={() => moveMonthlyTheme(theme.id, 'down')}
                                aria-label={`Move ${theme.name} later`}
                                className="rounded p-1 text-[var(--color-muted)] disabled:opacity-30"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </fieldset>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-medium text-[var(--color-muted)]">
                    Rotation begins
                    <input
                      type="datetime-local"
                      value={draft.monthlyRotation.startsAtLocal}
                      onChange={(event) =>
                        updateMonthly('startsAtLocal', event.target.value)
                      }
                      className="mt-1.5 min-h-10 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-sm text-[var(--color-text)]"
                    />
                  </label>
                  <TimezoneField
                    label="Timezone"
                    value={draft.monthlyRotation.timezone}
                    onChange={(value) => updateMonthly('timezone', value)}
                  />
                </div>
                <p className="text-[11px] leading-4 text-[var(--color-muted)]">
                  The first theme starts at the configured date and time. The
                  sequence advances at the beginning of each following month in
                  the selected timezone.
                </p>
                {clockSyncError && (
                  <p
                    role="status"
                    className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
                  >
                    Server clock synchronization failed. Rotation is using the
                    latest available server time and may be delayed:{' '}
                    {clockSyncError}
                  </p>
                )}
              </div>
            )}

            {draft.mode === 'scheduled' && (
              <div className="mt-5 space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-medium text-[var(--color-muted)]">
                    Theme to activate
                    <select
                      value={draft.scheduledTheme.themeId}
                      onChange={(event) => {
                        const themeId = event.target.value;
                        updateScheduled('themeId', themeId);
                        setPreviewThemeId(themeId);
                      }}
                      className="mt-1.5 min-h-10 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-sm text-[var(--color-text)]"
                    >
                      {options.map((theme) => (
                        <option key={theme.id} value={theme.id}>
                          {theme.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <TimezoneField
                    label="Timezone"
                    value={draft.scheduledTheme.timezone}
                    onChange={(value) => updateScheduled('timezone', value)}
                  />
                  <label className="text-xs font-medium text-[var(--color-muted)]">
                    Start date and time
                    <input
                      type="datetime-local"
                      value={draft.scheduledTheme.startsAtLocal}
                      onChange={(event) =>
                        updateScheduled('startsAtLocal', event.target.value)
                      }
                      className="mt-1.5 min-h-10 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-sm text-[var(--color-text)]"
                    />
                  </label>
                  <label className="text-xs font-medium text-[var(--color-muted)]">
                    End date and time (optional)
                    <input
                      type="datetime-local"
                      value={draft.scheduledTheme.endsAtLocal}
                      onChange={(event) =>
                        updateScheduled('endsAtLocal', event.target.value)
                      }
                      className="mt-1.5 min-h-10 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-sm text-[var(--color-text)]"
                    />
                  </label>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-medium text-[var(--color-muted)]">
                    Recurring schedule
                    <select
                      value={draft.scheduledTheme.recurrence}
                      onChange={(event) =>
                        updateScheduled(
                          'recurrence',
                          event.target.value as SiteThemeSettings['scheduledTheme']['recurrence']
                        )
                      }
                      className="mt-1.5 min-h-10 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-sm text-[var(--color-text)]"
                    >
                      <option value="none">Does not repeat</option>
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                      <option value="monthly">Monthly</option>
                    </select>
                  </label>
                  {draft.scheduledTheme.recurrence !== 'none' && (
                    <label className="text-xs font-medium text-[var(--color-muted)]">
                      Repeat until (optional)
                      <input
                        type="datetime-local"
                        value={draft.scheduledTheme.repeatUntilLocal}
                        onChange={(event) =>
                          updateScheduled('repeatUntilLocal', event.target.value)
                        }
                        className="mt-1.5 min-h-10 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-sm text-[var(--color-text)]"
                      />
                    </label>
                  )}
                </div>
                <p className="text-[11px] leading-4 text-[var(--color-muted)]">
                  A recurring start repeats at the same local time. If an end is
                  set, that duration applies to each occurrence; otherwise each
                  occurrence runs until the next one.
                </p>
                {clockSyncError && (
                  <p
                    role="status"
                    className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
                  >
                    Server clock synchronization failed. Scheduled activation
                    is using the latest available server time and may be
                    delayed: {clockSyncError}
                  </p>
                )}
              </div>
            )}
          </section>

          {(validationError || loadError || saveError || restoreError) && (
            <p
              role="alert"
              className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200"
            >
              {validationError || loadError || saveError || restoreError}
            </p>
          )}
        </div>

        <aside className="space-y-4">
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-[var(--color-muted)]">
                  Live preview
                </p>
                <h3 className="mt-1 text-sm font-semibold text-[var(--color-text)]">
                  {previewTheme.name}
                </h3>
              </div>
              <span className="rounded-full border border-[var(--color-border)] px-2.5 py-1 text-[10px] text-[var(--color-muted)]">
                Draft
              </span>
            </div>
            <div
              className="space-y-3 rounded-md border p-4"
              style={{
                ...themeStyle(
                  getThemeColorsForMode(previewTheme.colors, colorMode)
                ),
                background: 'var(--color-background)',
                borderColor: 'var(--color-border-accent)',
                color: 'var(--color-text)',
              }}
            >
              <div
                className="rounded-md border p-3"
                style={{
                  background: 'var(--color-surface)',
                  borderColor: 'var(--color-border-accent)',
                }}
              >
                <p className="text-[10px] uppercase tracking-[0.12em] text-[var(--color-muted)]">
                  FBM Forex / Market desk
                </p>
                <p className="mt-2 text-sm font-semibold">Institutional clarity.</p>
                <p className="mt-1 text-xs" style={{ color: 'var(--color-muted)' }}>
                  Your global theme preview across public and member pages.
                </p>
                <button
                  type="button"
                  className="mt-3 rounded px-3 py-2 text-xs font-bold"
                  style={{
                    background: 'var(--color-accent)',
                    color: 'var(--color-button-text)',
                  }}
                >
                  Primary action
                </button>
              </div>
              <div
                className="rounded-md border px-3 py-2 text-xs"
                style={{
                  background: 'var(--color-surface-elevated)',
                  borderColor: 'var(--color-border-accent)',
                  color: 'var(--color-text)',
                }}
              >
                <span style={{ color: 'var(--color-accent)' }}>EUR/USD</span>
                <span className="float-right" style={{ color: 'var(--color-muted)' }}>
                  Active theme sample
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-[var(--color-muted)]">
              Currently active
            </p>
            <div className="mt-2 flex items-center gap-2">
              <span
                className="h-3 w-3 rounded-full"
                style={{ background: activeTheme.colors.accent }}
              />
              <span className="text-sm font-semibold text-[var(--color-text)]">
                {activeTheme.name}
              </span>
            </div>
            <p className="mt-2 text-xs capitalize text-[var(--color-muted)]">
              {settings.mode.replace('-', ' ')} mode · shared across visitors
            </p>
          </div>
        </aside>
      </div>
    </section>
  );
};

const TimezoneField: React.FC<{
  label: string;
  value: string;
  onChange: (value: string) => void;
}> = ({ label, value, onChange }) => (
  <label className="text-xs font-medium text-[var(--color-muted)]">
    {label}
    <input
      list="fbm-theme-timezones"
      value={value}
      maxLength={64}
      onChange={(event) => onChange(event.target.value)}
      placeholder="Africa/Accra"
      className="mt-1.5 min-h-10 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-sm text-[var(--color-text)]"
    />
    <datalist id="fbm-theme-timezones">
      {TIMEZONE_SUGGESTIONS.map((timezone) => (
        <option key={timezone} value={timezone} />
      ))}
    </datalist>
  </label>
);
