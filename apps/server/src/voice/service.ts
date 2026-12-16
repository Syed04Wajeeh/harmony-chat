import type { Redis } from 'ioredis';
import type { Kysely } from 'kysely';
import type {
  DirectoryUser,
  JoinVoiceBody,
  ModerateVoiceBody,
  UpdateVoiceSettingsBody,
  VoiceAdminInfo,
  VoiceEndReason,
  VoiceInfo,
  VoiceMember,
  VoicePass,
  VoiceRoom,
  VoiceSelfBody,
  VoiceSettings,
  VoiceStatus,
} from '@harmony/shared';
import type { Database } from '../db/schema.js';
import { AppError } from '../errors.js';
import { canModerate, memberRank, rankOf } from '../permissions/access.js';
import type { PermissionService } from '../permissions/service.js';
import type { EventBus } from '../realtime/events.js';
import type { MediaParticipant, PublishRights, VoiceMedia } from './media.js';
import { PENDING_SEAT_MS, VoiceSeats, type Seat, type SeatEntry } from './seats.js';
import { loadVoiceSettings, saveVoiceSettings } from './settings.js';

type Actor = Pick<DirectoryUser, 'id' | 'isAdmin'>;

const SWEEP_LOCK = 'harmony:voice:sweep';
const FAILURES = 'harmony:voice:failures';
/** A moved person's app gets this long to switch before they are simply taken out. */
const MOVE_GRACE_MS = 5000;

export interface VoiceLogger {
  warn(obj: object, msg: string): void;
}

export interface VoiceOptions {
  sweepMs: number;
  /** The same list that guards sign-in: a login taken off it loses its call too. */
  allowedLogins: readonly string[];
}

interface Rights extends PublishRights {
  mutedByModerator: boolean;
}

const sameRights = (a: PublishRights, b: PublishRights): boolean =>
  a.canSpeak === b.canSpeak && a.canCamera === b.canCamera && a.canScreen === b.canScreen;

/**
 * Voice channels. The media server is the truth about who is connected; Redis holds the seats
 * every app instance and every client works from. `reconcile` compares the two and the current
 * permissions and repairs whatever differs. It runs after each webhook, each permission change
 * and on a timer, so nothing depends on any single event arriving.
 */
export class VoiceService {
  private readonly seats: VoiceSeats;
  private timer: NodeJS.Timeout | undefined;
  private readonly moves = new Set<NodeJS.Timeout>();
  private running: Promise<void> | null = null;
  private again = false;

  constructor(
    private readonly db: Kysely<Database>,
    private readonly redis: Redis,
    private readonly events: EventBus,
    private readonly perms: PermissionService,
    /** Null when voice is not installed. */
    private readonly media: VoiceMedia | null,
    private readonly options: VoiceOptions,
    private readonly log: VoiceLogger,
  ) {
    this.seats = new VoiceSeats(redis);
  }

