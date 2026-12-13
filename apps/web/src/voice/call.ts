import { VOICE_SIGNAL_PATH, type VoicePass } from '@harmony/shared';
import { api } from '../api/client.js';
import { appStore } from '../store/store.js';
import { useUi } from '../store/ui.js';
import { IDLE_CALL, setCallListener, useVoice, type Call } from '../store/voice.js';
import type { DropReason, EngineEvents, VoiceEngine } from './engine.js';
import {
  ENDED,
  isFinal,
  joinMessage,
  LOST_TOO_LONG,
  micProblem,
  UNREACHABLE,
  UNSUPPORTED,
} from './messages.js';
import { streamKey, usePrefs, volumeOf } from './prefs.js';
import { listenForPushKey } from './pushToTalk.js';
import { chime } from './sounds.js';
import { useVideo, VideoControl } from './video.js';

const RETRY_DELAYS_MS = [500, 2000, 4000, 8000, 15_000];
/**
 * After this long the call is over. A laptop that wakes up the next morning must not walk back
 * into a channel with its microphone open.
 */
const GIVE_UP_MS = 2 * 60_000;
/** The media server's "removed" can arrive before our own server's reason for it. */
const REASON_WAIT_MS = 1500;

export interface CallDeps {
  loadEngine: () => Promise<{ createEngine: (events: EngineEvents) => VoiceEngine }>;
  /** Identifies this tab, so a newer device can take the call over. */
  session: string;
}

const signalUrl = () => `${location.origin.replace(/^http/, 'ws')}${VOICE_SIGNAL_PATH}`;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs this device's one call and keeps the voice store in step with it. */
export class CallController {
  private engine: VoiceEngine | null = null;
  /** Grows whenever the person or the server starts something new; older work then stops. */
  private turn = 0;
  private asked = 0;
  private lostAt: number | null = null;
  /** Muted by the person before they deafened themselves. */
  private mutedBefore = false;
  private wakeLock: WakeLockSentinel | null = null;
  private off: (() => void)[] = [];
  readonly video = new VideoControl(() => {
    if (this.inCall()) void this.report();
  });

  constructor(private readonly deps: CallDeps) {}

  start(): void {
    setCallListener((frame) => {
      const { call } = useVoice.getState();
      switch (frame.type) {
        case 'hello':
          if (this.inCall()) void this.report();
          return;
        case 'voice.ended':
          if (frame.session !== this.deps.session || frame.channelId !== call?.channelId) return;
          if (call.state === 'ended') return;
          if (frame.reason === 'voice_off') return;
          this.end(
            ENDED[frame.reason],
            frame.reason === 'taken_over'
              ? 'Use this device'
              : frame.reason === 'removed'
                ? 'Join again'
                : undefined,
          );
          return;
        case 'voice.video_stopped':
          if (frame.session === this.deps.session) this.video.moderated();
          return;
        case 'voice.move':
          if (frame.session !== this.deps.session || !this.inCall()) return;
          void this.join(frame.channelId).then(() => {
            const name = appStore.getState().channels[frame.channelId]?.name;
            if (useVoice.getState().call?.channelId === frame.channelId) {
              useUi
                .getState()
                .pushToast(`A moderator moved you to ${name ?? 'another channel'}.`, 'info');
            }
          });
          return;
        default:
      }
    });
    const onVisible = () => void this.stayAwake();
    document.addEventListener('visibilitychange', onVisible);
    this.off = [
      usePrefs.subscribe(() => this.apply()),
      // Switched off by an admin, or found to be off after the app was offline.
      useVoice.subscribe(({ enabled, call }) => {
        if (enabled || !call) return;
        if (call.state !== 'ended') useUi.getState().pushToast(ENDED.voice_off, 'info');
        void this.close();
      }),
      () => document.removeEventListener('visibilitychange', onVisible),
      listenForPushKey((talking) => this.talk(talking)),
      this.video.start(),
    ];
  }

  stop(): void {
    for (const off of this.off) off();
    void this.close();
  }

