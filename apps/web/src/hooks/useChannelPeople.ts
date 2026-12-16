import { useEffect } from 'react';
import { ownShownStatus } from '../lib/presence.js';
import { loadChannelMembers, loadGuildMembers } from '../store/actions.js';
import { useApp } from '../store/store.js';

/** Everyone who can read a channel, by name, with what they show as. Loads the members it needs. */
export function useChannelPeople(guildId: string, channelId: string) {
  const isPrivate = useApp((state) => state.channels[channelId]?.isPrivate ?? false);
  const guildMembers = useApp((state) => state.guildMembers[guildId]);
  const channelMembers = useApp((state) => state.channelMembers[channelId]);
  const info = useApp((state) => state.memberInfo[guildId]);
  const users = useApp((state) => state.users);
  const presence = useApp((state) => state.presence);
  const me = useApp((state) => state.me);

  useEffect(() => {
    if (!guildId) return;
    void loadGuildMembers(guildId);
    if (isPrivate) void loadChannelMembers(channelId);
  }, [isPrivate, channelId, guildId]);

  const nameOf = (id: string) => info?.[id]?.nickname || users[id]?.displayName || '';
  const statusOf = (id: string) =>
    id === me?.id ? ownShownStatus(me.status, presence[id]) : (presence[id] ?? 'offline');
  const ids = ((isPrivate ? channelMembers : guildMembers) ?? [])
    .filter((id) => users[id])
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  return { ids, info, statusOf };
}