  start(): void {
    if (!this.media) return;
    this.timer = setInterval(() => void this.sweep(), this.options.sweepMs);
    this.timer.unref();
    this.nudge();
  }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    for (const move of this.moves) clearTimeout(move);
    await this.running;
  }

  /** Throws `voice_off` unless voice is installed and an admin has not switched it off. */
  requireOn = async (): Promise<void> => {
    await this.on();
  };

  private async on() {
    const settings = this.media && (await loadVoiceSettings(this.db));
    if (!this.media || !settings?.enabled) {
      throw new AppError(404, 'voice_off', 'Voice is turned off on this server');
    }
    return { media: this.media, settings };
  }

  async info(userId: string): Promise<VoiceInfo> {
    const settings = this.media && (await loadVoiceSettings(this.db));
    if (!settings?.enabled) return { ...statusOf(null), rooms: [], rev: 0 };
    const { rev, seats } = await this.seats.read();
    const rooms = roomsOf(seats, rev);
    const visible = new Set(
      rooms.length === 0
        ? []
        : (
            await this.db
              .selectFrom('channel_members')
              .select('channel_id')
              .where('user_id', '=', userId)
              .where('channel_id', 'in', [...new Set(rooms.map((room) => room.channelId))])
              .execute()
          ).map((row) => row.channel_id),
    );
    return {
      ...statusOf(settings),
      rooms: rooms.filter((room) => visible.has(room.channelId)),
      rev,
    };
  }

  /** Checks the rights and the limits, then hands out a pass for one channel. */
  async join(actor: Actor, channelId: string, body: JoinVoiceBody): Promise<VoicePass> {
    const { media, settings } = await this.on();
    const rights = await this.rights(actor.id, channelId, settings);
    if (!rights) {
      throw new AppError(403, 'missing_permission', 'You cannot join this voice channel');
    }
    const previous = await this.seats.get(actor.id);
    const seat: Seat = {
      channelId,
      session: body.session,
      pendingUntil: Date.now() + PENDING_SEAT_MS,
      muted: body.muted ?? false,
      deafened: body.deafened ?? false,
      canSpeak: rights.canSpeak,
      mutedByModerator: rights.mutedByModerator,
      camera: false,
      screen: false,
      watching: [],
      joinedAt: new Date().toISOString(),
    };
    const claimed = await this.seats.claim(actor.id, seat, settings);
    if (claimed === 'channel_full') {
      throw new AppError(409, 'voice_channel_full', 'This voice channel is full');
    }
    if (claimed === 'voice_full') {
      throw new AppError(409, 'voice_full', 'Too many people are in calls on this server');
    }
    try {
      await media.openRoom(channelId);
      // The newest device wins. In the same channel the media server replaces the old connection.
      if (previous && previous.seat.channelId !== channelId) {
        await media.remove(previous.seat.channelId, actor.id);
      }
    } catch (err) {
      this.log.warn({ err }, 'media server did not answer');
      await this.seats.swap(actor.id, JSON.stringify(seat), null);
      if (previous) await this.publish([previous.seat.channelId]);
      throw new AppError(503, 'voice_unreachable', 'The voice server is not answering');
    }
    if (previous) {
      await this.publish([previous.seat.channelId]);
      if (previous.seat.session !== body.session) await this.tell(previous, 'taken_over');
    }
    const { canSpeak, canCamera, canScreen } = rights;
    const may = { canSpeak, canCamera, canScreen };
    const request = { channelId, userId: actor.id, session: body.session, ...may };
    return { channelId, token: await media.pass(request), ...may };
  }

  async setSelf(
    userId: string,
    { session, muted, deafened, watching }: VoiceSelfBody,
  ): Promise<void> {
    await this.on();
    const channelId = await this.edit(userId, (seat) =>
      seat.session === session
        ? { ...seat, muted, deafened, watching: watching ?? seat.watching }
        : seat,
    );
    if (channelId) await this.publish([channelId]);
  }

  async leave(userId: string, session: string): Promise<void> {
    await this.on();
    const entry = await this.seats.get(userId);
    if (entry?.seat.session === session) await this.evict(entry, null);
  }

  /**
   * Mutes someone, turns their video off or moves them to another channel; needs `moderate_voice`
   * and a higher rank.
   */
  async moderate(
    actor: Actor,
    channelId: string,
    userId: string,
    body: ModerateVoiceBody,
  ): Promise<void> {
    const { media, settings } = await this.on();
    const { guildId, entry } = await this.target(actor, channelId, userId);
    if (body.channelId !== undefined && body.channelId !== channelId) {
      const to = body.channelId;
      if ((await this.perms.guildOf(to)) !== guildId) {
        throw new AppError(400, 'invalid_request', 'That channel is not on this server');
      }
      await this.perms.require(actor, guildId, 'moderate_voice', to);
      if (!(await this.rights(userId, to, settings))) {
        throw new AppError(403, 'missing_permission', 'They cannot join that channel');
      }
      const { seats } = await this.seats.read();
      if (seats.filter(({ seat }) => seat.channelId === to).length >= settings.maxPerChannel) {
        throw new AppError(409, 'voice_channel_full', 'That voice channel is full');
      }
      await this.events.toUser(userId, {
        type: 'voice.move',
        session: entry.seat.session,
        channelId: to,
      });
      const move = setTimeout(() => {
        this.moves.delete(move);
        void this.finishMove(entry).catch((err: unknown) =>
          this.log.warn({ err }, 'could not finish moving someone'),
        );
      }, MOVE_GRACE_MS);
      move.unref();
      this.moves.add(move);
    }
    if (body.stopVideo) {
      // Told first, so their app stops the capture and says why instead of seeing it fail.
      await this.events.toUser(userId, {
        type: 'voice.video_stopped',
        session: entry.seat.session,
      });
      // Taking the right away cuts the pictures off; the comparison then gives it back.
      const { canSpeak } = entry.seat;
      await media.setRights(channelId, userId, { canSpeak, canCamera: false, canScreen: false });
      await this.reconcile();
    }
    if (body.muted !== undefined) {
      await this.db
        .updateTable('guild_members')
        .set({ voice_muted: body.muted })
        .where('guild_id', '=', guildId)
        .where('user_id', '=', userId)
        .execute();
      await this.reconcile();
    }
  }

  async disconnect(actor: Actor, channelId: string, userId: string): Promise<void> {
    await this.on();
    const { entry } = await this.target(actor, channelId, userId);
    await this.evict(entry, 'removed');
  }

  async admin(): Promise<VoiceAdminInfo> {
    const settings = await loadVoiceSettings(this.db);
    if (!this.media) return { installed: false, reachable: false, connected: 0, settings };
    const reachable = await this.media.rooms().then(
      () => true,
      () => false,
    );
    const { seats } = await this.seats.read();
    return { installed: true, reachable, connected: seats.filter(isIn).length, settings };
  }

  /** What was switched off has ended before this returns, if the media server answers. */
  async configure(actor: Actor, patch: UpdateVoiceSettingsBody): Promise<VoiceAdminInfo> {
    if (!this.media) {
      throw new AppError(404, 'voice_off', 'Voice is not installed on this server');
    }
    const settings = await saveVoiceSettings(this.db, actor.id, patch);
    const people = await this.db
      .selectFrom('users')
      .select('id')
      .where('kind', '=', 'human')
      .execute();
    await Promise.all(
      people.map(({ id }) =>
        this.events.toUser(id, {
          type: 'voice.status',
          ...statusOf(settings),
        }),
      ),
    );
    await this.reconcile();
    return this.admin();
  }

  async webhook(body: string, authorization: string | undefined): Promise<void> {
    if (!this.media) throw new AppError(404, 'voice_off', 'Voice is not installed on this server');
    try {
      await this.media.verifyWebhook(body, authorization);
    } catch {
      throw new AppError(401, 'invalid_signature', 'The signature does not match');
    }
    // What happened does not matter: the comparison below sees the result of every event so far.
    this.nudge();
  }

  /** Roles, membership or a channel changed somewhere; only matters while someone is in a call. */
  accessChanged(): void {
    if (!this.media) return;
    this.seats.anyone().then(
      (anyone) => {
        if (anyone) this.nudge();
      },
      () => undefined,
    );
  }

  /** Runs `reconcile` without waiting for it. */
  nudge(): void {
    void this.reconcile();
  }

  /** Never throws. A call while one is running makes it run once more and waits for that. */
  reconcile(): Promise<void> {
    const { media } = this;
    if (!media) return Promise.resolve();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        try {
          await this.compare(media);
          await this.redis.del(FAILURES);
        } catch (err) {
          this.log.warn({ err }, 'could not compare calls with the media server');
        }
      } while (this.again);
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async sweep(): Promise<void> {
    try {
      const won = await this.redis.set(
        SWEEP_LOCK,
        '1',
        'PX',
        Math.ceil(this.options.sweepMs * 0.8),
        'NX',
      );
      if (won !== 'OK') return;
      // A media server that stays away has dropped its calls; do not show people who are gone.
      await this.redis.multi().incr(FAILURES).expire(FAILURES, 3600).exec();
      await this.reconcile();
      if (Number((await this.redis.get(FAILURES)) ?? 0) < 2) return;
      const { seats } = await this.seats.read();
      await this.drop(seats);
    } catch (err) {
      this.log.warn({ err }, 'voice sweep failed');
    }
  }

  private async compare(media: VoiceMedia): Promise<void> {
    // Seats first: one that changes after this fails its `swap` and is looked at again next time.
    const { seats } = await this.seats.read();
    const settings = await loadVoiceSettings(this.db);
    if (!settings.enabled) {
      for (const channelId of await media.rooms()) await media.closeRoom(channelId);
      for (const entry of seats) await this.tell(entry, 'voice_off');
      await this.drop(seats);
      return;
    }

    const people = new Map<string, MediaParticipant[]>();
    for (const channelId of await media.rooms()) {
      for (const person of await media.participants(channelId)) {
        people.set(person.userId, [...(people.get(person.userId) ?? []), person]);
      }
    }

    const changed = new Set<string>();
    const update = async (userId: string, from: SeatEntry | null, to: Seat | null) => {
      if (!(await this.seats.swap(userId, from?.raw ?? null, to))) return;
      if (from && isIn(from)) changed.add(from.seat.channelId);
      if (to && to.pendingUntil === null) changed.add(to.channelId);
    };

    for (const entry of seats) {
      const { userId, seat } = entry;
      const here = (people.get(userId) ?? []).find((p) => p.channelId === seat.channelId);
      const rights = await this.rights(userId, seat.channelId, settings);
      if (!rights) {
        await this.evict(entry, await this.lostAccess(seat.channelId));
        continue;
      }
      const connected = here?.active === true && here.session === seat.session;
      if (!connected && (seat.pendingUntil === null ? !here : seat.pendingUntil < Date.now())) {
        await update(userId, entry, null);
        continue;
      }
      if (here && !sameRights(here, rights)) {
        await media.setRights(seat.channelId, userId, rights);
      }
      await update(userId, entry, {
        ...seat,
        ...seen(here, rights),
        pendingUntil: connected ? null : seat.pendingUntil,
      });
    }

    const seated = new Map(seats.map((entry) => [entry.userId, entry.seat]));
    for (const [userId, connections] of people) {
      for (const person of connections) {
        const seat = seated.get(userId);
        if (seat?.channelId === person.channelId) continue;
        // Connected without a seat: Redis was restarted, or an old pass was used again.
        const rights = seat ? null : await this.rights(userId, person.channelId, settings);
        if (!rights) {
          await media.remove(person.channelId, userId);
        } else if (person.active) {
          if (!sameRights(person, rights)) {
            await media.setRights(person.channelId, userId, rights);
          }
          await update(userId, null, {
            channelId: person.channelId,
            session: person.session,
            pendingUntil: null,
            muted: false,
            deafened: false,
            ...seen(person, rights),
            watching: [],
            joinedAt: new Date().toISOString(),
          });
        }
      }
    }
    await this.publish([...changed]);
  }

  /** What someone may do in a voice channel right now; null when they may not be in it. */
  private async rights(
    userId: string,
    channelId: string,
    settings: VoiceSettings,
  ): Promise<Rights | null> {
    const row = await this.db
      .selectFrom('channels as c')
      .innerJoin('channel_members as cm', 'cm.channel_id', 'c.id')
      .innerJoin('users as u', 'u.id', 'cm.user_id')
      .leftJoin('guild_members as gm', (join) =>
        join.onRef('gm.guild_id', '=', 'c.guild_id').onRef('gm.user_id', '=', 'u.id'),
      )
      .select(['c.guild_id', 'u.login', 'u.is_admin', 'gm.voice_muted'])
      .where('c.id', '=', channelId)
      .where('c.kind', '=', 'voice')
      .where('c.archived_at', 'is', null)
      .where('u.id', '=', userId)
      .where('u.kind', '=', 'human')
      .executeTakeFirst();
    if (!row?.guild_id) return null;
    const { allowedLogins } = this.options;
    if (allowedLogins.length > 0 && !allowedLogins.includes(row.login)) return null;
    const subject = { id: userId, isAdmin: row.is_admin };
    const may = (key: string) => this.perms.has(subject, row.guild_id ?? '', key, channelId);
    if (!(await may('view_channel')) || !(await may('connect_voice'))) return null;
    const mutedByModerator = row.voice_muted ?? false;
    const speaks = await may('speak_voice');
    // Where someone may only listen they are not seen either.
    const shows = speaks && (await may('share_video'));
    return {
      mutedByModerator,
      canSpeak: speaks && !mutedByModerator,
      canCamera: shows && settings.camera,
      canScreen: shows && settings.screen,
    };
  }

  private async lostAccess(channelId: string): Promise<VoiceEndReason> {
    const open = await this.db
      .selectFrom('channels')
      .select('id')
      .where('id', '=', channelId)
      .where('archived_at', 'is', null)
      .executeTakeFirst();
    return open ? 'no_access' : 'channel_closed';
  }

  /** The person a moderator wants to act on, after checking that they may. */
  private async target(actor: Actor, channelId: string, userId: string) {
    const guildId = await this.perms.guildOf(channelId);
    if (!guildId) throw new AppError(404, 'channel_not_found', 'Channel not found');
    await this.perms.require(actor, guildId, 'moderate_voice', channelId);
    const access = await this.perms.requireAccess(guildId);
    if (userId !== actor.id && !canModerate(rankOf(access, actor), memberRank(access, userId))) {
      throw new AppError(403, 'role_hierarchy', 'That member ranks at or above you');
    }
    const entry = await this.seats.get(userId);
    if (entry?.seat.channelId !== channelId) {
      throw new AppError(404, 'not_in_voice', 'They are not in this voice channel');
    }
    return { guildId, entry };
  }

  private async finishMove(before: SeatEntry): Promise<void> {
    const now = await this.seats.get(before.userId);
    if (now?.seat.channelId === before.seat.channelId && now.seat.session === before.seat.session) {
      await this.evict(now, 'removed');
    }
  }

  /** Cuts the connection first, so a comparison running meanwhile cannot put the seat back. */
  private async evict(entry: SeatEntry, reason: VoiceEndReason | null): Promise<void> {
    // Told before the connection drops: the app can then say why instead of reconnecting.
    if (reason) await this.tell(entry, reason);
    try {
      await this.media?.remove(entry.seat.channelId, entry.userId);
    } catch (err) {
      this.log.warn({ err }, 'could not remove someone from a call');
    }
    await this.edit(entry.userId, (seat) =>
      seat.session === entry.seat.session && seat.channelId === entry.seat.channelId ? null : seat,
    );
    await this.publish([entry.seat.channelId]);
  }

  private async drop(entries: readonly SeatEntry[]): Promise<void> {
    for (const entry of entries) await this.seats.swap(entry.userId, entry.raw, null);
    await this.publish(entries.map((entry) => entry.seat.channelId));
  }

  /** Changes a seat, retrying when another instance was faster. Returns the channel if it changed. */
  private async edit(userId: string, change: (seat: Seat) => Seat | null): Promise<string | null> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const entry = await this.seats.get(userId);
      if (!entry) return null;
      const next = change(entry.seat);
      if (next === entry.seat) return null;
      if (next && JSON.stringify(next) === entry.raw) return null;
      if (await this.seats.swap(userId, entry.raw, next)) return entry.seat.channelId;
    }
    return null;
  }

  private tell(entry: SeatEntry, reason: VoiceEndReason): Promise<unknown> {
    const { channelId, session } = entry.seat;
    return this.events.toUser(entry.userId, { type: 'voice.ended', channelId, session, reason });
  }

  /** Reads the seats afresh, so whichever instance publishes last publishes the latest state. */
  private async publish(channelIds: readonly string[]): Promise<void> {
    const ids = [...new Set(channelIds)];
    if (ids.length === 0) return;
    const { rev, seats } = await this.seats.read();
    const rooms = new Map(roomsOf(seats, rev).map((room) => [room.channelId, room]));
    await Promise.all(
      ids.map((channelId) =>
        this.events.toChannel(channelId, {
          type: 'voice.members',
          ...(rooms.get(channelId) ?? { channelId, rev, members: [] }),
        }),
      ),
    );
  }
}

