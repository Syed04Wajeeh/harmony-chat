import { create } from 'zustand';
import { appStore } from '../store/store.js';
import { useUi } from '../store/ui.js';
import { useVoice } from '../store/voice.js';
import {
  Cancelled,
  isSelfie,
  limitTo,
  openCamera,
  pickScreen,
  showsItself,
  type ScreenCapture,
} from './capture.js';
import type { PublishRights, RemoteVideo, VideoSource, VoiceEngine } from './engine.js';
import {
  cameraMessage,
  micProblem,
  NO_SCREEN_SOUND,
  screenMessage,
  VIDEO_OFF,
} from './messages.js';
import { updatePrefs, usePrefs } from './prefs.js';
import { CAMERA, clampQuality, screenEncoding, type Encoding } from './quality.js';

/** Someone who shared their screen and comes back this soon after a lost connection is still on. */
const COME_BACK_MS = 30_000;

export const videoKey = (userId: string, source: VideoSource) => `${userId} ${source}`;

interface VideoState {
  /** What the others send, received here or not. */
  videos: readonly RemoteVideo[];
  canCamera: boolean;
  canScreen: boolean;
  camera: 'off' | 'starting' | 'on';
  screen: 'off' | 'starting' | 'on';
  /** People expect to see themselves as in a mirror, but not what is behind their phone. */
  mirror: boolean;
  /** The shared screen comes with sound. */
  screenSound: boolean;
  /** This device shares everything it shows, so showing it here too would be a hall of mirrors. */
  screenIsEverything: boolean;
  /** Whose shared screens are open here. */
  watching: ReadonlySet<string>;
  /** The picture shown large, as a `videoKey`; null shows everyone alike. */
  focus: string | null;
  /** The channel covers the whole window, or the whole screen where the browser can do that. */
  full: boolean;
  /** The picture in the small window of its own. */
  popped: string | null;
}

const NOTHING: VideoState = {
  videos: [],
  canCamera: false,
  canScreen: false,
  camera: 'off',
  screen: 'off',
  mirror: true,
  screenSound: false,
  screenIsEverything: true,
  watching: new Set(),
  focus: null,
  full: false,
  popped: null,
};

export const useVideo = create<VideoState>()(() => NOTHING);

interface Shown {
  userId: string;
  source: VideoSource;
}

const nameOf = (userId: string) => appStore.getState().users[userId]?.displayName ?? 'Someone';
const say = (message: string, kind: 'info' | 'error' = 'info') =>
  useUi.getState().pushToast(message, kind);

/**
 * Cameras and shared screens of this device's call. It owns what is being captured, so a share
 * goes on when the connection has to be made again, and everything stops when the call is over.
 */
export class VideoControl {
  private engine: VoiceEngine | null = null;
  private camera: MediaStreamTrack | null = null;
  private screen: ScreenCapture | null = null;
  private readonly elements = new Map<HTMLVideoElement, Shown>();
  private readonly own = new Map<HTMLVideoElement, VideoSource>();
  private readonly gone = new Map<string, number>();
  private readonly endings = new Map<string, ReturnType<typeof setTimeout>>();
  /** Grows when the call ends, so a picker that is still open cannot start a share in the next one. */
  private round = 0;

  /** `watched` is called when the list of people being watched changed. */
  constructor(private readonly watched: () => void) {}

  start(): () => void {
    const offPrefs = usePrefs.subscribe((now, before) => {
      if (now.saveData !== before.saveData) this.view();
      if (now.screenKind !== before.screenKind || now.quality !== before.quality) void this.tune();
      if (now.cameraId !== before.cameraId && this.camera) void this.switchCamera();
    });
    const offVoice = useVoice.subscribe((now, before) => {
      if (before.camera && !now.camera && this.camera) {
        this.stop('camera');
        say(VIDEO_OFF.camera);
      }
      if (before.screen && !now.screen && (this.screen || useVideo.getState().watching.size > 0)) {
        this.stop('screen');
        say(VIDEO_OFF.screen);
      }
      if (now.maxQuality !== before.maxQuality) void this.tune();
    });
    return () => {
      offPrefs();
      offVoice();
    };
  }

  /** A connection is up; whatever is already being captured goes over it. */
  connected(engine: VoiceEngine, rights: Pick<PublishRights, 'canCamera' | 'canScreen'>): void {
    this.engine = engine;
    useVideo.setState({ canCamera: rights.canCamera, canScreen: rights.canScreen });
    this.view();
    this.received(engine.videos());
    if (this.camera) void this.publish('camera', this.camera);
    if (this.screen) void this.publish('screen', this.screen);
  }

  disconnected(): void {
    this.engine = null;
  }

  /** The call is over, or continues in another channel with other people in it. */
  reset(): void {
    this.round++;
    this.engine = null;
    this.camera?.stop();
    this.camera = null;
    this.stopTracks();
    this.gone.clear();
    this.full(false);
    useVideo.setState(NOTHING);
    this.paint();
  }

