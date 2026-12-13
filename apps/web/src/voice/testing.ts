import type {
  EngineEvents,
  Listening,
  MicState,
  RemoteVideo,
  VideoSource,
  Viewing,
  VoiceEngine,
} from './engine.js';
import type { Encoding } from './quality.js';

/** Stands in for a connection in unit tests and remembers what it was asked to do. */
export class FakeEngine implements VoiceEngine {
  mic: MicState | null = null;
  listening: Listening | null = null;
  viewing: Viewing | null = null;
  sends: { camera?: MediaStreamTrack; screen?: MediaStreamTrack; encoding?: Encoding } = {};
  others: RemoteVideo[] = [];
  closed = false;

  constructor(
    readonly events: EngineEvents,
    private readonly works: () => boolean,
    others: RemoteVideo[] = [],
  ) {
    this.others = others;
  }

  /** What the media server would report. */
  show(...videos: RemoteVideo[]) {
    this.others = videos;
    this.events.videos(videos);
  }

  connect = () => (this.works() ? Promise.resolve() : Promise.reject(new Error('no route')));
  setMic = (mic: MicState) => {
    this.mic = mic;
  };
  setListening = (listening: Listening) => {
    this.listening = listening;
  };
  setViewing = (viewing: Viewing) => {
    this.viewing = viewing;
  };
  videos = () => this.others;
  sendCamera = (track: MediaStreamTrack) => {
    this.sends.camera = track;
    return Promise.resolve();
  };
  swapCamera = this.sendCamera;
  sendScreen = ({ video }: { video: MediaStreamTrack }, encoding: Encoding) => {
    this.sends = { ...this.sends, screen: video, encoding };
    return Promise.resolve();
  };
  tuneScreen = (encoding: Encoding) => {
    this.sends.encoding = encoding;
    return Promise.resolve();
  };
  stopSending = (source: VideoSource) => {
    delete this.sends[source];
    return Promise.resolve();
  };
  allowSound = () => Promise.resolve();
  close = () => {
    this.closed = true;
    return Promise.resolve();
  };
}
