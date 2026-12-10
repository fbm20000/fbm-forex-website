export interface ThemeColors {
  accent: string;
  accentHover: string;
  background: string;
  surface: string;
  surfaceElevated: string;
  text: string;
  muted: string;
  border: string;
  buttonText: string;
}

export interface ThemeDefinition {
  id: string;
  name: string;
  colors: ThemeColors;
}

export type ThemeMode = 'manual' | 'monthly' | 'scheduled';
export type ThemeRecurrence = 'none' | 'daily' | 'weekly' | 'monthly';
export type ThemeColorMode = 'dark' | 'light';

export interface SiteThemeSettings {
  schemaVersion: 1;
  mode: ThemeMode;
  manualThemeId: string;
  customTheme: ThemeDefinition;
  monthlyRotation: {
    themeIds: string[];
    startsAtLocal: string;
    timezone: string;
  };
  scheduledTheme: {
    themeId: string;
    startsAtLocal: string;
    endsAtLocal: string;
    timezone: string;
    recurrence: ThemeRecurrence;
    repeatUntilLocal: string;
  };
}

const PRESETS: ThemeDefinition[] = [
  {
    id: 'champagne-gold',
    name: 'Champagne Gold',
    colors: {
      accent: '#D6B878',
      accentHover: '#BFA66A',
      background: '#08090B',
      surface: '#101114',
      surfaceElevated: '#151619',
      text: '#F5F2EA',
      muted: '#969696',
      border: '#D6B878',
      buttonText: '#11110F',
    },
  },
  {
    id: 'platinum-silver',
    name: 'Platinum Silver',
    colors: {
      accent: '#C7D0DA',
      accentHover: '#A9B4C1',
      background: '#080A0D',
      surface: '#101317',
      surfaceElevated: '#171B20',
      text: '#F2F4F7',
      muted: '#99A2AE',
      border: '#718092',
      buttonText: '#11151A',
    },
  },
  {
    id: 'emerald-green',
    name: 'Emerald Green',
    colors: {
      accent: '#58C99A',
      accentHover: '#3BAA7C',
      background: '#080D0B',
      surface: '#101815',
      surfaceElevated: '#15211B',
      text: '#F2F7F4',
      muted: '#9AA9A1',
      border: '#4C9C78',
      buttonText: '#07150F',
    },
  },
  {
    id: 'royal-blue',
    name: 'Royal Blue',
    colors: {
      accent: '#83A9FF',
      accentHover: '#668BE0',
      background: '#080B12',
      surface: '#111723',
      surfaceElevated: '#182133',
      text: '#F3F6FC',
      muted: '#9AA7BC',
      border: '#6685C2',
      buttonText: '#08101F',
    },
  },
  {
    id: 'copper',
    name: 'Copper',
    colors: {
      accent: '#D88B63',
      accentHover: '#BD704A',
      background: '#100B09',
      surface: '#191310',
      surfaceElevated: '#221914',
      text: '#F7F1EC',
      muted: '#AA9A90',
      border: '#A76A4D',
      buttonText: '#1A0E08',
    },
  },
  {
    id: 'rose-gold',
    name: 'Rose Gold',
    colors: {
      accent: '#DDA3A0',
      accentHover: '#C9827F',
      background: '#100A0C',
      surface: '#191114',
      surfaceElevated: '#23171B',
      text: '#F7F1F2',
      muted: '#AC989F',
      border: '#A97078',
      buttonText: '#1B0E12',
    },
  },
];

export const THEME_PRESETS: readonly ThemeDefinition[] = PRESETS;

const THEME_IDS = new Set([...PRESETS.map((preset) => preset.id), 'custom']);
const ZONE_FORMATTERS = new Map<string, Intl.DateTimeFormat>();
const LOCAL_EPOCHS = new Map<string, number>();
const COLOR_KEYS: (keyof ThemeColors)[] = [
  'accent',
  'accentHover',
  'background',
  'surface',
  'surfaceElevated',
  'text',
  'muted',
  'border',
  'buttonText',
];

