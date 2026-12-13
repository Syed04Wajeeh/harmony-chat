import { useRef, type ReactNode } from 'react';
import type { Profile, ProfileLook, User } from '@harmony/shared';
import { bannerStyle, profileStyle } from '../lib/profileColor.js';
import { CardBorder } from '../looks/CardBorder.js';
import { CardEffect } from '../looks/CardEffect.js';
import { useInView } from '../looks/useLook.js';
import { Avatar, type DotStatus } from './Avatar.js';

/** The banner, picture and frame of a profile card; the page and the popover fill in the body. */
export function ProfileFace({
  user,
  profile,
  look,
  status,
  effectRun = 0,
  children,
}: {
  user: User;
  /** Absent while the card is still loading. */
  profile: Profile | undefined;
  look: ProfileLook | null;
  status: DotStatus;
  /** Change it to play the effect again. */
  effectRun?: number;
  children: ReactNode;
}) {
  const card = useRef<HTMLDivElement>(null);
  const inView = useInView(card);
  return (
    <div
      ref={card}
      className="profile-card"
      data-harmony="profile-card"
      data-look-live={inView || undefined}
      style={profileStyle(profile)}
    >
      {look?.effect && <CardEffect key={`${look.effect}-${String(effectRun)}`} id={look.effect} />}
      <div className="profile-banner" style={bannerStyle(profile)} />
      <div className="profile-head">
        <Avatar
          user={profile ? { ...user, avatarUrl: profile.avatarUrl } : user}
          size={80}
          status={status}
          look={look}
        />
      </div>
      <div className="profile-body">{children}</div>
      {look?.border && <CardBorder id={look.border} />}
    </div>
  );
}
