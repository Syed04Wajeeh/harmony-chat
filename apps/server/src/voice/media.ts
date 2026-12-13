import {
  AccessToken,
  ParticipantInfo_State,
  RoomServiceClient,
  TrackSource,
  ServerError,
  WebhookReceiver,
} from 'livekit-server-sdk';

/** How long a join pass is good for. Joining needs it once; LiveKit renews it for people inside. */
export const PASS_TTL_SECONDS = 60;
/** LiveKit closes a room nobody came to, and one everybody left, after this long. */
const EMPTY_ROOM_SECONDS = 60;
const DEPARTURE_SECONDS = 20;

const ROOM_PREFIX = 'voice-';
const roomName = (channelId: string) => `${ROOM_PREFIX}${channelId}`;

export interface MediaParticipant {
  channelId: string;
  userId: string;
  session: string;
  /** Their audio path is up; before that they only opened the signalling connection. */
  active: boolean;
  canSpeak: boolean;
}

export interface PassRequest {
  channelId: string;
  userId: string;
  session: string;
  canSpeak: boolean;
}

/** The media server as the voice service sees it; tests put a fake in its place. */
export interface VoiceMedia {
  openRoom(channelId: string): Promise<void>;
  closeRoom(channelId: string): Promise<void>;
  rooms(): Promise<string[]>;
  participants(channelId: string): Promise<MediaParticipant[]>;
  remove(channelId: string, userId: string): Promise<void>;
  setCanSpeak(channelId: string, userId: string, canSpeak: boolean): Promise<void>;
  pass(request: PassRequest): Promise<string>;
  /** Throws unless the body was signed with our secret. */
  verifyWebhook(body: string, authorization: string | undefined): Promise<void>;
}

/** Microphone only: camera and screen sources join the list when step 10 adds their switches. */
const sources = (canSpeak: boolean) => (canSpeak ? [TrackSource.MICROPHONE] : []);

const ignoreMissing = (error: unknown): void => {
  if (error instanceof ServerError && error.status === 404) return;
  throw error;
};

export class LiveKitMedia implements VoiceMedia {
  private readonly client: RoomServiceClient;
  private readonly receiver: WebhookReceiver;

  constructor(
    url: string,
    private readonly apiKey: string,
    private readonly secret: string,
  ) {
    this.client = new RoomServiceClient(url, apiKey, secret, {
      requestTimeout: 5,
      failover: false,
    });
    this.receiver = new WebhookReceiver(apiKey, secret);
  }

  async openRoom(channelId: string): Promise<void> {
    await this.client.createRoom({
      name: roomName(channelId),
      emptyTimeout: EMPTY_ROOM_SECONDS,
      departureTimeout: DEPARTURE_SECONDS,
    });
  }

  async closeRoom(channelId: string): Promise<void> {
    await this.client.deleteRoom(roomName(channelId)).catch(ignoreMissing);
  }

  async rooms(): Promise<string[]> {
    const rooms = await this.client.listRooms();
    return rooms
      .filter((room) => room.name.startsWith(ROOM_PREFIX))
      .map((room) => room.name.slice(ROOM_PREFIX.length));
  }

  async participants(channelId: string): Promise<MediaParticipant[]> {
    const list = await this.client.listParticipants(roomName(channelId)).catch((error: unknown) => {
      ignoreMissing(error);
      return [];
    });
    return list
      .filter((participant) => participant.state !== ParticipantInfo_State.DISCONNECTED)
      .map((participant) => ({
        channelId,
        userId: participant.identity,
        session: participant.attributes['session'] ?? '',
        active: participant.state === ParticipantInfo_State.ACTIVE,
        canSpeak: participant.permission?.canPublish ?? false,
      }));
  }

  async remove(channelId: string, userId: string): Promise<void> {
    await this.client.removeParticipant(roomName(channelId), userId).catch(ignoreMissing);
  }

  async setCanSpeak(channelId: string, userId: string, canSpeak: boolean): Promise<void> {
    await this.client
      .updateParticipant(roomName(channelId), userId, {
        permission: {
          canSubscribe: true,
          canPublish: canSpeak,
          canPublishSources: sources(canSpeak),
          canPublishData: false,
        },
      })
      .catch(ignoreMissing);
  }

  async pass({ channelId, userId, session, canSpeak }: PassRequest): Promise<string> {
    const token = new AccessToken(this.apiKey, this.secret, {
      identity: userId,
      ttl: PASS_TTL_SECONDS,
      attributes: { session },
    });
    token.addGrant({
      roomJoin: true,
      room: roomName(channelId),
      canSubscribe: true,
      canPublish: canSpeak,
      canPublishSources: sources(canSpeak),
      canPublishData: false,
      canUpdateOwnMetadata: false,
    });
    return token.toJwt();
  }

  async verifyWebhook(body: string, authorization: string | undefined): Promise<void> {
    await this.receiver.receive(body, authorization);
  }
}