export const DEFAULT_SITE_THEME_SETTINGS: SiteThemeSettings = {
  schemaVersion: 1,
  mode: 'manual',
  manualThemeId: 'champagne-gold',
  customTheme: {
    id: 'custom',
    name: 'Custom Theme',
    colors: { ...PRESETS[0].colors },
  },
  monthlyRotation: {
    themeIds: ['champagne-gold', 'platinum-silver', 'emerald-green'],
    startsAtLocal: '',
    timezone: 'Africa/Accra',
  },
  scheduledTheme: {
    themeId: 'platinum-silver',
    startsAtLocal: '',
    endsAtLocal: '',
    timezone: 'Africa/Accra',
    recurrence: 'none',
    repeatUntilLocal: '',
  },
};

interface LocalDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const LOCAL_DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isThemeId(value: unknown): value is string {
  return typeof value === 'string' && THEME_IDS.has(value);
}

function isColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[\da-fA-F]{6}$/.test(value);
}

function isValidColors(value: unknown): value is ThemeColors {
  if (!isRecord(value)) return false;
  return COLOR_KEYS.every((key) => isColor(value[key]));
}

function relativeLuminance(color: string): number {
  const channels = color
    .slice(1)
    .match(/../g)
    ?.map((channel) => parseInt(channel, 16) / 255);
  if (!channels || channels.length !== 3) {
    throw new TypeError('Theme colors must be six-digit hex values.');
  }
  const [red, green, blue] = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(first: string, second: string): number {
  const firstLuminance = relativeLuminance(first);
  const secondLuminance = relativeLuminance(second);
  return (
    (Math.max(firstLuminance, secondLuminance) + 0.05) /
    (Math.min(firstLuminance, secondLuminance) + 0.05)
  );
}

function scaleHexColor(color: string, factor: number): string {
  const channels = color
    .slice(1)
    .match(/../g)
    ?.map((channel) => Math.round(parseInt(channel, 16) * factor));
  if (!channels || channels.length !== 3) {
    throw new TypeError('Theme colors must be six-digit hex values.');
  }
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

export function getThemeColorsForMode(
  colors: ThemeColors,
  mode: ThemeColorMode
): ThemeColors {
  if (mode === 'dark') return { ...colors };

  const lightSurfaces = ['#F4F2ED', '#FFFFFF', '#FBFAF7'];
  let factor = 1;
  let accent = colors.accent;
  let accentHover = colors.accentHover;
  let buttonText = colors.buttonText;

  while (factor >= 0.05) {
    accent = scaleHexColor(colors.accent, factor);
    accentHover = scaleHexColor(colors.accentHover, factor);
    const blackContrast = Math.min(
      contrastRatio('#11110F', accent),
      contrastRatio('#11110F', accentHover)
    );
    const whiteContrast = Math.min(
      contrastRatio('#FFFFFF', accent),
      contrastRatio('#FFFFFF', accentHover)
    );
    if (
      Math.min(
        ...lightSurfaces.map((surface) => contrastRatio(accent, surface)),
        ...lightSurfaces.map((surface) => contrastRatio(accentHover, surface))
      ) >= 4.5 &&
      Math.max(blackContrast, whiteContrast) >= 4.5
    ) {
      buttonText = blackContrast >= whiteContrast ? '#11110F' : '#FFFFFF';
      break;
    }
    factor -= 0.02;
  }

  return {
    ...colors,
    accent,
    accentHover,
    background: lightSurfaces[0],
    surface: lightSurfaces[1],
    surfaceElevated: lightSurfaces[2],
    text: '#201D17',
    muted: '#6B665B',
    border: scaleHexColor(colors.border, Math.max(factor, 0.35)),
    buttonText,
  };
}

export function getThemePreviewId(settings: SiteThemeSettings): string {
  if (settings.mode === 'scheduled') return settings.scheduledTheme.themeId;
  if (settings.mode === 'monthly') {
    return settings.monthlyRotation.themeIds[0] ?? settings.manualThemeId;
  }
  return settings.manualThemeId;
}

export function selectThemePreset(
  settings: SiteThemeSettings,
  themeId: string
): SiteThemeSettings {
  if (!isThemeId(themeId)) throw new RangeError(`Unknown theme: ${themeId}`);
  return { ...settings, manualThemeId: themeId };
}

export interface ThemeSelection {
  settings: SiteThemeSettings;
  previewThemeId: string;
}

export function selectThemePresetForPreview(
  settings: SiteThemeSettings,
  themeId: string
): ThemeSelection {
  return {
    settings: selectThemePreset(settings, themeId),
    previewThemeId: themeId,
  };
}

export function selectCustomThemeColor(
  settings: SiteThemeSettings,
  key: keyof ThemeColors,
  value: string
): SiteThemeSettings {
  if (!isColor(value)) {
    throw new TypeError('Custom theme colors must be six-digit hex values.');
  }
  const source = getThemeDefinition(settings.manualThemeId, settings.customTheme);
  const customTheme =
    settings.manualThemeId === 'custom'
      ? settings.customTheme
      : {
          id: 'custom',
          name: `${source.name} Custom`,
          colors: { ...source.colors },
        };
  return {
    ...settings,
    manualThemeId: 'custom',
    customTheme: {
      ...customTheme,
      colors: { ...customTheme.colors, [key]: value.toUpperCase() },
    },
  };
}

export function selectCustomThemeColorForPreview(
  settings: SiteThemeSettings,
  key: keyof ThemeColors,
  value: string
): ThemeSelection {
  return {
    settings: selectCustomThemeColor(settings, key, value),
    previewThemeId: 'custom',
  };
}

export interface ThemeColorModeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const THEME_COLOR_MODE_STORAGE_KEY = 'fbm_color_mode';

export function readThemeColorMode(
  storage: Pick<ThemeColorModeStorage, 'getItem'>
): ThemeColorMode {
  try {
    return storage.getItem(THEME_COLOR_MODE_STORAGE_KEY) === 'light'
      ? 'light'
      : 'dark';
  } catch {
    return 'dark';
  }
}

export function writeThemeColorMode(
  mode: ThemeColorMode,
  storage: Pick<ThemeColorModeStorage, 'setItem'>
): void {
  try {
    storage.setItem(THEME_COLOR_MODE_STORAGE_KEY, mode);
  } catch {
    // Keep the current in-memory preference if browser storage is unavailable.
  }
}

export async function persistSiteThemeSettings(
  settings: SiteThemeSettings,
  persist: (validated: SiteThemeSettings) => Promise<void>
): Promise<void> {
  const validated = parseSiteThemeSettings(settings);
  await persist(validated);
}

function parseLocalDateTime(value: string): LocalDateTimeParts | null {
  const match = LOCAL_DATE_TIME_PATTERN.exec(value);
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText] = match;
  const parts = {
    year: Number(yearText),
    month: Number(monthText),
    day: Number(dayText),
    hour: Number(hourText),
    minute: Number(minuteText),
  };
  const date = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute)
  );
  return date.getUTCFullYear() === parts.year &&
    date.getUTCMonth() === parts.month - 1 &&
    date.getUTCDate() === parts.day &&
    date.getUTCHours() === parts.hour &&
    date.getUTCMinutes() === parts.minute
    ? parts
    : null;
}