/** What the media server reports about someone, minus what was just taken away from them. */
const seen = (here: MediaParticipant | undefined, rights: Rights) => ({
  canSpeak: rights.canSpeak,
  mutedByModerator: rights.mutedByModerator,
  camera: rights.canCamera && (here?.camera ?? false),
  screen: rights.canScreen && (here?.screen ?? false),
});

const statusOf = (settings: VoiceSettings | null): VoiceStatus => ({
  enabled: settings?.enabled ?? false,
  maxPerChannel: settings?.maxPerChannel ?? 0,
  camera: settings?.camera ?? false,
  screen: settings?.screen ?? false,
  maxQuality: settings?.maxQuality ?? '720',
});

const isIn = (entry: SeatEntry): boolean => entry.seat.pendingUntil === null;

/** Channels with people whose audio is connected, longest there first. */
export function roomsOf(seats: readonly SeatEntry[], rev: number): VoiceRoom[] {
  const inside = seats.filter(isIn);
  const sharing = new Set(
    inside
      .filter(({ seat }) => seat.screen)
      .map(({ userId, seat }) => `${seat.channelId} ${userId}`),
  );
  const rooms = new Map<string, VoiceMember[]>();
  for (const { userId, seat } of inside) {
    const { channelId } = seat;
    const members = rooms.get(channelId) ?? [];
    members.push({
      userId,
      muted: seat.muted,
      deafened: seat.deafened,
      canSpeak: seat.canSpeak,
      mutedByModerator: seat.mutedByModerator,
      camera: seat.camera,
      screen: seat.screen,
      joinedAt: seat.joinedAt,
      watching: seat.watching.filter((id) => id !== userId && sharing.has(`${channelId} ${id}`)),
    });
    rooms.set(channelId, members);
  }
  return [...rooms].map(([channelId, members]) => ({
    channelId,
    rev,
    members: members.sort((a, b) => a.joinedAt.localeCompare(b.joinedAt)),
  }));
}
