import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { api } from '../api/client.js';
import { appStore } from '../store/store.js';
import { useUi } from '../store/ui.js';
import { IDLE_CALL, routeVoiceFrame, useVoice } from '../store/voice.js';
import { CallController } from './call.js';
import type { EngineEvents, RemoteVideo } from './engine.js';
import { updatePrefs } from './prefs.js';
import { FakeEngine } from './testing.js';
import { useVideo } from './video.js';

vi.mock('./sounds.js', () => ({ chime: vi.fn() }));

const SESSION = 'session-one';
const STATUS = {
  type: 'voice.status',
  enabled: true,
  maxPerChannel: 10,
  camera: true,
  screen: true,
  maxQuality: '1440',
} as const;

class FakeTrack extends EventTarget {
  readyState = 'live';
  contentHint = '';
  kind = 'video';
  constraints: MediaTrackConstraints = {};
  constructor(private readonly settings: MediaTrackSettings = {}) {
    super();
  }
  getSettings = () => this.settings;
  getConstraints = () => this.constraints;
  applyConstraints = (wanted: MediaTrackConstraints) => {
    this.constraints = wanted;
    return Promise.resolve();
  };
  stop = () => {
    this.readyState = 'ended';
  };
  /** What the browser's own "Stop sharing" button does. */
  endedOutside() {
    this.stop();
    this.dispatchEvent(new Event('ended'));
  }
}
const stream = (track: FakeTrack) => ({ getVideoTracks: () => [track], getAudioTracks: () => [] });

const screen = (userId: string): RemoteVideo => ({
  userId,
  source: 'screen',
  sound: false,
  paused: false,
});

let engines: FakeEngine[];
let running: RemoteVideo[];
let call: CallController;
let update: MockInstance<typeof api.updateVoiceSelf>;
let camera: FakeTrack;
let shared: FakeTrack;
let getUserMedia: ReturnType<typeof vi.fn<() => Promise<unknown>>>;
let getDisplayMedia: ReturnType<typeof vi.fn<() => Promise<unknown>>>;

const engine = () => {
  const last = engines.at(-1);
  if (!last) throw new Error('Nothing connected yet');
  return last;
};
const toasts = () => useUi.getState().toasts.map((toast) => toast.message);

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('RTCPeerConnection', class {});
  vi.stubGlobal(
    'MediaStream',
    class {
      constructor(private readonly tracks: unknown[]) {}
      getVideoTracks = () => this.tracks;
    },
  );
  window.matchMedia = vi.fn().mockReturnValue({ matches: false });
  camera = new FakeTrack({ facingMode: 'user' });
  shared = new FakeTrack({ width: 3840, height: 2160, frameRate: 30, displaySurface: 'window' });
  getUserMedia = vi.fn(() => Promise.resolve(stream(camera)));
  getDisplayMedia = vi.fn(() => Promise.resolve(stream(shared)));
  vi.stubGlobal('navigator', {
    userAgent: 'test',
    mediaDevices: { getUserMedia, getDisplayMedia, getSupportedConstraints: () => ({}) },
  });
  engines = [];
  running = [];
  appStore.setState({
    me: { id: 'me' } as never,
    users: { ada: { id: 'ada', displayName: 'Ada' } as never },
  });
  useVoice.setState({ ...IDLE_CALL, ...STATUS, rooms: {} });
  useUi.setState({ toasts: [] });
  updatePrefs({ screenKind: 'text', quality: '1080', saveData: false, cameraId: '' });
  vi.spyOn(api, 'joinVoice').mockImplementation((channelId) =>
    Promise.resolve({
      channelId,
      token: 'pass',
      canSpeak: true,
      canCamera: true,
      canScreen: true,
    }),
  );
  vi.spyOn(api, 'voice').mockRejectedValue(new Error('not asked'));
  vi.spyOn(api, 'leaveVoice').mockResolvedValue(undefined);
  update = vi.spyOn(api, 'updateVoiceSelf').mockResolvedValue(undefined);
  call = new CallController({
    session: SESSION,
    loadEngine: () =>
      Promise.resolve({
        createEngine: (events: EngineEvents) => {
          const made = new FakeEngine(events, () => true, running);
          engines.push(made);
          return made;
        },
      }),
  });
  call.start();
  await call.join('1');
});

