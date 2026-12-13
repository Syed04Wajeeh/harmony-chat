import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { api, ApiError } from '../api/client.js';
import { useUi } from '../store/ui.js';
import { IDLE_CALL, routeVoiceFrame, useVoice } from '../store/voice.js';
import { CallController } from './call.js';
import type { EngineEvents, Listening, MicState, VoiceEngine } from './engine.js';
import { updatePrefs } from './prefs.js';

vi.mock('./sounds.js', () => ({ chime: vi.fn() }));

const SESSION = 'session-one';

class FakeEngine implements VoiceEngine {
  mic: MicState | null = null;
  listening: Listening | null = null;
  closed = false;
  constructor(
    readonly events: EngineEvents,
    private readonly works: () => boolean,
  ) {}
  connect = () => (this.works() ? Promise.resolve() : Promise.reject(new Error('no route')));
  setMic = (mic: MicState) => {
    this.mic = mic;
  };
  setListening = (listening: Listening) => {
    this.listening = listening;
  };
  allowSound = () => Promise.resolve();
  close = () => {
    this.closed = true;
    return Promise.resolve();
  };
}

let engines: FakeEngine[];
let reachable: boolean;
let call: CallController;
let joinVoice: MockInstance<typeof api.joinVoice>;
let update: MockInstance<typeof api.updateVoiceSelf>;
let leaveVoice: MockInstance<typeof api.leaveVoice>;

const engine = () => {
  const last = engines.at(-1);
  if (!last) throw new Error('Nothing connected yet');
  return last;
};
const current = () => useVoice.getState().call;
const toasts = () => useUi.getState().toasts.map((toast) => toast.message);
const ended = (
  channelId: string,
  reason: 'removed' | 'taken_over' | 'voice_off',
  session = SESSION,
) => routeVoiceFrame({ type: 'voice.ended', channelId, session, reason });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('RTCPeerConnection', class {});
  window.matchMedia = vi.fn().mockReturnValue({ matches: false });
  engines = [];
  reachable = true;
  useVoice.setState({ ...IDLE_CALL, enabled: true, muted: false, deafened: false, rooms: {} });
  useUi.setState({ toasts: [] });
  updatePrefs({ mode: 'open', inputId: '', outputId: '', volumes: {} });
  joinVoice = vi
    .spyOn(api, 'joinVoice')
    .mockImplementation((channelId) =>
      Promise.resolve({ channelId, token: 'pass', canSpeak: true }),
    );
  update = vi.spyOn(api, 'updateVoiceSelf').mockResolvedValue(undefined);
  leaveVoice = vi.spyOn(api, 'leaveVoice').mockResolvedValue(undefined);
  call = new CallController({
    session: SESSION,
    loadEngine: () =>
      Promise.resolve({
        createEngine: (events: EngineEvents) => {
          const made = new FakeEngine(events, () => reachable);
          engines.push(made);
          return made;
        },
      }),
  });
  call.start();
});

afterEach(() => {
  call.stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('joining', () => {
  it('says plainly when this browser cannot do calls', async () => {
    vi.stubGlobal('RTCPeerConnection', undefined);
    await call.join('1');
    expect(current()?.message).toContain('This browser cannot do voice calls.');
    expect(joinVoice).not.toHaveBeenCalled();
  });

  it('connects, opens the microphone and tells the server', async () => {
    await call.join('1');
    expect(current()).toEqual({ channelId: '1', state: 'connected' });
    expect(engine().mic).toEqual({ publish: true, muted: false, open: true, deviceId: '' });
    expect(update).toHaveBeenLastCalledWith({ session: SESSION, muted: false, deafened: false });
  });

  it('leaves the running call alone when the next channel is full', async () => {
    await call.join('1');
    joinVoice.mockRejectedValueOnce(new ApiError(409, 'voice_channel_full', 'It is full'));
    await call.join('2');
    expect(current()).toEqual({ channelId: '1', state: 'connected' });
    expect(engine().closed).toBe(false);
    expect(toasts()).toEqual(['It is full']);
    engine().events.speaking(['7']);
    expect(useVoice.getState().speaking.has('7'), 'still listens to the old call').toBe(true);
  });

  it('switches by closing the old connection, and the last of two quick clicks wins', async () => {
    await call.join('1');
    await Promise.all([call.join('2'), call.join('3')]);
    expect(engines[0]?.closed).toBe(true);
    expect(current()).toEqual({ channelId: '3', state: 'connected' });
    expect(engines.filter((made) => !made.closed)).toHaveLength(1);
  });

  it('says so when the media server cannot be reached, and gives the seat back', async () => {
    reachable = false;
    await call.join('1');
    expect(current()).toMatchObject({ state: 'ended', retryLabel: 'Try again' });
    expect(current()?.message).toContain('Tailscale');
    expect(leaveVoice).toHaveBeenCalledWith(SESSION);
    reachable = true;
    await call.join('1');
    expect(current()?.state).toBe('connected');
  });

  it('does not come back when the person leaves while it connects', async () => {
    const joining = call.join('1');
    await call.leave();
    await joining;
    expect(current()).toBeNull();
    expect(engines.every((made) => made.closed)).toBe(true);
  });
});

describe('microphone and sound', () => {
  it('deafening mutes, and undeafening restores what was before', async () => {
    await call.join('1');
    call.toggleDeafen();
    expect(engine().mic?.muted).toBe(true);
    expect(engine().listening?.deafened).toBe(true);
    call.toggleDeafen();
    expect(engine().mic?.muted).toBe(false);
    call.toggleMute();
    call.toggleDeafen();
    call.toggleDeafen();
    expect(engine().mic?.muted, 'was muted before').toBe(true);
    call.toggleDeafen();
    call.toggleMute();
    expect(useVoice.getState()).toMatchObject({ muted: false, deafened: false });
  });

  it('sends nothing with push to talk until the key is held', async () => {
    updatePrefs({ mode: 'push', pushKey: { code: 'F8', label: 'F8' } });
    await call.join('1');
    expect(engine().mic?.open).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'F8', key: 'F8' }));
    expect(engine().mic?.open).toBe(true);
    window.dispatchEvent(new Event('blur'));
    expect(engine().mic?.open).toBe(false);
  });

  it('leaves a letter key alone while the person types', async () => {
    updatePrefs({ mode: 'push', pushKey: { code: 'KeyV', label: 'V' } });
    await call.join('1');
    const field = document.createElement('textarea');
    document.body.append(field);
    const typed = new KeyboardEvent('keydown', {
      code: 'KeyV',
      key: 'v',
      bubbles: true,
      cancelable: true,
    });
    field.dispatchEvent(typed);
    expect(typed.defaultPrevented).toBe(false);
    expect(engine().mic?.open).toBe(false);
    field.remove();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV', key: 'v' }));
    expect(engine().mic?.open).toBe(true);
  });

  it('counts as muted while the microphone is blocked, and unmuting tries again', async () => {
    await call.join('1');
    engine().events.micFailed(new DOMException('no', 'NotAllowedError'));
    expect(useVoice.getState().micProblem).toBe('blocked');
    expect(update).toHaveBeenLastCalledWith({ session: SESSION, muted: true, deafened: false });
    call.toggleMute();
    expect(useVoice.getState()).toMatchObject({ micProblem: null, muted: false });
    expect(update).toHaveBeenLastCalledWith({ session: SESSION, muted: false, deafened: false });
  });

  it('lets go of the microphone when the right to speak goes away', async () => {
    await call.join('1');
    engine().events.canSpeak(false);
    expect(engine().mic?.publish).toBe(false);
    engine().events.canSpeak(true);
    expect(engine().mic?.publish).toBe(true);
  });
});

