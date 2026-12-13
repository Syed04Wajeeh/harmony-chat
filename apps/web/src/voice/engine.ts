import {
  createLocalAudioTrack,
  DisconnectReason,
  LogLevel,
  Room,
  RoomEvent,
  setLogLevel,
  Track,
  type LocalAudioTrack,
  type RemoteAudioTrack,
  type RemoteParticipant,
} from 'livekit-client';

setLogLevel(LogLevel.warn);

export type DropReason = 'replaced' | 'removed' | 'lost';

export interface EngineEvents {
  reconnecting: () => void;
  reconnected: () => void;
  /** The connection is gone and this engine is finished; not sent after `close`. */
  dropped: (reason: DropReason) => void;
  speaking: (userIds: string[]) => void;
  joined: (userId: string) => void;
  left: (userId: string) => void;
  canSpeak: (allowed: boolean) => void;
  needsTap: (needed: boolean) => void;
  micFailed: (error: unknown) => void;
}

/** What should be sent; `publish` keeps the microphone claimed, `open` lets sound through. */
export interface MicState {
  publish: boolean;
  muted: boolean;
  open: boolean;
  deviceId: string;
}

export interface Listening {
  deafened: boolean;
  outputId: string;
  volume: (userId: string) => number;
}

export interface VoiceEngine {
  connect: (url: string, token: string) => Promise<void>;
  setMic: (state: MicState) => void;
  setListening: (state: Listening) => void;
  allowSound: () => Promise<void>;
  close: () => Promise<void>;
}

const CONNECT_TIMEOUT_MS = 10_000;
/** Plenty for speech in Opus. */
const AUDIO_BITRATE = 32_000;

