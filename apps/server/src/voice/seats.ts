import type { Redis } from 'ioredis';
import { z } from 'zod';

const SEATS = 'harmony:voice:seats';
const REV = 'harmony:voice:rev';

/** A seat someone was promised but has not reached yet counts against the limits this long. */
export const PENDING_SEAT_MS = 30_000;

/** Where one user is, or is about to be. A user has at most one seat, whatever device they use. */
export const Seat = z.object({
  channelId: z.string(),
  session: z.string(),
  /** Set until the media server reports their audio path is up. */
  pendingUntil: z.number().nullable(),
  muted: z.boolean(),
  deafened: z.boolean(),
  canSpeak: z.boolean(),
  mutedByModerator: z.boolean(),
  // Defaults, because seats from before an update are still there after it.
  camera: z.boolean().default(false),
  screen: z.boolean().default(false),
  watching: z.array(z.string()).default([]),
  joinedAt: z.string(),
});
export type Seat = z.infer<typeof Seat>;

export interface SeatEntry {
  userId: string;
  seat: Seat;
  /** The stored string, for `swap`. */
  raw: string;
}

export type ClaimResult = 'ok' | 'channel_full' | 'voice_full';

const CLAIM = `
local now = tonumber(ARGV[4])
local inChannel, total = 0, 0
local all = redis.call('HGETALL', KEYS[1])
for i = 1, #all, 2 do
  if all[i] ~= ARGV[1] then
    local seat = cjson.decode(all[i + 1])
    if seat.pendingUntil == cjson.null or seat.pendingUntil > now then
      total = total + 1
      if seat.channelId == ARGV[2] then inChannel = inChannel + 1 end
    end
  end
end
if inChannel >= tonumber(ARGV[5]) then return 'channel_full' end
if total >= tonumber(ARGV[6]) then return 'voice_full' end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[3])
return 'ok'
`;

/** Writes (or deletes, for '') a seat only if it is still what the caller read ('' for none). */
const SWAP = `
local current = redis.call('HGET', KEYS[1], ARGV[1]) or ''
if current ~= ARGV[2] then return 0 end
if ARGV[3] == '' then redis.call('HDEL', KEYS[1], ARGV[1])
else redis.call('HSET', KEYS[1], ARGV[1], ARGV[3]) end
return 1
`;

/**
 * The seats and a revision for them, read together. The revision follows the clock, so it keeps
 * growing even when Redis restarts empty.
 */
const READ = `
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
local rev = math.max(now, tonumber(redis.call('GET', KEYS[2]) or '0') + 1)
redis.call('SET', KEYS[2], string.format('%.0f', rev))
return {string.format('%.0f', rev), redis.call('HGETALL', KEYS[1])}
`;

/** Who is in which voice channel, shared by every app instance. */
export class VoiceSeats {
  constructor(private readonly redis: Redis) {}

  async claim(
    userId: string,
    seat: Seat,
    limits: { maxPerChannel: number; maxTotal: number },
  ): Promise<ClaimResult> {
    return (await this.redis.eval(
      CLAIM,
      1,
      SEATS,
      userId,
      seat.channelId,
      JSON.stringify(seat),
      Date.now(),
      limits.maxPerChannel,
      limits.maxTotal,
    )) as ClaimResult;
  }

  async anyone(): Promise<boolean> {
    return (await this.redis.exists(SEATS)) === 1;
  }

  async get(userId: string): Promise<SeatEntry | null> {
    const raw = await this.redis.hget(SEATS, userId);
    return raw === null ? null : parse(userId, raw);
  }

  /** `seat` null removes it. False when someone changed it first; the caller re-reads. */
  async swap(userId: string, expected: string | null, seat: Seat | null): Promise<boolean> {
    const next = seat ? JSON.stringify(seat) : '';
    if (next === (expected ?? '')) return false;
    return (await this.redis.eval(SWAP, 1, SEATS, userId, expected ?? '', next)) === 1;
  }

  async read(): Promise<{ rev: number; seats: SeatEntry[] }> {
    const [rev, flat] = (await this.redis.eval(READ, 2, SEATS, REV)) as [string, string[]];
    const seats: SeatEntry[] = [];
    for (let i = 0; i + 1 < flat.length; i += 2) {
      const entry = parse(flat[i] ?? '', flat[i + 1] ?? '');
      if (entry) seats.push(entry);
    }
    return { rev: Number(rev), seats };
  }
}

function parse(userId: string, raw: string): SeatEntry | null {
  const seat = Seat.safeParse(JSON.parse(raw));
  return seat.success ? { userId, seat: seat.data, raw } : null;
}