describe('losing the connection', () => {
  it('gets a new pass and reconnects, saying so meanwhile', async () => {
    await call.join('1');
    joinVoice.mockRejectedValueOnce(new TypeError('offline'));
    engine().events.dropped('lost');
    expect(current()?.state).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(600);
    expect(current()?.state).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(2100);
    expect(current()).toEqual({ channelId: '1', state: 'connected' });
    expect(engines).toHaveLength(2);
  });

  it('gives up after two minutes instead of walking back in the next morning', async () => {
    await call.join('1');
    joinVoice.mockRejectedValue(new TypeError('offline'));
    engine().events.dropped('lost');
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(current()).toMatchObject({ state: 'ended', retryLabel: 'Join again' });
    const asked = joinVoice.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(joinVoice.mock.calls).toHaveLength(asked);
  });

  it('does not resume a call that slept for hours', async () => {
    await call.join('1');
    engine().events.reconnecting();
    vi.setSystemTime(Date.now() + 8 * 3600_000);
    engine().events.reconnected();
    expect(current()?.state).toBe('ended');
    expect(engines[0]?.closed).toBe(true);
  });

  it('stops asking when the server says no for good', async () => {
    await call.join('1');
    joinVoice.mockRejectedValue(new ApiError(403, 'missing_permission', 'You cannot join'));
    engine().events.dropped('lost');
    await vi.advanceTimersByTimeAsync(600);
    expect(current()).toMatchObject({ state: 'ended', message: 'You cannot join' });
  });
});

describe('what the server decides', () => {
  it('shows why a moderator ended the call instead of reconnecting', async () => {
    await call.join('1');
    engine().events.dropped('removed');
    ended('1', 'removed');
    await vi.advanceTimersByTimeAsync(5000);
    expect(current()).toMatchObject({ state: 'ended', retryLabel: 'Join again' });
    expect(joinVoice).toHaveBeenCalledTimes(1);
  });

  it('ignores what is meant for another device', async () => {
    await call.join('1');
    ended('1', 'removed', 'session-two');
    routeVoiceFrame({ type: 'voice.move', session: 'session-two', channelId: '2' });
    await vi.advanceTimersByTimeAsync(100);
    expect(current()).toEqual({ channelId: '1', state: 'connected' });
  });

  it('follows a moderator who moves this person', async () => {
    await call.join('1');
    routeVoiceFrame({ type: 'voice.move', session: SESSION, channelId: '2' });
    await vi.advanceTimersByTimeAsync(0);
    expect(current()).toEqual({ channelId: '2', state: 'connected' });
    expect(toasts()[0]).toMatch(/moved you/);
  });

  it('hangs up and leaves nothing on screen when voice is turned off', async () => {
    vi.spyOn(api, 'voice').mockRejectedValue(new Error('not asked'));
    await call.join('1');
    routeVoiceFrame({ type: 'voice.status', enabled: false, maxPerChannel: 10 });
    expect(current()).toBeNull();
    expect(engine().closed).toBe(true);
    expect(toasts()).toEqual(['Voice was turned off for everyone.']);
  });

  it('tells a server that restarted what the person had switched off', async () => {
    vi.spyOn(api, 'voice').mockRejectedValue(new Error('not asked'));
    await call.join('1');
    call.toggleMute();
    update.mockClear();
    routeVoiceFrame({ type: 'hello' } as Parameters<typeof routeVoiceFrame>[0]);
    expect(update).toHaveBeenCalledWith({ session: SESSION, muted: true, deafened: false });
  });
});