  /** Joins, or switches from the current channel. A refusal leaves a running call alone. */
  async join(channelId: string): Promise<void> {
    const before = useVoice.getState().call;
    if (before?.channelId === channelId && before.state !== 'ended') return;
    if (typeof RTCPeerConnection === 'undefined') {
      this.show({ channelId, state: 'ended', message: UNSUPPORTED });
      return;
    }
    const ask = ++this.asked;
    const staying = this.inCall();
    if (!staying) {
      this.turn++;
      this.show({ channelId, state: 'connecting' });
    }
    let pass: VoicePass;
    try {
      pass = await this.pass(channelId);
    } catch (error) {
      if (ask !== this.asked) return;
      if (staying) useUi.getState().pushToast(joinMessage(error));
      else this.end(joinMessage(error), 'Try again');
      return;
    }
    if (ask !== this.asked) return;
    const turn = ++this.turn;
    // The camera and the screen were meant for the people in the old channel.
    this.video.reset();
    this.show({ channelId, state: 'connecting' });
    useVoice.setState({ speaking: new Set() });
    try {
      await this.connect(turn, pass);
    } catch {
      if (turn !== this.turn) return;
      this.release();
      this.end(UNREACHABLE, 'Try again');
      return;
    }
    if (turn === this.turn) void chime('join');
  }

  /** Opens someone's shared screen, joining their channel first when that is needed. */
  async watch(channelId: string, userId: string): Promise<void> {
    await this.join(channelId);
    if (useVoice.getState().call?.channelId === channelId && this.inCall()) {
      this.video.watch(userId);
    }
  }

  /** The person hangs up, or puts an ended call's message away. */
  async leave(): Promise<void> {
    const ended = useVoice.getState().call?.state === 'ended';
    const closing = this.close();
    if (!ended) {
      this.release();
      void chime('leave');
    }
    await closing;
  }

  toggleMute(): void {
    const { muted, deafened, micProblem: problem } = useVoice.getState();
    if (problem) {
      useVoice.setState({ muted: false, deafened: false });
      this.retryMic();
      return;
    }
    useVoice.setState(deafened ? { muted: false, deafened: false } : { muted: !muted });
    this.changed();
  }

  toggleDeafen(): void {
    const { muted, deafened } = useVoice.getState();
    if (!deafened) this.mutedBefore = muted;
    useVoice.setState({ deafened: !deafened, muted: deafened ? this.mutedBefore : true });
    this.changed();
  }

  /** Push to talk. */
  talk(talking: boolean): void {
    if (useVoice.getState().talking === talking) return;
    useVoice.setState({ talking });
    this.apply();
  }

  retryMic(): void {
    useVoice.setState({ micProblem: null });
    this.changed();
  }

  async allowSound(): Promise<void> {
    await this.engine?.allowSound().catch(() => undefined);
  }

  private inCall(): boolean {
    const state = useVoice.getState().call?.state;
    return state === 'connected' || state === 'reconnecting';
  }

  private show(call: Call): void {
    useVoice.setState({ call });
  }

  private pass(channelId: string): Promise<VoicePass> {
    const { muted, deafened } = useVoice.getState();
    return api.joinVoice(channelId, { session: this.deps.session, muted, deafened });
  }

  /** Gives the seat back without waiting; the server would notice by itself a little later. */
  private release(): void {
    api.leaveVoice(this.deps.session).catch(() => undefined);
  }

  /** Tells the others; without a working microphone this person is as good as muted. */
  private async report(): Promise<void> {
    const { muted, deafened, micProblem: problem } = useVoice.getState();
    await api
      .updateVoiceSelf({
        session: this.deps.session,
        muted: muted || problem !== null,
        deafened,
        watching: [...useVideo.getState().watching],
      })
      .catch(() => undefined);
  }

  private changed(): void {
    this.apply();
    if (this.inCall()) void this.report();
  }

  /** Hands the current choices to the connection. */
  private apply(): void {
    const prefs = usePrefs.getState();
    const { muted, deafened, canSpeak, talking, micProblem: problem } = useVoice.getState();
    this.engine?.setListening({
      deafened,
      outputId: prefs.outputId,
      volume: (userId, ofScreen) =>
        volumeOf(usePrefs.getState(), ofScreen ? streamKey(userId) : userId),
    });
    if (!problem) {
      this.engine?.setMic({
        publish: canSpeak,
        muted,
        open: prefs.mode === 'open' || talking,
        deviceId: prefs.inputId,
      });
    }
    void this.stayAwake();
  }