afterEach(async () => {
  await call.leave();
  call.stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('watching a shared screen', () => {
  it('asks for nothing until the person chooses to, and says who watches', () => {
    engine().show(screen('ada'));
    expect(engine().viewing?.watching.size).toBe(0);
    call.video.watch('ada');
    expect([...(engine().viewing?.watching ?? [])]).toEqual(['ada']);
    expect(useVideo.getState().focus).toBe('ada screen');
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ watching: ['ada'] }));
    call.video.unwatch('ada');
    expect(engine().viewing?.watching.size).toBe(0);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ watching: [] }));
  });

  it('says so when the share ends, and does not open the next one by itself', async () => {
    engine().show(screen('ada'));
    call.video.watch('ada');
    engine().show();
    await vi.advanceTimersByTimeAsync(200);
    expect(toasts()).toEqual(['Ada stopped sharing.']);
    expect(useVideo.getState()).toMatchObject({ focus: null, full: false });
    engine().show(screen('ada'));
    expect(useVideo.getState().watching.size).toBe(0);
  });

  it('goes on by itself after the other side lost the connection for a moment', async () => {
    engine().show(screen('ada'));
    call.video.watch('ada');
    engine().show();
    engine().events.left('ada');
    await vi.advanceTimersByTimeAsync(5000);
    expect(toasts()).toEqual([]);
    engine().show(screen('ada'));
    expect(useVideo.getState().watching.has('ada')).toBe(true);
    expect(useVideo.getState().focus).toBe('ada screen');
  });

  it('goes on after this side had to connect again', async () => {
    engine().show(screen('ada'));
    call.video.watch('ada');
    running = [screen('ada')];
    engine().events.dropped('lost');
    await vi.advanceTimersByTimeAsync(600);
    expect(engines).toHaveLength(2);
    expect(engine().viewing?.watching.has('ada')).toBe(true);
    expect(toasts()).toEqual([]);
  });
});

describe('showing something', () => {
  it('shares at the chosen quality and says nothing when the picker is closed', async () => {
    await call.video.shareScreen(false);
    expect(engine().sends.screen).toBe(shared);
    expect(shared.constraints).toMatchObject({ width: { max: 1920 }, height: { max: 1080 } });
    expect(shared.contentHint).toBe('detail');
    call.video.stop('screen');
    expect(shared.readyState).toBe('ended');

    getDisplayMedia.mockImplementationOnce(async () => {
      await vi.advanceTimersByTimeAsync(3000);
      throw new DOMException('Permission denied', 'NotAllowedError');
    });
    await call.video.shareScreen(false);
    expect(useVideo.getState().screen).toBe('off');
    expect(toasts()).toEqual([]);
  });

  it('notices the browser\'s own "Stop sharing" button', async () => {
    await call.video.shareScreen(false);
    shared.endedOutside();
    expect(useVideo.getState().screen).toBe('off');
    expect(engine().sends.screen).toBeUndefined();
  });

  it('keeps the shared screen through a lost connection', async () => {
    await call.video.shareScreen(false);
    engine().events.dropped('lost');
    await vi.advanceTimersByTimeAsync(600);
    expect(engines).toHaveLength(2);
    expect(engine().sends.screen).toBe(shared);
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
  });

  it('lowers a running share when an admin lowers the highest quality', async () => {
    await call.video.shareScreen(false);
    routeVoiceFrame({ ...STATUS, maxQuality: '720' });
    await vi.advanceTimersByTimeAsync(0);
    expect(engine().sends.encoding?.height).toBe(720);
    expect(shared.constraints).toMatchObject({ height: { max: 720 } });
  });

  it('stops exactly what an admin switches off', async () => {
    await call.video.startCamera();
    await call.video.shareScreen(false);
    routeVoiceFrame({ ...STATUS, screen: false });
    expect(shared.readyState).toBe('ended');
    expect(camera.readyState).toBe('live');
    expect(useVideo.getState()).toMatchObject({ screen: 'off', camera: 'on' });
    expect(toasts()).toEqual(['An admin turned screen sharing off for everyone.']);
    expect(useVoice.getState().call?.state).toBe('connected');
  });

  it('lets a moderator end it, on this device only', async () => {
    await call.video.startCamera();
    routeVoiceFrame({ type: 'voice.video_stopped', session: 'another device' });
    expect(camera.readyState).toBe('live');
    routeVoiceFrame({ type: 'voice.video_stopped', session: SESSION });
    expect(camera.readyState).toBe('ended');
    expect(toasts()).toEqual(['A moderator turned your video off.']);
  });

  it('never takes a camera or a screen into another channel, nor keeps them after the call', async () => {
    await call.video.startCamera();
    await call.video.shareScreen(false);
    await call.join('2');
    expect(camera.readyState).toBe('ended');
    expect(shared.readyState).toBe('ended');
    expect(engine().sends).toEqual({});
  });

  it('drops a camera or a screen that arrives after it was called off', async () => {
    let allow = () => undefined as void;
    getUserMedia.mockImplementationOnce(
      () => new Promise((resolve) => (allow = () => resolve(stream(camera)))),
    );
    const starting = call.video.startCamera();
    call.video.stop('camera');
    allow();
    await starting;
    expect(camera.readyState).toBe('ended');
    expect(useVideo.getState().camera).toBe('off');
  });

  it('explains a blocked camera', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'));
    await call.video.startCamera();
    expect(useVideo.getState().camera).toBe('off');
    expect(toasts()[0]).toMatch(/camera/i);
    expect(engine().sends.camera).toBeUndefined();
  });
});
