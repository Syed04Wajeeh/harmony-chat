import type { ServerFrame, VoiceInfo, VoiceMember, VoiceRoom, VoiceStatus } from '@harmony/shared';
import { create } from 'zustand';
import { api } from '../api/client.js';
import { appStore } from './store.js';

export type CallState = 'connecting' | 'connected' | 'reconnecting' | 'ended';

/** Why this device's microphone is not in use although the person wants to speak. */
export type MicProblem = 'blocked' | 'missing' | 'busy' | 'insecure' | 'unsupported' | 'failed';

export interface Call {
  channelId: string;
  state: CallState;
  /** Set when `ended`: a sentence for the person, and what the button next to it says. */
  message?: string;
  retryLabel?: string;
}

type VoiceFrame = Extract<ServerFrame, { type: `voice.${string}` }>;

/** `enabled`: the whole interface hangs on it; false means nothing of voice is shown or loaded. */
interface VoiceState extends VoiceStatus {
  /** False until the server answered once, so a reload does not send people away from voice. */
  known: boolean;
  rooms: Record<string, VoiceRoom>;
  /** Revision of the last full list; older room updates are stale. */
  rev: number;
  call: Call | null;
  muted: boolean;
  deafened: boolean;
  canSpeak: boolean;
  micProblem: MicProblem | null;
  /** The browser holds the sound back until the person taps something. */
  needsTap: boolean;
  /** Push to talk is held down. */
  talking: boolean;
  speaking: ReadonlySet<string>;
  receiveInfo: (info: VoiceInfo) => void;
  receive: (frame: VoiceFrame) => void;
}

const NOBODY: ReadonlySet<string> = new Set();
const NO_MEMBERS: readonly VoiceMember[] = [];

export const IDLE_CALL = {
  call: null,
  canSpeak: true,
  micProblem: null,
  needsTap: false,
  talking: false,
  speaking: NOBODY,
} as const;

const statusOf = ({ enabled, maxPerChannel, camera, screen, maxQuality }: VoiceStatus) => ({
  enabled,
  maxPerChannel,
  camera,
  screen,
  maxQuality,
});

export const useVoice = create<VoiceState>()((set) => ({
  known: false,
  ...statusOf({
    enabled: false,
    maxPerChannel: 0,
    camera: false,
    screen: false,
    maxQuality: '720',
  }),
  rooms: {},
  rev: 0,
  ...IDLE_CALL,
  muted: false,
  deafened: false,
  receiveInfo: (info) =>
    set((state) => {
      if (!info.enabled) return { known: true, enabled: false, rooms: {}, rev: 0 };
      const newer = Object.values(state.rooms).filter((room) => room.rev > info.rev);
      return {
        known: true,
        ...statusOf(info),
        rev: info.rev,
        rooms: Object.fromEntries([...info.rooms, ...newer].map((room) => [room.channelId, room])),
      };
    }),
  receive: (frame) =>
    set((state) => {
      if (frame.type === 'voice.status') {
        return frame.enabled ? statusOf(frame) : { enabled: false, rooms: {}, rev: 0 };
      }
      if (frame.type !== 'voice.members') return state;
      const known = state.rooms[frame.channelId]?.rev ?? state.rev;
      if (frame.rev < known) return state;
      const { channelId, rev, members } = frame;
      return { rooms: { ...state.rooms, [channelId]: { channelId, rev, members } } };
    }),
}));

export const membersIn = (
  state: Pick<VoiceState, 'rooms'>,
  channelId: string,
): readonly VoiceMember[] => state.rooms[channelId]?.members ?? NO_MEMBERS;

let refreshTimer: ReturnType<typeof setTimeout> | undefined;

/** Asks for the full picture; several reasons to ask at once lead to one request. */
export function refreshVoice(delay = 0): void {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    api.voice().then(
      (info) => useVoice.getState().receiveInfo(info),
      () => undefined,
    );
  }, delay);
}

type Listener = (frame: VoiceFrame | { type: 'hello' }) => void;
let call: Listener | undefined;

/** The call code registers here once it is loaded, so this file never has to import it. */
export const setCallListener = (listener: Listener): void => {
  call = listener;
};

/** Every realtime frame passes here; only the ones that matter to voice do anything. */
export function routeVoiceFrame(frame: ServerFrame): void {
  switch (frame.type) {
    case 'hello':
      refreshVoice();
      call?.({ type: 'hello' });
      return;
    case 'voice.status':
      useVoice.getState().receive(frame);
      call?.(frame);
      if (frame.enabled) refreshVoice();
      return;
    case 'voice.members':
    case 'voice.ended':
    case 'voice.move':
    case 'voice.video_stopped':
      useVoice.getState().receive(frame);
      call?.(frame);
      return;
    case 'channel.joined':
      // Someone may already be inside a channel that just became visible.
      if (frame.channel.kind === 'voice' && useVoice.getState().enabled) refreshVoice(300);
      return;
    case 'backfill':
      // Between the list and the subscription an update can be missed.
      if (
        useVoice.getState().enabled &&
        appStore.getState().channels[frame.channelId]?.kind === 'voice'
      )
        refreshVoice(300);
      return;
    default:
  }
}
