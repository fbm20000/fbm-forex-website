import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COLOR_MODE_STORAGE_KEY,
  readColorMode,
  writeColorMode,
} from './colorMode.js';

test('persists and restores dark and light mode independently', () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };

  assert.equal(readColorMode(storage), 'dark');
  writeColorMode('light', storage);
  assert.equal(values.get(COLOR_MODE_STORAGE_KEY), 'light');
  assert.equal(readColorMode(storage), 'light');
  writeColorMode('dark', storage);
  assert.equal(values.get(COLOR_MODE_STORAGE_KEY), 'dark');
  assert.equal(readColorMode(storage), 'dark');
});

test('falls back to dark when storage is invalid or unavailable', () => {
  assert.equal(
    readColorMode({
      getItem: () => 'custom-theme',
    }),
    'dark'
  );
  assert.equal(
    readColorMode({
      getItem: () => {
        throw new Error('Storage unavailable');
      },
    }),
    'dark'
  );
  assert.doesNotThrow(() =>
    writeColorMode('light', {
      setItem: () => {
        throw new Error('Storage unavailable');
      },
    })
  );
});