export function isValidTimeZone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

function getZonedParts(epochMs: number, timezone: string): ZonedDateParts {
  let formatter = ZONE_FORMATTERS.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    ZONE_FORMATTERS.set(timezone, formatter);
  }
  const parts = formatter.formatToParts(new Date(epochMs));
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)])
  ) as Record<string, number>;
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
    second: values.second,
  };
}

function wallTimeMs(parts: ZonedDateParts | LocalDateTimeParts): number {
  return Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    'second' in parts ? parts.second : 0
  );
}

function matchesLocalDateTime(
  actual: ZonedDateParts,
  expected: LocalDateTimeParts
): boolean {
  return (
    actual.year === expected.year &&
    actual.month === expected.month &&
    actual.day === expected.day &&
    actual.hour === expected.hour &&
    actual.minute === expected.minute
  );
}

export function localDateTimeToEpoch(
  value: string,
  timezone: string
): number {
  const cacheKey = `${timezone}\u0000${value}`;
  const cached = LOCAL_EPOCHS.get(cacheKey);
  if (cached !== undefined) return cached;
  const parts = parseLocalDateTime(value);
  if (!parts) throw new RangeError(`Invalid local date and time: ${value}`);
  if (!isValidTimeZone(timezone)) {
    throw new RangeError(`Invalid IANA timezone: ${timezone}`);
  }

  const targetWallMs = wallTimeMs(parts);
  const offsets = new Set<number>();
  for (let hours = -48; hours <= 48; hours += 3) {
    const sampleMs = targetWallMs + hours * 60 * 60 * 1000;
    offsets.add(wallTimeMs(getZonedParts(sampleMs, timezone)) - sampleMs);
  }

  const candidates = [...offsets].map((offset) => targetWallMs - offset);
  const exactMatches = candidates
    .filter((candidate) =>
      matchesLocalDateTime(getZonedParts(candidate, timezone), parts)
    )
    .sort((a, b) => a - b);
  if (exactMatches.length) {
    LOCAL_EPOCHS.set(cacheKey, exactMatches[0]);
    return exactMatches[0];
  }

  const afterGapCandidates = candidates
    .map((candidate) => ({
      epochMs: candidate,
      localWallMs: wallTimeMs(getZonedParts(candidate, timezone)),
    }))
    .filter(({ localWallMs }) => localWallMs > targetWallMs)
    .sort(
      (a, b) =>
        a.localWallMs - b.localWallMs || a.epochMs - b.epochMs
    );
  if (afterGapCandidates.length) {
    LOCAL_EPOCHS.set(cacheKey, afterGapCandidates[0].epochMs);
    return afterGapCandidates[0].epochMs;
  }

  throw new RangeError(`Cannot resolve local date and time in ${timezone}.`);
}

