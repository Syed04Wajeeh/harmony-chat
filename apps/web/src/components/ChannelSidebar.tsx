import { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router';
import { api } from '../api/client.js';
import { waitingCount } from '../lib/agents.js';
import { channelPath, HOME } from '../lib/paths.js';
import { attempt } from '../store/actions.js';
import { loadPanels, panelsOf, usePanels } from '../store/panels.js';
import { guildChannels, sortDms } from '../store/selectors.js';
import { appStore, useApp } from '../store/store.js';
import { useGlide } from '../hooks/useGlide.js';
import { useNow } from '../hooks/useNow.js';
import { useLinger } from '../hooks/useLinger.js';
import { useIsDesktop } from '../hooks/useMediaQuery.js';
import { useGuildAccess } from '../hooks/usePermission.js';
import { VoiceBar, VoiceChannels } from '../voice/index.js';
import { useCanManage } from './settings/ServerSettings.js';
import { Avatar } from './Avatar.js';
import { CreateChannelDialog } from './dialogs/CreateChannelDialog.js';
import { InviteDialog } from './dialogs/InviteDialog.js';
import {
  ChevronDownIcon,
  DashboardIcon,
  HashIcon,
  LinkIcon,
  LockIcon,
  LogOutIcon,
  PlusIcon,
  SettingsIcon,
} from './Icons.js';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from './Menu.js';
import { ConfirmDialog } from './Overlay.js';
import { UserPanel } from './UserPanel.js';

const SELECTED = '.channel-link[aria-current="page"]';

interface Props {
  guildId: string | null;
  activeChannelId: string | null;
}

export function ChannelSidebar({ guildId, activeChannelId }: Props) {
  const desktop = useIsDesktop();
  return (
    <aside
      className="channel-sidebar"
      data-harmony="sidebar"
      aria-label={guildId === HOME ? 'Direct messages' : 'Channels'}
    >
      {guildId === HOME || guildId === null ? (
        <DmList activeChannelId={activeChannelId} />
      ) : (
        <GuildChannels key={guildId} guildId={guildId} activeChannelId={activeChannelId} />
      )}
      {desktop && <VoiceBar variant="card" channelOnScreen={activeChannelId} />}
      <UserPanel />
    </aside>
  );
}

/** How many agents on a dashboard wait for someone. */
function WaitingBadge({ channelId }: { channelId: string }) {
  const panels = usePanels(panelsOf(channelId));
  const now = useNow(30_000);
  useEffect(() => {
    if (!usePanels.getState().byChannel[channelId]) void loadPanels(channelId);
  }, [channelId]);
  const count = waitingCount(panels, now);
  return count > 0 ? (
    <span className="badge" aria-label={`${String(count)} waiting for you`}>
      {count}
    </span>
  ) : null;
}

function Badge({ count }: { count: number }) {
  return count > 0 ? (
    <span className="badge" aria-label={`${String(count)} unread`}>
      {count >= 100 ? '99+' : count}
    </span>
  ) : null;
}

export function DmItems({ activeChannelId }: { activeChannelId: string | null }) {
  const channels = useApp((state) => state.channels);
  const presence = useApp((state) => state.presence);
  const dms = sortDms(Object.values(channels));

  return (
    <>
      {dms.length === 0 && (
        <p className="sidebar-empty">
          No conversations yet. Open someone's profile from a member list to start one.
        </p>
      )}
      <ul>
        {dms.map((dm) => (
          <li key={dm.id}>
            <NavLink
              to={channelPath(dm)}
              className="channel-link dm-link"
              data-unread={dm.unreadCount > 0 ? '' : undefined}
              aria-current={dm.id === activeChannelId ? 'page' : undefined}
            >
              {dm.dmUser && (
                <Avatar user={dm.dmUser} size={32} status={presence[dm.dmUser.id] ?? 'offline'} />
              )}
              <span className="channel-name">{dm.dmUser?.displayName ?? 'Unknown'}</span>
              <Badge count={dm.unreadCount} />
            </NavLink>
          </li>
        ))}
      </ul>
    </>
  );
}

function DmList({ activeChannelId }: { activeChannelId: string | null }) {
  const list = useRef<HTMLElement>(null);
  useGlide(list, activeChannelId, SELECTED, '::after');
  return (
    <>
      <header className="sidebar-header">
        <h2>Direct messages</h2>
      </header>
      <nav ref={list} className="channel-scroll" aria-label="Direct messages">
        <DmItems activeChannelId={activeChannelId} />
      </nav>
    </>
  );
}

function GuildChannels({
  guildId,
  activeChannelId,
}: {
  guildId: string;
  activeChannelId: string | null;
}) {
  const guild = useApp((state) => state.guilds[guildId]);
  const channels = useApp((state) => state.channels);
  const meId = useApp((state) => state.me?.id);
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<'invite' | 'create' | 'leave' | null>(null);
  const inviting = useLinger(dialog === 'invite');
  const scroll = useRef<HTMLElement>(null);
  useGlide(scroll, activeChannelId, SELECTED, '::after');
  const canManage = useCanManage(guildId);
  const access = useGuildAccess(guildId);
  if (!guild) return null;
  const isOwner = guild.ownerId === meId;
  const all = guildChannels(Object.values(channels), guildId);
  const list = all.filter((channel) => channel.kind !== 'dashboard');
  const dashboards = all.filter((channel) => channel.kind === 'dashboard');

  async function leave() {
    const left = await attempt(
      api.leaveGuild(guildId).then(() => true),
      'Could not leave',
    );
    if (left) {
      appStore.getState().applyFrame({ type: 'guild.removed', guildId });
      void navigate('/');
    }
  }

  return (
    <>
      {guild.bannerUrl && (
        <div className="sidebar-banner" data-harmony="guild-banner">
          <img src={guild.bannerUrl} alt="" />
        </div>
      )}
      <Menu>
        <MenuTrigger
          className="sidebar-header sidebar-header-button"
          data-banner={guild.bannerUrl ? '' : undefined}
          aria-label={`${guild.name} menu`}
        >
          <h2>{guild.name}</h2>
          <ChevronDownIcon width={18} height={18} />
        </MenuTrigger>
        <MenuContent align="start">
          {access.has('create_invites') && (
            <MenuItem icon={<LinkIcon />} onSelect={() => setDialog('invite')}>
              Invite people
            </MenuItem>
          )}
          {access.has('create_channels') && (
            <MenuItem icon={<PlusIcon />} onSelect={() => setDialog('create')}>
              Create channel
            </MenuItem>
          )}
          {canManage && (
            <MenuItem
              icon={<SettingsIcon />}
              onSelect={() => void navigate(`/settings/server/${guildId}`)}
            >
              Server settings
            </MenuItem>
          )}
          {!isOwner && (
            <>
              <MenuSeparator />
              <MenuItem danger icon={<LogOutIcon />} onSelect={() => setDialog('leave')}>
                Leave server
              </MenuItem>
            </>
          )}
        </MenuContent>
      </Menu>

      <nav ref={scroll} className="channel-scroll" aria-label="Text channels">
        <div className="channel-group-header">
          <span>Text channels</span>
          {access.has('create_channels') && (
            <button
              className="icon-button icon-button-small"
              aria-label="Create channel"
              onClick={() => setDialog('create')}
            >
              <PlusIcon width={16} height={16} />
            </button>
          )}
        </div>
        <ul>
          {list.map((channel) => (
            <li key={channel.id}>
              <NavLink
                to={channelPath(channel)}
                className="channel-link"
                data-harmony="channel-link"
                data-unread={channel.unreadCount > 0 ? '' : undefined}
                aria-current={channel.id === activeChannelId ? 'page' : undefined}
              >
                {channel.isPrivate ? (
                  <LockIcon width={18} height={18} />
                ) : (
                  <HashIcon width={18} height={18} />
                )}
                <span className="channel-name">{channel.name}</span>
                <Badge count={channel.mentionCount} />
              </NavLink>
            </li>
          ))}
        </ul>
        <VoiceChannels guildId={guildId} activeChannelId={activeChannelId} />
        {dashboards.length > 0 && (
          <>
            <div className="channel-group-header">
              <span>Dashboards</span>
            </div>
            <ul>
              {dashboards.map((channel) => (
                <li key={channel.id}>
                  <NavLink
                    to={channelPath(channel)}
                    className="channel-link"
                    data-harmony="channel-link"
                    aria-current={channel.id === activeChannelId ? 'page' : undefined}
                  >
                    <DashboardIcon width={18} height={18} />
                    <span className="channel-name">{channel.name}</span>
                    <WaitingBadge channelId={channel.id} />
                  </NavLink>
                </li>
              ))}
            </ul>
          </>
        )}
      </nav>

      {inviting && (
        <InviteDialog
          guildId={guildId}
          guildName={guild.name}
          open={dialog === 'invite'}
          onOpenChange={(open) => !open && setDialog(null)}
        />
      )}
      <CreateChannelDialog
        guildId={guildId}
        open={dialog === 'create'}
        onOpenChange={(open) => !open && setDialog(null)}
      />
      <ConfirmDialog
        open={dialog === 'leave'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={`Leave ${guild.name}?`}
        description="You will lose access to its channels until someone invites you again."
        confirmLabel="Leave server"
        danger
        onConfirm={() => void leave()}
      />
    </>
  );
}