  private async connect(turn: number, pass: VoicePass): Promise<void> {
    const { createEngine } = await this.deps.loadEngine();
    if (turn !== this.turn) return;
    const old = this.engine;
    this.engine = null;
    await old?.close();
    if (turn !== this.turn) return;
    const current = () => this.engine === engine;
    const engine: VoiceEngine = createEngine({
      reconnecting: () => {
        if (!current()) return;
        this.lostAt ??= Date.now();
        this.show({ channelId: pass.channelId, state: 'reconnecting' });
        useVoice.setState({ speaking: new Set() });
      },
      reconnected: () => {
        if (!current()) return;
        if (this.gaveUp()) {
          this.end(LOST_TOO_LONG, 'Join again');
          this.release();
          return;
        }
        this.lostAt = null;
        this.show({ channelId: pass.channelId, state: 'connected' });
        this.changed();
      },
      dropped: (reason) => {
        if (current()) void this.dropped(turn, pass.channelId, reason);
      },
      speaking: (userIds) => {
        if (current()) useVoice.setState({ speaking: new Set(userIds) });
      },
      joined: () => {
        if (current() && useVoice.getState().call?.state === 'connected') void chime('join');
      },
      left: (userId) => {
        if (!current()) return;
        this.video.left(userId);
        if (useVoice.getState().call?.state === 'connected') void chime('leave');
      },
      rights: (rights) => {
        if (!current()) return;
        useVoice.setState({ canSpeak: rights.canSpeak });
        this.video.rights(rights);
        this.apply();
      },
      videos: (videos) => {
        if (current()) this.video.received(videos);
      },
      videoCut: (source) => {
        if (current()) this.video.cut(source);
      },
      needsTap: (needsTap) => {
        if (turn === this.turn) useVoice.setState({ needsTap });
      },
      micFailed: (error) => {
        if (!current() || useVoice.getState().call?.state !== 'connected') return;
        const problem = micProblem(error);
        useVoice.setState({ micProblem: problem });
        void this.report();
      },
    });
    try {
      await engine.connect(signalUrl(), pass.token);
    } catch (error) {
      void engine.close();
      throw error;
    }
    if (turn !== this.turn) {
      void engine.close();
      return;
    }
    this.engine = engine;
    this.lostAt = null;
    useVoice.setState({ canSpeak: pass.canSpeak, micProblem: null });
    this.show({ channelId: pass.channelId, state: 'connected' });
    this.video.connected(engine, pass);
    // Someone can mute themselves while the connection is being made, so tell the others too.
    this.changed();
  }

  private gaveUp(): boolean {
    return this.lostAt !== null && Date.now() - this.lostAt > GIVE_UP_MS;
  }

  /** The connection ended and nobody here asked for it. */
  private async dropped(turn: number, channelId: string, reason: DropReason): Promise<void> {
    this.engine = null;
    this.video.disconnected();
    this.lostAt ??= Date.now();
    useVoice.setState({ speaking: new Set() });
    if (reason === 'replaced') {
      this.end(ENDED.taken_over, 'Use this device');
      return;
    }
    if (reason === 'removed') {
      await wait(REASON_WAIT_MS);
      if (turn !== this.turn) return;
    }
    this.show({ channelId, state: 'reconnecting' });
    for (let attempt = 0; ; attempt++) {
      await wait(RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)] ?? 0);
      if (turn !== this.turn) return;
      if (this.gaveUp()) {
        this.release();
        this.end(LOST_TOO_LONG, 'Join again');
        return;
      }
      try {
        const pass = await this.pass(channelId);
        if (turn !== this.turn) return;
        await this.connect(turn, pass);
        return;
      } catch (error) {
        if (turn !== this.turn) return;
        if (isFinal(error)) {
          this.end(joinMessage(error), 'Try again');
          return;
        }
      }
    }
  }

  /** Ends the call but leaves its message on screen, with a button to go back in. */
  private end(message: string, retryLabel?: string): void {
    const { call } = useVoice.getState();
    if (this.inCall()) void chime('leave');
    this.turn++;
    this.asked++;
    const engine = this.engine;
    this.engine = null;
    this.lostAt = null;
    this.video.reset();
    void engine?.close();
    useVoice.setState({
      ...IDLE_CALL,
      call: call && {
        channelId: call.channelId,
        state: 'ended',
        message,
        ...(retryLabel && { retryLabel }),
      },
    });
    void this.stayAwake();
  }

  private async close(): Promise<void> {
    this.turn++;
    this.asked++;
    const engine = this.engine;
    this.engine = null;
    this.lostAt = null;
    this.video.reset();
    useVoice.setState(IDLE_CALL);
    void this.stayAwake();
    await engine?.close();
  }

  /** A phone that locks its screen stops sending sound, so the screen stays on during a call. */
  private async stayAwake(): Promise<void> {
    const wanted =
      this.inCall() &&
      usePrefs.getState().keepAwake &&
      window.matchMedia('(pointer: coarse)').matches;
    if (!wanted) {
      const lock = this.wakeLock;
      this.wakeLock = null;
      await lock?.release().catch(() => undefined);
      return;
    }
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    if (this.wakeLock && !this.wakeLock.released) return;
    this.wakeLock = await navigator.wakeLock.request('screen').catch(() => null);
  }
}
