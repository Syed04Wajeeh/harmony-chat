import { VIDEO_QUALITIES, type VideoQuality } from '@harmony/shared';

/** What a shared screen is mostly for; people choose this instead of frame rates and bitrates. */
export type ScreenKind = 'text' | 'motion';

export interface Encoding {
  width: number;
  height: number;
  fps: number;
  /** Bits per second, the most that is sent; a still screen needs a fraction. */
  bitrate: number;
  hint: 'detail' | 'motion';
  /** What gives way first when the connection or the processor is too slow for both. */
  prefer: 'maintain-resolution' | 'maintain-framerate';
}

const MBIT = 1_000_000;
const TEXT = { fps: 30, hint: 'detail', prefer: 'maintain-resolution' } as const;
const MOTION = { fps: 30, hint: 'motion', prefer: 'maintain-framerate' } as const;

/** The highest step doubles the frames of moving pictures, which helps games more than more dots. */
const SCREEN: Record<ScreenKind, Record<VideoQuality, Encoding>> = {
  text: {
    '720': { ...TEXT, width: 1280, height: 720, bitrate: 2 * MBIT },
    '1080': { ...TEXT, width: 1920, height: 1080, bitrate: 4 * MBIT },
    '1440': { ...TEXT, width: 2560, height: 1440, bitrate: 7 * MBIT },
  },
  motion: {
    '720': { ...MOTION, width: 1280, height: 720, bitrate: 3 * MBIT },
    '1080': { ...MOTION, width: 1920, height: 1080, bitrate: 6 * MBIT },
    '1440': { ...MOTION, width: 1920, height: 1080, fps: 60, bitrate: 10 * MBIT },
  },
};

export const CAMERA: Encoding = {
  ...MOTION,
  width: 1280,
  height: 720,
  bitrate: 1.7 * MBIT,
};

/** A second, small version for small pictures, slow connections and people who save data. */
export const SMALL_SCREEN = { width: 960, height: 540, fps: 15, bitrate: 0.7 * MBIT };

export const allowedQualities = (max: VideoQuality): VideoQuality[] =>
  VIDEO_QUALITIES.slice(0, VIDEO_QUALITIES.indexOf(max) + 1);

/** What the person picked, or the best the admin allows when that is less. */
export const clampQuality = (wanted: VideoQuality, max: VideoQuality): VideoQuality =>
  VIDEO_QUALITIES[Math.min(VIDEO_QUALITIES.indexOf(wanted), VIDEO_QUALITIES.indexOf(max))] ?? max;

export const screenEncoding = (kind: ScreenKind, quality: VideoQuality): Encoding =>
  SCREEN[kind][quality];

export const describeEncoding = ({ height, fps }: Encoding): string =>
  `${String(height)}p, up to ${String(fps)} pictures a second`;