  rights({ canCamera, canScreen }: PublishRights): void {
    useVideo.setState({ canCamera, canScreen });
  }

  /** A moderator did it, or the right to share was taken away. */
  cut(source: VideoSource): void {
    if (source === 'camera' ? !this.camera : !this.screen) return;
    this.stop(source);
    say(source === 'camera' ? 'Your camera was turned off.' : 'Your screen sharing was ended.');
  }

  moderated(): void {
    if (!this.camera && !this.screen) return;
    this.stop('camera');
    this.stop('screen');
    say('A moderator turned your video off.');
  }

  received(videos: RemoteVideo[]): void {
    const { watching, focus, popped } = useVideo.getState();
    const there = new Set(videos.map((video) => videoKey(video.userId, video.source)));
    const open = new Set([...watching].filter((id) => there.has(videoKey(id, 'screen'))));
    for (const userId of watching) if (!open.has(userId)) this.ended(userId);
    for (const { userId, source } of videos) {
      const left = this.gone.get(userId);
      if (source !== 'screen' || left === undefined) continue;
      this.gone.delete(userId);
      if (Date.now() - left < COME_BACK_MS) open.add(userId);
    }
    const keep = (key: string | null) =>
      key && (there.has(key) || key.startsWith(`${this.me()} `)) ? key : null;
    useVideo.setState({
      videos,
      watching: open,
      focus: keep(focus),
      popped: keep(popped),
    });
    if (!keep(focus)) this.full(false);
    const back = [...open].find((id) => !watching.has(id));
    if (back && !keep(focus)) useVideo.setState({ focus: videoKey(back, 'screen') });
    if (back || open.size !== watching.size) {
      this.view();
      this.watched();
    }
  }

  /** Called after their pictures are gone; a lost connection is not the end of a share. */
  left(userId: string): void {
    const ended = this.endings.get(userId);
    if (ended === undefined) return;
    clearTimeout(ended);
    this.endings.delete(userId);
    this.gone.set(userId, Date.now());
  }

  private ended(userId: string): void {
    const said = setTimeout(() => {
      this.endings.delete(userId);
      if (useVoice.getState().screen) say(`${nameOf(userId)} stopped sharing.`);
    }, 100);
    this.endings.set(userId, said);
  }

  watch(userId: string): void {
    const { watching, videos } = useVideo.getState();
    if (!videos.some((video) => video.userId === userId && video.source === 'screen')) {
      say(`${nameOf(userId)} is not sharing their screen any more.`);
      return;
    }
    useVideo.setState({
      watching: new Set([...watching, userId]),
      focus: videoKey(userId, 'screen'),
    });
    this.view();
    this.watched();
  }

  unwatch(userId: string): void {
    const { watching, focus, popped } = useVideo.getState();
    const key = videoKey(userId, 'screen');
    if (focus === key) this.full(false);
    useVideo.setState({
      watching: new Set([...watching].filter((id) => id !== userId)),
      focus: focus === key ? null : focus,
      popped: popped === key ? null : popped,
    });
    this.view();
    this.watched();
  }

  focus(key: string | null): void {
    if (!key) this.full(false);
    useVideo.setState({ focus: key });
  }

  /** Everything on the page goes full screen, so dialogs and messages stay visible above it. */
  full(full: boolean): void {
    if (useVideo.getState().full === full) return;
    useVideo.setState({ full });
    if (!document.fullscreenEnabled) return;
    const change = full
      ? document.documentElement.requestFullscreen({ navigationUI: 'hide' })
      : document.fullscreenElement && document.exitFullscreen();
    if (change) change.catch(() => undefined);
  }

  /** Puts a picture into an element until the returned function is called. */
  show(element: HTMLVideoElement, { userId, source }: Shown): () => void {
    if (userId === this.me()) {
      this.own.set(element, source);
      this.paint();
      return () => {
        this.own.delete(element);
        element.srcObject = null;
      };
    }
    this.elements.set(element, { userId, source });
    this.view();
    return () => {
      this.elements.delete(element);
      this.view();
    };
  }

  /** Takes over a camera that is already open, from the preview. */
  async startCamera(opened?: MediaStreamTrack): Promise<void> {
    const { round } = this;
    if (this.camera || useVideo.getState().camera === 'starting') return opened?.stop();
    useVideo.setState({ camera: 'starting' });
    let track: MediaStreamTrack;
    try {
      track = opened ?? (await this.open());
    } catch (error) {
      if (round !== this.round || useVideo.getState().camera !== 'starting') return;
      useVideo.setState({ camera: 'off' });
      say(cameraMessage(micProblem(error)), 'error');
      return;
    }
    // Switched off again while the browser was asking.
    if (round !== this.round || useVideo.getState().camera !== 'starting') return track.stop();
    this.setCamera(track);
    await this.publish('camera', track);
  }

