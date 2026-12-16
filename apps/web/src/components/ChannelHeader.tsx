import type { ChannelSummary } from '@harmony/shared';
import { useChannelPeople } from '../hooks/useChannelPeople.js';
import { useLinger } from '../hooks/useLinger.js';
import { useEffect, useState } from 'react';
import { useIsDesktop, useMediaQuery } from '../hooks/useMediaQuery.js';
import { loadGuildMembers } from '../store/actions.js';
import { useApp } from '../store/store.js';
import { useUi } from '../store/ui.js';
import { Avatar } from './Avatar.js';
import { AddMembersDialog } from './dialogs/AddMembersDialog.js';
import { Menu, MenuContent, MenuItem, MenuTrigger } from './Menu.js';
import {
  ChevronDownIcon,
  DashboardIcon,
  FeedIcon,
  HashIcon,
  LockIcon,
  MenuIcon,
  SettingsIcon,
  SpeakerIcon,
  UsersIcon,
} from './Icons.js';
import { ChannelSettingsDialog } from './dialogs/ChannelSettingsDialog.js';
import { useGuildAccess } from '../hooks/usePermission.js';
import { ChannelHeaderSlots } from '../modules/slots.js';
import { usePresenceOf } from './ProfilePopover.js';

interface Props {
  channel: ChannelSummary;
}

/** The bots a manager assigned to the channel, and a mark when only bots may post. */
function ChannelBots({ channel }: { channel: ChannelSummary }) {
  const users = useApp((state) => state.users);
  const guildId = channel.guildId ?? '';
  const known = channel.botIds.every((id) => users[id]);
  useEffect(() => {
    if (!known && guildId) void loadGuildMembers(guildId);
  }, [known, guildId]);
  const bots = channel.botIds.flatMap((id) => (users[id] ? [users[id]] : []));
  // On a phone the channel name keeps priority: an icon-only feed badge and one bot avatar.
  const narrow = useMediaQuery('(max-width: 599px)');
  if (bots.length === 0 && !channel.botFeed) return null;
  const shown = narrow ? bots.slice(0, 1) : bots;
  const hidden = bots.length - shown.length;
  return (
    <ul className="channel-bots" aria-label="Bots in this channel">
      {channel.botFeed && (
        <li
          className="channel-bots-feed"
          title="Bot feed: only bots and moderators can post here"
          aria-label={narrow ? 'Bot feed: only bots and moderators can post here' : undefined}
        >
          {narrow ? <FeedIcon width={16} height={16} aria-hidden="true" /> : 'Bot feed'}
        </li>
      )}
      {shown.map((bot) => (
        <li key={bot.id} className="channel-bot" title={bot.displayName}>
          <Avatar user={bot} size={20} />
          <span>{bot.displayName}</span>
        </li>
      ))}
      {hidden > 0 && (
        <li className="channel-bot channel-bots-more" title={`${hidden} more bots`}>
          +{hidden}
        </li>
      )}
    </ul>
  );
}

const FACES = 3;

/** Opens and closes the member list. While it is closed, shows who is around. */
function MembersButton({ channel, desktop }: { channel: ChannelSummary; desktop: boolean }) {
  const users = useApp((state) => state.users);
  const drawer = useUi((state) => state.drawer);
  const setDrawer = useUi((state) => state.setDrawer);
  const membersOpen = useUi((state) => state.membersOpen);
  const setMembersOpen = useUi((state) => state.setMembersOpen);
  const { ids, statusOf } = useChannelPeople(channel.guildId ?? '', channel.id);
  const wide = useMediaQuery('(min-width: 1100px)');
  const shown = desktop ? membersOpen : drawer === 'right';
  const online = wide && !shown ? ids.filter((id) => statusOf(id) !== 'offline') : [];
  return (
    <button
      className="icon-button members-button"
      aria-label={
        online.length > 0 ? `Member list, ${String(online.length)} online` : 'Member list'
      }
      aria-pressed={shown}
      title={shown ? 'Hide members' : 'Show members'}
      onClick={() =>
        desktop ? setMembersOpen(!membersOpen) : setDrawer(drawer === 'right' ? null : 'right')
      }
    >
      {online.length > 0 && (
        <span className="members-faces" aria-hidden="true">
          {online.slice(0, FACES).flatMap((id) => {
            const user = users[id];
            return user ? [<Avatar key={id} user={user} size={28} />] : [];
          })}
          <span className="members-count">{online.length} online</span>
        </span>
      )}
      <UsersIcon />
    </button>
  );
}

