import { afterEach, expect, it } from 'vitest';
import { barsFor, LEVELS } from './micTest.js';
import { readPrefs, setVolume, updatePrefs, usePrefs, volumeOf } from './prefs.js';

afterEach(() => localStorage.clear());

it('starts with the defaults and survives damaged storage', () => {
  expect(readPrefs()).toMatchObject({ mode: 'open', sounds: true, volumes: {} });
  localStorage.setItem('harmony.voice', '{"mode":7,"sounds":false,"volumes":{"1":0.5,"2":9}}');
  expect(readPrefs()).toMatchObject({ mode: 'open', sounds: false, volumes: { 1: 0.5 } });
  localStorage.setItem('harmony.voice', 'not json');
  expect(readPrefs().mode).toBe('open');
});

it('remembers a volume per person and forgets it at full volume', () => {
  updatePrefs({ volumes: {} });
  setVolume('7', 0.3);
  expect(volumeOf(readPrefs(), '7')).toBe(0.3);
  expect(volumeOf(readPrefs(), '8')).toBe(1);
  setVolume('7', 1);
  expect(usePrefs.getState().volumes).toEqual({});
});

it('shows quiet speech on the level meter and never more bars than there are', () => {
  expect(barsFor(0)).toBe(0);
  expect(barsFor(0.03)).toBeGreaterThan(2);
  expect(barsFor(1)).toBe(LEVELS);
});
