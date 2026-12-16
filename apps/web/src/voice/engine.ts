import {
  ConnectionState,
  createLocalAudioTrack,
  DisconnectReason,
  LogLevel,
  Room,
  RoomEvent,
  setLogLevel,
  Track,
  VideoPreset,
  VideoQuality,
  type LocalAudioTrack,
  type LocalTrack,
  type LocalVideoTrack,
  type RemoteAudioTrack,
  type RemoteParticipant,
  type RemoteTrackPublication,
  type TrackPublishOptions,
} from 'livekit-client';
import type { ScreenCapture } from './capture.js';
import { CAMERA, SMALL_SCREEN, type Encoding } from './quality.js';

setLogLevel(LogLevel.warn);

export type DropReason = 'replaced' | 'removed' | 'lost';

export type VideoSource = 'camera' | 'screen';

/** A picture someone else sends, whether or not it is being received here. */
export interface RemoteVideo {
  userId: string;
  source: VideoSource;
  sound: boolean;
  /** Held back by the server because this connection is too slow for it. */
  paused: boolean;
}

/** What this device wants to receive. Nothing else is sent to it. */
export interface Viewing {
  /** Whose shared screens are open, picture and sound. */
  watching: ReadonlySet<string>;
  /** The elements on the page and whose picture belongs in each. */
  elements: ReadonlyMap<HTMLVideoElement, { userId: string; source: VideoSource }>;
  saveData: boolean;
}

export interface PublishRights {
  canSpeak: boolean;
  canCamera: boolean;
  canScreen: boolean;
}

export interface EngineEvents {
  reconnecting: () => void;
  reconnected: () => void;
  /** The connection is gone and this engine is finished; not sent after `close`. */
  dropped: (reason: DropReason) => void;
  speaking: (userIds: string[]) => void;
  joined: (userId: string) => void;
  left: (userId: string) => void;
  rights: (rights: PublishRights) => void;
  /** The whole list, after every change. */
  videos: (videos: RemoteVideo[]) => void;
  /** The server took this device's picture out of the call. */
  videoCut: (source: VideoSource) => void;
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
  volume: (userId: string, ofScreen: boolean) => number;
}

export interface VoiceEngine {
  connect: (url: string, token: string) => Promise<void>;
  setMic: (state: MicState) => void;
  setListening: (state: Listening) => void;
  setViewing: (state: Viewing) => void;
  videos: () => RemoteVideo[];
  sendCamera: (track: MediaStreamTrack) => Promise<void>;
  sendScreen: (capture: ScreenCapture, encoding: Encoding) => Promise<void>;
  /** Another camera, or a new quality, without the others losing the picture. */
  swapCamera: (track: MediaStreamTrack) => Promise<void>;
  tuneScreen: (encoding: Encoding) => Promise<void>;
  stopSending: (source: VideoSource) => Promise<void>;
  allowSound: () => Promise<void>;
  close: () => Promise<void>;
}

const CONNECT_TIMEOUT_MS = 10_000;
/** Plenty for speech in Opus. */
const AUDIO_BITRATE = 32_000;
/** A shared screen can be playing music. */
const SCREEN_AUDIO_BITRATE = 96_000;
/** A picture that only moves to another place on the page must not be requested afresh. */
const KEEP_MS = 800;

const SOURCE: Record<VideoSource, Track.Source> = {
  camera: Track.Source.Camera,
  screen: Track.Source.ScreenShare,
};

const isScreen = (source: Track.Source): boolean =>
  source === Track.Source.ScreenShare || source === Track.Source.ScreenShareAudio;