export function ChannelHeader({ channel }: Props) {
  const desktop = useIsDesktop();
  const setDrawer = useUi((state) => state.setDrawer);
  const channels = useApp((state) => state.channels);
  const [adding, setAdding] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsDialog = useLinger(settingsOpen);
  const guildId = channel.guildId ?? '';
  const access = useGuildAccess(guildId, channel.guildId ? channel.id : undefined);
  const me = useApp((state) => state.me?.id);
  const canEdit = access.has('manage_channels') || channel.createdBy === me;
  const canPermissions = access.has('manage_roles');
  const dmStatus = usePresenceOf(channel.dmUser?.id ?? '');

  const isDm = channel.kind === 'dm';
  // Without messages there is nothing to search or pin, and no member list either.
  const hasMessages = channel.kind !== 'dashboard' && channel.kind !== 'voice';
  const navBadge = Object.values(channels).reduce(
    (sum, c) =>
      sum + (c.id !== channel.id ? (c.kind === 'dm' ? c.unreadCount : c.mentionCount) : 0),
    0,
  );
  const hasSettings = !isDm && (canEdit || canPermissions);
  const canAdd = channel.isPrivate && channel.guildId !== null;
  // A phone has no room for these buttons beside the name, so the name opens them.
  const titleOpens = desktop ? null : canAdd ? 'menu' : hasSettings ? 'settings' : null;

  return (
    <header className="channel-header" data-harmony="channel-header">
      {!desktop && (
        <button
          className="icon-button nav-button"
          aria-label="Open navigation"
          onClick={() => setDrawer('left')}
        >
          <MenuIcon />
          {navBadge > 0 && <span className="nav-dot" aria-hidden="true" />}
        </button>
      )}
      <div className="channel-title">
        {isDm && channel.dmUser ? (
          <>
            <Avatar user={channel.dmUser} size={28} status={dmStatus} />
            <h1>{channel.dmUser.displayName}</h1>
          </>
        ) : (
          <>
            {channel.kind === 'dashboard' ? (
              <DashboardIcon width={20} height={20} />
            ) : channel.kind === 'voice' ? (
              <SpeakerIcon width={20} height={20} />
            ) : channel.isPrivate ? (
              <LockIcon width={20} height={20} />
            ) : (
              <HashIcon width={20} height={20} />
            )}
            <h1>{channel.name}</h1>
          </>
        )}
        {titleOpens && <ChevronDownIcon width={16} height={16} />}
        {titleOpens === 'settings' && (
          <button
            className="channel-title-button"
            aria-label="Channel settings"
            onClick={() => setSettingsOpen(true)}
          />
        )}
        {titleOpens === 'menu' && (
          <Menu>
            <MenuTrigger className="channel-title-button" aria-label="Channel menu" />
            <MenuContent align="start">
              <MenuItem icon={<UsersIcon />} onSelect={() => setAdding(true)}>
                Add people
              </MenuItem>
              {hasSettings && (
                <MenuItem icon={<SettingsIcon />} onSelect={() => setSettingsOpen(true)}>
                  Channel settings
                </MenuItem>
              )}
            </MenuContent>
          </Menu>
        )}
        {channel.topic && desktop && (
          <>
            <span className="channel-topic-divider" aria-hidden="true" />
            <p className="channel-topic" title={channel.topic}>
              {channel.topic}
            </p>
          </>
        )}
      </div>
      <ChannelBots channel={channel} />
      <div className="channel-actions">
        {channel.isPrivate && channel.guildId && (
          <>
            {desktop && (
              <button
                className="icon-button"
                aria-label="Add people to channel"
                onClick={() => setAdding(true)}
              >
                <span aria-hidden="true" className="icon-plus-user">
                  <UsersIcon />
                  <i>+</i>
                </span>
              </button>
            )}
            <AddMembersDialog
              channelId={channel.id}
              guildId={channel.guildId}
              open={adding}
              onOpenChange={setAdding}
            />
          </>
        )}
        {hasSettings && (
          <>
            {desktop && (
              <button
                className="icon-button"
                aria-label="Channel settings"
                onClick={() => setSettingsOpen(true)}
              >
                <SettingsIcon />
              </button>
            )}
            {settingsDialog && (
              <ChannelSettingsDialog
                channel={channel}
                open={settingsOpen}
                onOpenChange={setSettingsOpen}
                canEdit={canEdit}
                canPermissions={canPermissions}
              />
            )}
          </>
        )}
        {hasMessages && <ChannelHeaderSlots channelId={channel.id} />}
        {!isDm && hasMessages && <MembersButton channel={channel} desktop={desktop} />}
      </div>
    </header>
  );
}
