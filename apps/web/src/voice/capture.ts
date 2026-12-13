import type { Encoding } from './quality.js';

export type Facing = 'user' | 'environment';

/** Everything below asks what the browser can do, never which browser it is. */
const supported = (): MediaTrackSupportedConstraints & Record<string, boolean | undefined> =>
  (navigator.mediaDevices as MediaDevices | undefined)?.getSupportedConstraints() as ReturnType<
    typeof supported
  >;

/** Phone browsers have no such function. */
export const canShareScreen = (): boolean =>
  typeof (navigator.mediaDevices as Partial<MediaDevices> | undefined)?.getDisplayMedia ===
  'function';

/** Only browsers that can pass sound on know how to keep it from also playing here. */
export const canShareSound = (): boolean =>
  canShareScreen() && supported().suppressLocalAudioPlayback === true;

/** Without it, sharing the sound of the whole computer would send the others back to themselves. */
const canLeaveCallOut = (): boolean => supported().restrictOwnAudio === true;

export const canPopOut = (): boolean =>
  'documentPictureInPicture' in window || document.pictureInPictureEnabled;

/** A refused picker comes back this fast only when no person was asked. */
const NOBODY_ASKED_MS = 150;

/** The person closed the picker; nothing to tell them. */
export class Cancelled extends Error {}

const only = (stream: MediaStream): MediaStreamTrack => {
  const [track] = stream.getVideoTracks();
  if (!track) throw new DOMException('No picture', 'NotFoundError');
  return track;
};

export async function openCamera(
  { width, height, fps }: Encoding,
  wanted: { deviceId: string; facing: Facing },
): Promise<MediaStreamTrack> {
  const open = (which: MediaTrackConstraints) =>
    navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: width },
        height: { ideal: height },
        frameRate: { ideal: fps, max: fps },
        ...which,
      },
    });
  if (!wanted.deviceId) return only(await open({ facingMode: wanted.facing }));
  try {
    return only(await open({ deviceId: { exact: wanted.deviceId } }));
  } catch (error) {
    // The camera they picked once is not plugged in today; any other is better than none.
    if ((error as DOMException).name !== 'OverconstrainedError') throw error;
    return only(await open({ facingMode: wanted.facing }));
  }
}

/** Computers do not say which way a camera looks; there it is always at the person. */
export const isSelfie = (track: MediaStreamTrack): boolean =>
  track.getSettings().facingMode !== 'environment';

export interface ScreenCapture {
  video: MediaStreamTrack;
  audio: MediaStreamTrack | null;
}

/** The parts of the screen capture API that are newer than TypeScript's types. */
interface PickerOptions extends DisplayMediaStreamOptions {
  selfBrowserSurface?: 'include' | 'exclude';
  surfaceSwitching?: 'include' | 'exclude';
  systemAudio?: 'include' | 'exclude';
  windowAudio?: 'exclude' | 'window' | 'system';
}

/** Opens the browser's own picker. Must be called straight from a click. */
export async function pickScreen(encoding: Encoding, sound: boolean): Promise<ScreenCapture> {
  const asked = performance.now();
  const options: PickerOptions = {
    video: { frameRate: { ideal: encoding.fps } },
    audio: sound && {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 2,
      ...{ suppressLocalAudioPlayback: false, restrictOwnAudio: true },
    },
    selfBrowserSurface: 'exclude',
    surfaceSwitching: 'include',
    systemAudio: canLeaveCallOut() ? 'include' : 'exclude',
    windowAudio: canLeaveCallOut() ? 'window' : 'exclude',
  };
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia(options);
  } catch (error) {
    const { name, message } = error as DOMException;
    const refused =
      name === 'NotAllowedError' &&
      !/system/i.test(message) &&
      performance.now() - asked > NOBODY_ASKED_MS;
    throw refused ? new Cancelled() : error;
  }
  const video = only(stream);
  await limitTo(video, encoding);
  return { video, audio: stream.getAudioTracks()[0] ?? null };
}

/** Keeps the picture within a size; a failure only means it stays as large as it was. */
export async function limitTo(track: MediaStreamTrack, encoding: Encoding): Promise<void> {
  track.contentHint = encoding.hint;
  const { width = Infinity, height = Infinity, frameRate = Infinity } = track.getSettings();
  const small = width <= encoding.width && height <= encoding.height && frameRate <= encoding.fps;
  // Safari makes a picture much smaller than asked as soon as any size is given.
  if (small && track.getConstraints().width === undefined) return;
  await track
    .applyConstraints({
      width: { max: encoding.width },
      height: { max: encoding.height },
      frameRate: { max: encoding.fps },
    })
    .catch(() => undefined);
}

/** Someone's own picture of their whole screen would show itself over and over. */
export const showsItself = (track: MediaStreamTrack): boolean =>
  (track.getSettings().displaySurface ?? 'monitor') === 'monitor';
