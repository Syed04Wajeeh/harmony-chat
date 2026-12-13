import { create } from 'zustand';
import { safeStorage } from '../lib/storage.js';

const KEY = 'harmony.voice';

/** Kept per device, not per account: microphones and keys differ between devices. */
export interface Prefs {
  /** Empty means whatever the system uses. */
  inputId: string;
  outputId: string;
  mode: 'open' | 'push';
  pushKey: { code: string; label: string };
  sounds: boolean;
  keepAwake: boolean;
  /** How loud each person is for me, 0 to 1; missing means 1. */
  volumes: Record<string, number>;
}

/** Easy to find, and not a key that writes something, so it also works while typing. */
const PUSH_KEY = /Mac/.test(navigator.userAgent)
  ? { code: 'AltRight', label: 'Right Option' }
  : { code: 'ControlRight', label: 'Right Ctrl' };

const DEFAULTS: Prefs = {
  inputId: '',
  outputId: '',
  mode: 'open',
  pushKey: PUSH_KEY,
  sounds: true,
  keepAwake: true,
  volumes: {},
};

const text = (value: unknown) => (typeof value === 'string' ? value : '');

export function readPrefs(): Prefs {
  try {
    const stored = JSON.parse(safeStorage.get(KEY) ?? '{}') as Partial<Prefs>;
    return {
      inputId: text(stored.inputId),
      outputId: text(stored.outputId),
      mode: stored.mode === 'push' ? 'push' : 'open',
      pushKey:
        text(stored.pushKey?.code) && text(stored.pushKey?.label)
          ? { code: text(stored.pushKey?.code), label: text(stored.pushKey?.label) }
          : DEFAULTS.pushKey,
      sounds: stored.sounds !== false,
      keepAwake: stored.keepAwake !== false,
      volumes: Object.fromEntries(
        Object.entries(stored.volumes ?? {}).filter(
          ([, volume]) => typeof volume === 'number' && volume >= 0 && volume <= 1,
        ),
      ),
    };
  } catch {
    return DEFAULTS;
  }
}

export const usePrefs = create<Prefs>()(() => readPrefs());

export function updatePrefs(patch: Partial<Prefs>): void {
  usePrefs.setState(patch);
  safeStorage.set(KEY, JSON.stringify(usePrefs.getState()));
}

export const volumeOf = (prefs: Pick<Prefs, 'volumes'>, userId: string): number =>
  prefs.volumes[userId] ?? 1;

export function setVolume(userId: string, volume: number): void {
  const volumes = { ...usePrefs.getState().volumes, [userId]: volume };
  if (volume === 1) delete volumes[userId];
  updatePrefs({ volumes });
}