/** One connection to one voice channel: the only file that talks to LiveKit. */
export function createEngine(events: EngineEvents): VoiceEngine {
  const room = new Room({
    // Asks for a picture only as large as it is shown, and for none while it is out of sight.
    adaptiveStream: { pixelDensity: 'screen' },
    // Stops sending what nobody receives.
    dynacast: true,
    // A shared screen has to survive a new connection; the person cannot be asked again.
    stopLocalTrackOnUnpublish: false,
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
  let viewing: Viewing = { watching: new Set(), elements: new Map(), saveData: false };
  let later: ReturnType<typeof setTimeout> | undefined;
  const sent = new Map<Track.Source, LocalTrack>();

  const tell = <K extends keyof EngineEvents>(event: K, ...args: Parameters<EngineEvents[K]>) => {
    if (!closed) (events[event] as (...values: Parameters<EngineEvents[K]>) => void)(...args);
  };

  function applyVolume(track: RemoteAudioTrack, userId: string) {
    const volume = listening.volume(userId, isScreen(track.source));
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

  function wants(publication: RemoteTrackPublication, userId: string): boolean {
    if (isScreen(publication.source)) return viewing.watching.has(userId);
    if (publication.kind === Track.Kind.Audio) return true;
    return [...viewing.elements.values()].some(
      (shown) => shown.userId === userId && shown.source === 'camera',
    );
  }

  /** Asks for exactly what is wanted and puts each picture into its elements. */
  function receive(now = true) {
    let dropped = false;
    for (const person of room.remoteParticipants.values()) {
      for (const publication of person.trackPublications.values()) {
        const wanted = wants(publication, person.identity);
        if (!wanted && !now && publication.isDesired) dropped = true;
        else if (wanted !== publication.isDesired) publication.setSubscribed(wanted);
        const { track } = publication;
        if (track?.kind !== Track.Kind.Video || !wanted) continue;
        publication.setVideoQuality(viewing.saveData ? VideoQuality.LOW : VideoQuality.HIGH);
        for (const element of track.attachedElements) {
          if (!viewing.elements.has(element as HTMLVideoElement)) track.detach(element);
        }
        for (const [element, shown] of viewing.elements) {
          const here =
            shown.userId === person.identity && SOURCE[shown.source] === publication.source;
          if (here && !track.attachedElements.includes(element)) track.attach(element);
        }
      }
    }
    clearTimeout(later);
    if (dropped) later = setTimeout(() => !closed && receive(), KEEP_MS);
  }

  function listVideos(): RemoteVideo[] {
    const videos: RemoteVideo[] = [];
    for (const person of room.remoteParticipants.values()) {
      for (const source of ['camera', 'screen'] as const) {
        const publication = person.getTrackPublication(SOURCE[source]);
        if (!publication || publication.isMuted) continue;
        videos.push({
          userId: person.identity,
          source,
          sound:
            source === 'screen' &&
            person.getTrackPublication(Track.Source.ScreenShareAudio) !== undefined,
          paused: publication.track?.streamState === Track.StreamState.Paused,
        });
      }
    }
    return videos;
  }

  /** While the connection is being repaired LiveKit forgets everyone; that is not news. */
  function tellVideos() {
    if (room.state === ConnectionState.Connected) tell('videos', listVideos());
  }

  function changed() {
    receive();
    tellVideos();
  }

  async function send(
    source: Track.Source,
    track: MediaStreamTrack,
    options: TrackPublishOptions,
  ): Promise<void> {
    const { track: made } = await room.localParticipant.publishTrack(track, { source, ...options });
    if (made) sent.set(source, made);
  }

  async function unsend(source: Track.Source): Promise<void> {
    const track = sent.get(source);
    if (!track) return;
    sent.delete(source);
    await room.localParticipant.unpublishTrack(track, false).catch(() => undefined);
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
    .on(RoomEvent.Reconnected, () => {
      tell('reconnected');
      changed();
    })
    .on(RoomEvent.Disconnected, (reason) => {
      clearTimeout(later);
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
    .on(RoomEvent.ParticipantConnected, (person) => {
      tell('joined', person.identity);
      changed();
    })
    .on(RoomEvent.ParticipantDisconnected, (person) => tell('left', person.identity))
    .on(RoomEvent.ParticipantPermissionsChanged, (_previous, person) => {
      if (person !== room.localParticipant) return;
      const { canPublish = false, canPublishSources = [] } =
        room.localParticipant.permissions ?? {};
      const may = (source: Track.Source) =>
        canPublish &&
        (canPublishSources.length === 0 || canPublishSources.includes(Track.sourceToProto(source)));
      tell('rights', {
        canSpeak: may(Track.Source.Microphone),
        canCamera: may(Track.Source.Camera),
        canScreen: may(Track.Source.ScreenShare),
      });
    })
    .on(RoomEvent.LocalTrackUnpublished, ({ track, source }) => {
      // The server took the right to speak away; the browser's microphone light must go out too.
      if (track === mic) dropMic();
      if (!track || sent.get(source) !== track) return;
      sent.delete(source);
      if (source === Track.Source.Camera) tell('videoCut', 'camera');
      if (source === Track.Source.ScreenShare) tell('videoCut', 'screen');
      if (source === Track.Source.ScreenShareAudio) track.stop();
    })
    .on(RoomEvent.TrackPublished, changed)
    .on(RoomEvent.TrackUnpublished, changed)
    .on(RoomEvent.TrackMuted, tellVideos)
    .on(RoomEvent.TrackUnmuted, tellVideos)
    .on(RoomEvent.TrackStreamStateChanged, tellVideos)
    .on(RoomEvent.AudioPlaybackStatusChanged, (canPlay) => tell('needsTap', !canPlay))
    .on(RoomEvent.TrackSubscribed, (track, _publication, person) => {
      if (track.kind === Track.Kind.Video) receive(false);
      if (track.kind !== Track.Kind.Audio) return;
      const audio = track as RemoteAudioTrack;
      const element = audio.attach();
      element.hidden = true;
      document.body.append(element);
      applyVolume(audio, person.identity);
    })
    .on(RoomEvent.TrackUnsubscribed, (track) => {
      const elements = track.detach();
      // The sound elements were made here, the pictures belong to the page.
      if (track.kind === Track.Kind.Audio) for (const element of elements) element.remove();
    });

  return {
    async connect(url, token) {
      await room.connect(url, token, {
        autoSubscribe: false,
        maxRetries: 1,
        websocketTimeout: CONNECT_TIMEOUT_MS,
        peerConnectionTimeout: CONNECT_TIMEOUT_MS,
        // LiveKit would otherwise ask public STUN servers for this device's address. The media
        // server is inside the same Tailscale network, so nothing outside is ever needed.
        rtcConfig: { iceServers: [] },
      });
      receive();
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
    setViewing(state) {
      viewing = state;
      receive(false);
    },
    videos: listVideos,
    async sendCamera(track) {
      await send(Track.Source.Camera, track, {
        videoCodec: 'vp8',
        simulcast: true,
        videoEncoding: { maxBitrate: CAMERA.bitrate, maxFramerate: CAMERA.fps },
        degradationPreference: CAMERA.prefer,
      });
    },
    async sendScreen({ video, audio }, { bitrate, fps, prefer }) {
      const { width, height } = SMALL_SCREEN;
      await send(Track.Source.ScreenShare, video, {
        videoCodec: 'vp8',
        simulcast: true,
        screenShareEncoding: { maxBitrate: bitrate, maxFramerate: fps },
        screenShareSimulcastLayers: [
          new VideoPreset(width, height, SMALL_SCREEN.bitrate, SMALL_SCREEN.fps),
        ],
        degradationPreference: prefer,
      });
      if (!audio) return;
      await send(Track.Source.ScreenShareAudio, audio, {
        audioPreset: { maxBitrate: SCREEN_AUDIO_BITRATE },
        forceStereo: true,
        dtx: false,
        red: false,
      });
    },
    async swapCamera(track) {
      await (sent.get(Track.Source.Camera) as LocalVideoTrack | undefined)?.replaceTrack(
        track,
        true,
      );
    },
    async tuneScreen({ bitrate, fps, prefer }) {
      const track = sent.get(Track.Source.ScreenShare) as LocalVideoTrack | undefined;
      if (!track?.sender) return;
      await track.setDegradationPreference(prefer);
      const parameters = track.sender.getParameters();
      const full = parameters.encodings.at(-1);
      if (!full) return;
      full.maxBitrate = bitrate;
      full.maxFramerate = fps;
      await track.sender.setParameters(parameters);
    },
    async stopSending(source) {
      await unsend(SOURCE[source]);
      if (source === 'screen') await unsend(Track.Source.ScreenShareAudio);
    },
    allowSound: () => room.startAudio(),
    async close() {
      closed = true;
      clearTimeout(later);
      dropMic();
      eachTrack((track) => {
        for (const element of track.detach()) element.remove();
      });
      // Whoever opened the camera or the screen also closes it.
      await room.disconnect(false);
    },
  };
}