  /** The other camera of a phone, or the one that was just picked in the settings. */
  async switchCamera(): Promise<void> {
    const before = this.camera;
    if (!before) return;
    // Phones open one camera at a time.
    this.camera = null;
    before.stop();
    const { round } = this;
    try {
      const track = await this.open();
      if (round !== this.round || useVideo.getState().camera === 'off') return track.stop();
      this.setCamera(track);
      await this.engine?.swapCamera(track);
    } catch (error) {
      if (round !== this.round) return;
      this.stop('camera');
      say(cameraMessage(micProblem(error)), 'error');
    }
  }

  async flip(): Promise<void> {
    if (useVideo.getState().camera !== 'on') return;
    updatePrefs({ facing: usePrefs.getState().facing === 'user' ? 'environment' : 'user' });
    await this.switchCamera();
  }

  /** Straight from a click: the browser only opens its picker then. */
  async shareScreen(sound: boolean): Promise<void> {
    if (useVideo.getState().screen === 'starting') return;
    const { round } = this;
    const before = this.screen;
    if (!before) useVideo.setState({ screen: 'starting' });
    let capture: ScreenCapture;
    try {
      capture = await pickScreen(this.encoding(), sound);
    } catch (error) {
      if (round !== this.round) return;
      if (!before) useVideo.setState({ screen: 'off' });
      if (!(error instanceof Cancelled)) say(screenMessage(error), 'error');
      return;
    }
    if (round !== this.round) {
      capture.video.stop();
      capture.audio?.stop();
      return;
    }
    if (before) {
      await this.engine?.stopSending('screen');
      this.stopTracks();
    }
    this.screen = capture;
    capture.video.addEventListener('ended', () => {
      // The browser's own "Stop sharing" bar, or the shared window was closed.
      if (this.screen === capture) this.stop('screen');
    });
    useVideo.setState({
      screen: 'on',
      screenSound: capture.audio !== null,
      screenIsEverything: showsItself(capture.video),
    });
    this.paint();
    if (sound && !capture.audio) say(NO_SCREEN_SOUND);
    await this.publish('screen', capture);
  }

  stop(source: VideoSource): void {
    const key = videoKey(this.me(), source);
    if (source === 'camera') {
      this.camera?.stop();
      this.camera = null;
    } else this.stopTracks();
    useVideo.setState({ [source]: 'off' });
    if (useVideo.getState().focus === key) this.focus(null);
    this.paint();
    void this.engine?.stopSending(source);
  }

  private open(): Promise<MediaStreamTrack> {
    const { cameraId, facing } = usePrefs.getState();
    return openCamera(CAMERA, { deviceId: cameraId, facing });
  }

  private setCamera(track: MediaStreamTrack): void {
    this.camera = track;
    track.contentHint = CAMERA.hint;
    track.addEventListener('ended', () => {
      if (this.camera !== track) return;
      this.stop('camera');
      say('Your camera stopped. It may have been unplugged, or another app is using it.', 'error');
    });
    useVideo.setState({ camera: 'on', mirror: isSelfie(track) });
    this.paint();
  }

  private stopTracks(): void {
    this.screen?.video.stop();
    this.screen?.audio?.stop();
    this.screen = null;
  }

  private async publish(source: VideoSource, what: MediaStreamTrack | ScreenCapture) {
    const { engine } = this;
    if (!engine) return;
    const current = () => (source === 'camera' ? this.camera : this.screen) === what;
    try {
      await ('video' in what ? engine.sendScreen(what, this.encoding()) : engine.sendCamera(what));
      // Switched off again, or to another camera, while it was being set up.
      if (engine !== this.engine || current()) return;
      if (source === 'camera' && this.camera) await engine.swapCamera(this.camera);
      else if (source === 'camera' || !this.screen) await engine.stopSending(source);
    } catch {
      if (engine !== this.engine || !current()) return;
      this.stop(source);
      say(
        source === 'camera'
          ? 'Your camera could not be shown to the others. Try again.'
          : 'Your screen could not be shown to the others. Try again.',
        'error',
      );
    }
  }

  private encoding(): Encoding {
    const { screenKind, quality } = usePrefs.getState();
    return screenEncoding(screenKind, clampQuality(quality, useVoice.getState().maxQuality));
  }

  /** The person chose another quality, or an admin lowered the highest one. */
  private async tune(): Promise<void> {
    const { screen } = this;
    if (!screen) return;
    const encoding = this.encoding();
    await limitTo(screen.video, encoding);
    await this.engine?.tuneScreen(encoding).catch(() => undefined);
  }

  private view(): void {
    this.engine?.setViewing({
      watching: useVideo.getState().watching,
      elements: this.elements,
      saveData: usePrefs.getState().saveData,
    });
  }

  private paint(): void {
    for (const [element, source] of this.own) {
      const track = source === 'camera' ? this.camera : (this.screen?.video ?? null);
      const shown = (element.srcObject as MediaStream | null)?.getVideoTracks()[0] ?? null;
      if (shown !== track) element.srcObject = track && new MediaStream([track]);
    }
  }

  private me(): string {
    return appStore.getState().me?.id ?? '';
  }
}
