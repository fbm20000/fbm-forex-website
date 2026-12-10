export type ColorMode = 'dark' | 'light';

export interface ColorModeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const COLOR_MODE_STORAGE_KEY = 'fbm_color_mode';

export function readColorMode(
  storage: Pick<ColorModeStorage, 'getItem'>
): ColorMode {
  try {
    return storage.getItem(COLOR_MODE_STORAGE_KEY) === 'light'
      ? 'light'
      : 'dark';
  } catch {
    return 'dark';
  }
}

export function writeColorMode(
  mode: ColorMode,
  storage: Pick<ColorModeStorage, 'setItem'>
): void {
  try {
    storage.setItem(COLOR_MODE_STORAGE_KEY, mode);
  } catch {
    // Keep the in-memory preference when browser storage is unavailable.
  }
}