/** One connection to one voice channel. Step 10 adds camera and screen tracks next to the mic. */
export function createEngine(events: EngineEvents): VoiceEngine {
  const room = new Room({
    adaptiveStream: false,
    dynacast: false,
    disconnectOnPageLeave: true,
    publishDefaults: {
      audioPreset: { maxBitrate: AUDIO_BITRATE },
      dtx: true,
      red: true,
      stopMicTrackOnMute: false,
    },
  });
  let closed = false;
  let mic: LocalAudioTrack | null = null;
  let micDevice = '';
  let wanted: MicState = { publish: false, muted: true, open: false, deviceId: '' };
  let working: Promise<void> | null = null;
  let listening: Listening = { deafened: false, outputId: '', volume: () => 1 };

  const tell = <K extends keyof EngineEvents>(event: K, ...args: Parameters<EngineEvents[K]>) => {
    if (!closed) (events[event] as (...values: Parameters<EngineEvents[K]>) => void)(...args);
  };

  function applyVolume(track: RemoteAudioTrack, userId: string) {
    const volume = listening.volume(userId);
    track.setVolume(volume);
    // iPhones ignore the volume of an element but not `muted`.
    for (const element of track.attachedElements) {
      element.muted = listening.deafened || volume === 0;
    }
  }

  function eachTrack(visit: (track: RemoteAudioTrack, person: RemoteParticipant) => void) {
    for (const person of room.remoteParticipants.values()) {
      for (const publication of person.audioTrackPublications.values()) {
        if (publication.track) visit(publication.track as RemoteAudioTrack, person);
      }
    }
  }

  function dropMic() {
    mic?.stop();
    mic = null;
  }

  async function syncMic() {
    const { publish, muted, open, deviceId } = wanted;
    if (!publish) {
      if (!mic) return;
      const track = mic;
      mic = null;
      await room.localParticipant.unpublishTrack(track, true).catch(() => undefined);
      track.stop();
      return;
    }
    if (!mic) {
      const track = await createLocalAudioTrack({
        ...(deviceId && { deviceId }),
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      });
      if (closed) {
        track.stop();
        return;
      }
      micDevice = deviceId;
      // Silence it first: nothing may be heard of someone who joins muted.
      track.mediaStreamTrack.enabled = open && !muted;
      if (muted) await track.mute();
      try {
        await room.localParticipant.publishTrack(track, { source: Track.Source.Microphone });
      } catch (error) {
        track.stop();
        throw error;
      }
      mic = track;
    } else if (micDevice !== deviceId) {
      micDevice = deviceId;
      await mic.setDeviceId(deviceId || 'default');
    }
    if (muted !== mic.isMuted) await (muted ? mic.mute() : mic.unmute());
    mic.mediaStreamTrack.enabled = open && !muted;
  }

  const same = (a: MicState, b: MicState) =>
    a.publish === b.publish &&
    a.muted === b.muted &&
    a.open === b.open &&
    a.deviceId === b.deviceId;

  function runMic() {
    if (working) return;
    working = (async () => {
      let done: MicState;
      do {
        done = wanted;
        await syncMic();
      } while (!closed && !same(done, wanted));
    })()
      .catch((error: unknown) => tell('micFailed', error))
      .finally(() => {
        working = null;
      });
  }

  room
    .on(RoomEvent.SignalReconnecting, () => tell('reconnecting'))
    .on(RoomEvent.Reconnecting, () => tell('reconnecting'))
    .on(RoomEvent.Reconnected, () => tell('reconnected'))
    .on(RoomEvent.Disconnected, (reason) => {
      dropMic();
      tell(
        'dropped',
        reason === DisconnectReason.DUPLICATE_IDENTITY
          ? 'replaced'
          : reason === DisconnectReason.PARTICIPANT_REMOVED ||
              reason === DisconnectReason.ROOM_DELETED
            ? 'removed'
            : 'lost',
      );
    })
    .on(RoomEvent.ActiveSpeakersChanged, (people) =>
      tell(
        'speaking',
        people.map((person) => person.identity),
      ),
    )
    .on(RoomEvent.ParticipantConnected, (person) => tell('joined', person.identity))
    .on(RoomEvent.ParticipantDisconnected, (person) => tell('left', person.identity))
    .on(RoomEvent.ParticipantPermissionsChanged, (_previous, person) => {
      if (person === room.localParticipant) {
        tell('canSpeak', room.localParticipant.permissions?.canPublish ?? false);
      }
    })
    .on(RoomEvent.LocalTrackUnpublished, (publication) => {
      // The server took the right to speak away; the browser's microphone light must go out too.
      if (publication.track === mic) dropMic();
    })
    .on(RoomEvent.AudioPlaybackStatusChanged, (canPlay) => tell('needsTap', !canPlay))
    .on(RoomEvent.TrackSubscribed, (track, _publication, person) => {
      if (track.kind !== Track.Kind.Audio) return;
      const audio = track as RemoteAudioTrack;
      const element = audio.attach();
      element.hidden = true;
      document.body.append(element);
      applyVolume(audio, person.identity);
    })
    .on(RoomEvent.TrackUnsubscribed, (track) => {
      for (const element of track.detach()) element.remove();
    });

  return {
    async connect(url, token) {
      await room.connect(url, token, {
        maxRetries: 1,
        websocketTimeout: CONNECT_TIMEOUT_MS,
        peerConnectionTimeout: CONNECT_TIMEOUT_MS,
        // LiveKit would otherwise ask public STUN servers for this device's address. The media
        // server is inside the same Tailscale network, so nothing outside is ever needed.
        rtcConfig: { iceServers: [] },
      });
    },
    setMic(state) {
      wanted = state;
      // Push to talk must not wait for anything that is still in progress.
      if (mic && state.publish) mic.mediaStreamTrack.enabled = state.open && !state.muted;
      runMic();
    },
    setListening(state) {
      const moved = state.outputId !== listening.outputId;
      listening = state;
      eachTrack((track, person) => applyVolume(track, person.identity));
      if (moved) {
        void room.switchActiveDevice('audiooutput', state.outputId || 'default').catch(() => false);
      }
    },
    allowSound: () => room.startAudio(),
    async close() {
      closed = true;
      dropMic();
      eachTrack((track) => {
        for (const element of track.detach()) element.remove();
      });
      await room.disconnect();
    },
  };
}
