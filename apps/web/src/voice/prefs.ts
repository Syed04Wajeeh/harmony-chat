import { VideoQuality } from '@harmony/shared';
import { create } from 'zustand';
import { safeStorage } from '../lib/storage.js';
import type { Facing } from './capture.js';
import type { ScreenKind } from './quality.js';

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
  cameraId: string;
  /** Which way a phone's camera looks; a picked camera decides for itself. */
  facing: Facing;
  /** Show the picture before the others see it. */
  cameraPreview: boolean;
  screenKind: ScreenKind;
  quality: VideoQuality;
  screenSound: boolean;
  /** Receive the small version of every picture. */
  saveData: boolean;
  /** How loud each person is for me, 0 to 1; missing means 1. A `streamKey` is their screen. */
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
  cameraId: '',
  facing: 'user',
  cameraPreview: true,
  screenKind: 'text',
  quality: '1080',
  screenSound: true,
  saveData: false,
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
      cameraId: text(stored.cameraId),
      facing: stored.facing === 'environment' ? 'environment' : 'user',
      cameraPreview: stored.cameraPreview !== false,
      screenKind: stored.screenKind === 'motion' ? 'motion' : 'text',
      quality: VideoQuality.catch(DEFAULTS.quality).parse(stored.quality),
      screenSound: stored.screenSound !== false,
      saveData: stored.saveData === true,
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

/** The sound of someone's shared screen has a volume of its own. */
export const streamKey = (userId: string) => `${userId}:screen`;

export const volumeOf = (prefs: Pick<Prefs, 'volumes'>, userId: string): number =>
  prefs.volumes[userId] ?? 1;

export function setVolume(userId: string, volume: number): void {
  const volumes = { ...usePrefs.getState().volumes, [userId]: volume };
  if (volume === 1) delete volumes[userId];
  updatePrefs({ volumes });
}
