import { useEffect } from 'react';
import type { Role } from '@harmony/shared';
import { useChannelPeople } from '../hooks/useChannelPeople.js';
import { memberColor } from '../hooks/usePermission.js';
import { roleColorStyle } from '../lib/roleColor.js';
import { nameProps } from '../looks/names.js';
import { Nameplate } from '../looks/Nameplate.js';
import { useLook } from '../looks/useLook.js';
import { loadRoles } from '../store/actions.js';
import { useProfiles } from '../store/profiles.js';
import { useApp } from '../store/store.js';
import { Avatar } from './Avatar.js';
import { AuthorBadge } from './AuthorBadge.js';
import { EmojiValue } from './Emoji.js';
import { ProfilePopover, usePresenceOf } from './ProfilePopover.js';

function MemberRow({ userId, guildId }: { userId: string; guildId: string }) {
  const user = useApp((state) => state.users[userId]);
  const nickname = useApp((state) => state.memberInfo[guildId]?.[userId]?.nickname);
  const color = useApp((state) => memberColor(state, guildId, userId));
  const status = usePresenceOf(userId);
  const custom = useProfiles((state) => state.summaries[userId]);
  const look = useLook(userId);
  if (!user) return null;
  const said = status !== 'offline' && (custom?.statusEmoji || custom?.statusText);
  return (
    <li>
      <ProfilePopover userId={userId}>
        <button className="member-row" data-offline={status === 'offline' ? '' : undefined}>
          {look?.nameplate && <Nameplate id={look.nameplate} />}
          <Avatar user={user} size={36} status={status} />
          <span className="member-text">
            <span className="member-name" {...nameProps(look, color)}>
              {nickname || user.displayName}
            </span>
            {said ? (
              <span className="member-status">
                {custom?.statusEmoji && <EmojiValue value={custom.statusEmoji} />}{' '}
                {custom?.statusText}
              </span>
            ) : (
              status === 'dnd' && <span className="member-status">Do not disturb</span>
            )}
          </span>
          {user.isBot && <AuthorBadge kind="bot" />}
        </button>
      </ProfilePopover>
    </li>
  );
}

interface Section {
  key: string;
  title: string;
  ids: string[];
}

export function MemberList({ guildId, channelId }: { guildId: string; channelId: string }) {
  const { ids, info, statusOf } = useChannelPeople(guildId, channelId);
  const roles = useApp((state) => state.roles[guildId]);

  useEffect(() => {
    if (!roles) void loadRoles(guildId);
  }, [roles, guildId]);

  // Online members sit under their highest hoisted role; the rest under plain Online.
  const hoisted = (roles ?? []).filter((role: Role) => role.hoist);
  const sections: Section[] = hoisted.map((role) => ({ key: role.id, title: role.name, ids: [] }));
  const plainOnline: string[] = [];
  const offline: string[] = [];
  for (const id of ids) {
    if (statusOf(id) === 'offline') {
      offline.push(id);
      continue;
    }
    const held = info?.[id]?.roleIds ?? [];
    const home = hoisted.find((role) => held.includes(role.id));
    const target = sections.find((section) => section.key === home?.id);
    (target?.ids ?? plainOnline).push(id);
  }
  sections.push({ key: 'online', title: 'Online', ids: plainOnline });
  sections.push({ key: 'offline', title: 'Offline', ids: offline });

  return (
    <aside className="member-list" data-harmony="member-list" aria-label="Members">
      <div className="member-scroll">
        {sections
          .filter((section) => section.ids.length > 0)
          .map((section) => {
            const role = hoisted.find((candidate) => candidate.id === section.key);
            return (
              <section key={section.key}>
                <h3
                  className="member-heading"
                  data-role={role?.color != null || undefined}
                  style={roleColorStyle(role?.color)}
                >
                  {section.title} <span>{section.ids.length}</span>
                </h3>
                <ul>
                  {section.ids.map((id) => (
                    <MemberRow key={id} userId={id} guildId={guildId} />
                  ))}
                </ul>
              </section>
            );
          })}
      </div>
    </aside>
  );
}
