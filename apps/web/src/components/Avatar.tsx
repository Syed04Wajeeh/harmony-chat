import type { PresenceStatus, ProfileLook, User } from '@harmony/shared';
import { Decoration } from '../looks/Decoration.js';
import { useLook } from '../looks/useLook.js';

const TONES = 7;

function toneFor(seed: string): number {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % TONES;
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => [...part][0] ?? '')
    .join('')
    .toUpperCase() || '?';

export type DotStatus = PresenceStatus | 'invisible';

export function StatusDot({ status, className = '' }: { status: DotStatus; className?: string }) {
  const shown = status === 'invisible' ? 'offline' : status;
  return <span className={`status-dot status-${shown} ${className}`} aria-hidden="true" />;
}

interface AvatarProps {
  user: Pick<User, 'id' | 'displayName' | 'avatarUrl'>;
  /** Pixels, or the size the density setting gives avatars beside messages. */
  size?: number | 'message';
  status?: DotStatus;
  /** What to wear instead of the person's own look; null for nothing. */
  look?: ProfileLook | null;
}

const MESSAGE_SIZE = 'var(--message-avatar)';
/** Below this many pixels a decoration is only clutter. */
const DECORATED_FROM = 28;

export function Avatar({ user, size = 40, status, look }: AvatarProps) {
  const worn = useLook(user.id);
  const decoration = (look === undefined ? worn : look)?.decoration;
  const box =
    size === 'message'
      ? { width: MESSAGE_SIZE, height: MESSAGE_SIZE, fontSize: `calc(${MESSAGE_SIZE} * 0.4)` }
      : { width: size, height: size, fontSize: size * 0.4 };
  return (
    <span className="avatar" aria-hidden="true" data-harmony="avatar" style={box}>
      {user.avatarUrl ? (
        <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" />
      ) : (
        <span
          className={`avatar-fallback tone-${String(toneFor(user.id))}`}
          data-initials={initialsOf(user.displayName)}
        />
      )}
      {decoration && (size === 'message' || size >= DECORATED_FROM) && (
        <Decoration id={decoration} />
      )}
      {status && <StatusDot status={status} className="avatar-status" />}
    </span>
  );
}

interface GuildIconProps {
  guild: { id: string; name: string; iconUrl: string | null };
  size?: number;
}

export function GuildIcon({ guild, size = 44 }: GuildIconProps) {
  return (
    <span className="guild-icon" style={{ width: size, height: size, fontSize: size * 0.34 }}>
      {guild.iconUrl ? (
        <img src={guild.iconUrl} alt="" width={size} height={size} />
      ) : (
        <span
          className={`avatar-fallback tone-${String(toneFor(guild.id))}`}
          data-initials={initialsOf(guild.name)}
        />
      )}
    </span>
  );
}