function localDateTimePartsToString(parts: LocalDateTimeParts): string {
  return [
    String(parts.year).padStart(4, '0'),
    '-',
    String(parts.month).padStart(2, '0'),
    '-',
    String(parts.day).padStart(2, '0'),
    'T',
    String(parts.hour).padStart(2, '0'),
    ':',
    String(parts.minute).padStart(2, '0'),
  ].join('');
}

function addLocalDays(
  parts: LocalDateTimeParts,
  days: number
): LocalDateTimeParts {
  const date = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day + days, parts.hour, parts.minute)
  );
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
  };
}

function addLocalMonths(
  parts: LocalDateTimeParts,
  months: number
): LocalDateTimeParts {
  const targetMonth = parts.month - 1 + months;
  const year = parts.year + Math.floor(targetMonth / 12);
  const monthIndex = ((targetMonth % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return {
    ...parts,
    year,
    month: monthIndex + 1,
    day: Math.min(parts.day, lastDay),
  };
}

function getOccurrenceIndex(
  start: LocalDateTimeParts,
  now: ZonedDateParts,
  recurrence: Exclude<ThemeRecurrence, 'none'>
): number {
  const startDay = Date.UTC(start.year, start.month - 1, start.day);
  const nowDay = Date.UTC(now.year, now.month - 1, now.day);
  if (recurrence === 'daily') {
    return Math.max(0, Math.floor((nowDay - startDay) / 86_400_000));
  }
  if (recurrence === 'weekly') {
    return Math.max(0, Math.floor((nowDay - startDay) / (7 * 86_400_000)));
  }
  return Math.max(
    0,
    (now.year - start.year) * 12 + now.month - start.month
  );
}

function getOccurrenceStart(
  start: LocalDateTimeParts,
  index: number,
  recurrence: Exclude<ThemeRecurrence, 'none'>
): LocalDateTimeParts {
  if (recurrence === 'daily') return addLocalDays(start, index);
  if (recurrence === 'weekly') return addLocalDays(start, index * 7);
  return addLocalMonths(start, index);
}

function getMonthlyThemeId(
  settings: SiteThemeSettings,
  nowMs: number
): string | null {
  const { startsAtLocal, timezone, themeIds } = settings.monthlyRotation;
  const startsAtMs = localDateTimeToEpoch(startsAtLocal, timezone);
  if (nowMs < startsAtMs) return null;
  const now = getZonedParts(nowMs, timezone);
  const start = parseLocalDateTime(startsAtLocal);
  if (!start) return null;
  const monthIndex =
    (now.year - start.year) * 12 + (now.month - start.month);
  return themeIds[((monthIndex % themeIds.length) + themeIds.length) % themeIds.length];
}

function isScheduledThemeActive(
  settings: SiteThemeSettings,
  nowMs: number
): boolean {
  const schedule = settings.scheduledTheme;
  const start = parseLocalDateTime(schedule.startsAtLocal);
  if (!start) return false;
  const firstStartMs = localDateTimeToEpoch(
    schedule.startsAtLocal,
    schedule.timezone
  );
  if (nowMs < firstStartMs) return false;

  if (schedule.recurrence === 'none') {
    if (!schedule.endsAtLocal) return true;
    return nowMs < localDateTimeToEpoch(schedule.endsAtLocal, schedule.timezone);
  }

  let index = getOccurrenceIndex(
    start,
    getZonedParts(nowMs, schedule.timezone),
    schedule.recurrence
  );
  let occurrenceStart = getOccurrenceStart(start, index, schedule.recurrence);
  let occurrenceStartMs = localDateTimeToEpoch(
    localDateTimePartsToString(occurrenceStart),
    schedule.timezone
  );
  if (occurrenceStartMs > nowMs && index > 0) {
    index -= 1;
    occurrenceStart = getOccurrenceStart(start, index, schedule.recurrence);
    occurrenceStartMs = localDateTimeToEpoch(
      localDateTimePartsToString(occurrenceStart),
      schedule.timezone
    );
  }
  if (occurrenceStartMs > nowMs) return false;

  const repeatUntilMs = schedule.repeatUntilLocal
    ? localDateTimeToEpoch(schedule.repeatUntilLocal, schedule.timezone)
    : Number.POSITIVE_INFINITY;
  if (occurrenceStartMs > repeatUntilMs || nowMs > repeatUntilMs) return false;

  let occurrenceEndMs: number;
  if (schedule.endsAtLocal) {
    const firstEndMs = localDateTimeToEpoch(
      schedule.endsAtLocal,
      schedule.timezone
    );
    occurrenceEndMs =
      occurrenceStartMs + (firstEndMs - firstStartMs);
  } else {
    const nextStart = getOccurrenceStart(start, index + 1, schedule.recurrence);
    occurrenceEndMs = localDateTimeToEpoch(
      localDateTimePartsToString(nextStart),
      schedule.timezone
    );
  }
  occurrenceEndMs = Math.min(occurrenceEndMs, repeatUntilMs);
  return nowMs < occurrenceEndMs;
}

export function getThemeDefinition(
  themeId: string,
  customTheme: ThemeDefinition
): ThemeDefinition {
  if (themeId === 'custom') return customTheme;
  const preset = PRESETS.find((candidate) => candidate.id === themeId);
  if (!preset) throw new RangeError(`Unknown theme: ${themeId}`);
  return preset;
}

export function resolveActiveTheme(
  settings: SiteThemeSettings,
  nowMs: number
): ThemeDefinition {
  const fallback = getThemeDefinition(settings.manualThemeId, settings.customTheme);
  if (settings.mode === 'monthly') {
    const themeId = getMonthlyThemeId(settings, nowMs);
    return themeId
      ? getThemeDefinition(themeId, settings.customTheme)
      : fallback;
  }
  if (
    settings.mode === 'scheduled' &&
    isScheduledThemeActive(settings, nowMs)
  ) {
    return getThemeDefinition(
      settings.scheduledTheme.themeId,
      settings.customTheme
    );
  }
  return fallback;
}

export function parseSiteThemeSettings(value: unknown): SiteThemeSettings {
  if (!isRecord(value)) throw new TypeError('Theme settings must be an object.');
  const customTheme = value.customTheme;
  const monthlyRotation = value.monthlyRotation;
  const scheduledTheme = value.scheduledTheme;
  if (
    value.schemaVersion !== 1 ||
    !['manual', 'monthly', 'scheduled'].includes(String(value.mode)) ||
    !isThemeId(value.manualThemeId) ||
    !isRecord(customTheme) ||
    customTheme.id !== 'custom' ||
    typeof customTheme.name !== 'string' ||
    customTheme.name.length < 1 ||
    customTheme.name.length > 40 ||
    !isValidColors(customTheme.colors) ||
    !isRecord(monthlyRotation) ||
    !Array.isArray(monthlyRotation.themeIds) ||
    monthlyRotation.themeIds.length < 1 ||
    monthlyRotation.themeIds.length > 7 ||
    !monthlyRotation.themeIds.every(isThemeId) ||
    new Set(monthlyRotation.themeIds).size !== monthlyRotation.themeIds.length ||
    typeof monthlyRotation.startsAtLocal !== 'string' ||
    typeof monthlyRotation.timezone !== 'string' ||
    !isValidTimeZone(monthlyRotation.timezone) ||
    !isRecord(scheduledTheme) ||
    !isThemeId(scheduledTheme.themeId) ||
    typeof scheduledTheme.startsAtLocal !== 'string' ||
    typeof scheduledTheme.endsAtLocal !== 'string' ||
    typeof scheduledTheme.timezone !== 'string' ||
    !isValidTimeZone(scheduledTheme.timezone) ||
    !['none', 'daily', 'weekly', 'monthly'].includes(
      String(scheduledTheme.recurrence)
    ) ||
    typeof scheduledTheme.repeatUntilLocal !== 'string'
  ) {
    throw new TypeError('Theme settings contain invalid values.');
  }

  const settings = value as unknown as SiteThemeSettings;
  validateThemeSettings(settings);
  return settings;
}

export function validateThemeSettings(settings: SiteThemeSettings): void {
  if (!isThemeId(settings.manualThemeId)) {
    throw new TypeError('Select a valid manual theme.');
  }
  if (
    !settings.customTheme.name.trim() ||
    settings.customTheme.name.length > 40
  ) {
    throw new TypeError('Enter a custom theme name between 1 and 40 characters.');
  }
  if (!isValidColors(settings.customTheme.colors)) {
    throw new TypeError('Custom theme colors must be six-digit hex values.');
  }
  if (
    !settings.monthlyRotation.themeIds.length ||
    settings.monthlyRotation.themeIds.length > 7 ||
    new Set(settings.monthlyRotation.themeIds).size !==
      settings.monthlyRotation.themeIds.length ||
    settings.monthlyRotation.themeIds.some((themeId) => !isThemeId(themeId))
  ) {
    throw new TypeError('Monthly rotation needs at least one valid theme.');
  }
  const colors = settings.customTheme.colors;
  for (const [label, color] of [
    ['primary text', colors.text],
    ['muted text', colors.muted],
  ] as const) {
    if (
      [colors.background, colors.surface, colors.surfaceElevated].some(
        (surface) => contrastRatio(color, surface) < 4.5
      )
    ) {
      throw new TypeError(
        `Custom ${label} must meet a 4.5:1 contrast ratio against every surface.`
      );
    }
  }
  if (
    contrastRatio(colors.buttonText, colors.accent) < 4.5 ||
    contrastRatio(colors.buttonText, colors.accentHover) < 4.5
  ) {
    throw new TypeError(
      'Button text must meet a 4.5:1 contrast ratio against both accent colors.'
    );
  }
  if (
    contrastRatio(colors.accent, colors.surface) < 3 ||
    contrastRatio(colors.accent, colors.surfaceElevated) < 3
  ) {
    throw new TypeError(
      'The accent color must meet a 3:1 contrast ratio against the surfaces.'
    );
  }
  const monthly = settings.monthlyRotation;
  const scheduled = settings.scheduledTheme;
  if (!isValidTimeZone(monthly.timezone) || !isValidTimeZone(scheduled.timezone)) {
    throw new TypeError('Enter a valid IANA timezone.');
  }
  if (settings.mode === 'monthly') {
    if (!parseLocalDateTime(monthly.startsAtLocal)) {
      throw new TypeError('Set a valid monthly rotation start date and time.');
    }
  }
  if (settings.mode === 'scheduled') {
    const start = parseLocalDateTime(scheduled.startsAtLocal);
    if (!start) throw new TypeError('Set a valid scheduled start date and time.');
    if (!isThemeId(scheduled.themeId)) {
      throw new TypeError('Select a valid scheduled theme.');
    }
    if (scheduled.endsAtLocal) {
      const end = parseLocalDateTime(scheduled.endsAtLocal);
      if (
        !end ||
        localDateTimeToEpoch(scheduled.endsAtLocal, scheduled.timezone) <=
          localDateTimeToEpoch(scheduled.startsAtLocal, scheduled.timezone)
      ) {
        throw new TypeError('The scheduled end must be after its start.');
      }
    }
    if (
      scheduled.recurrence !== 'none' &&
      scheduled.repeatUntilLocal &&
      localDateTimeToEpoch(scheduled.repeatUntilLocal, scheduled.timezone) <
        localDateTimeToEpoch(scheduled.startsAtLocal, scheduled.timezone)
    ) {
      throw new TypeError('The repeat-until time must be after the schedule starts.');
    }
    if (scheduled.repeatUntilLocal && !parseLocalDateTime(scheduled.repeatUntilLocal)) {
      throw new TypeError('Set a valid repeat-until date and time.');
    }
  }
}
