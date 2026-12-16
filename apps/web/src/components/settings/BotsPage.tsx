import type { Bot } from '@harmony/shared';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../api/client.js';
import { useNow } from '../../hooks/useNow.js';
import { formatAgo } from '../../lib/time.js';
import { reportError } from '../../store/actions.js';
import { useApp } from '../../store/store.js';
import { Avatar } from '../Avatar.js';
import { CreateBotDialog } from '../bots/CreateBotDialog.js';
import { ChevronRightIcon, PlusIcon } from '../Icons.js';
import { Skeleton } from '../Skeleton.js';
import { SettingsPage } from './SettingsLayout.js';

/** "Online", "Last seen 5 min ago" or "Not used yet". */
export function botStatus(bot: Bot, online: boolean, now: number): string {
  if (online) return 'Online';
  return bot.lastUsedAt ? `Last seen ${formatAgo(bot.lastUsedAt, now)}` : 'Not used yet';
}

export function BotsPage() {
  const [bots, setBots] = useState<Bot[] | null>(null);
  const [creating, setCreating] = useState(false);

  const presence = useApp((state) => state.presence);
  const guilds = useApp((state) => state.guilds);
  const now = useNow(30_000);

  const load = useCallback(
    (signal?: AbortSignal) =>
      api
        .bots(signal)
        .then(setBots)
        .catch((error: unknown) => reportError(error, 'Could not load your bots')),
    [],
  );
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const where = (bot: Bot) =>
    bot.guildIds.map((id) => guilds[id]?.name ?? 'another server').join(', ') || 'In no server yet';

  return (
    <SettingsPage title="My bots" back="/settings/user">
      <p className="settings-lead">
        A bot is an account for a program. It can show panels, send messages and answer commands, in
        the servers you put it in. If you only want a tool to post messages, a webhook is simpler:
        Server settings, Integrations.
      </p>
      <div className="settings-toolbar">
        <button type="button" className="button button-primary" onClick={() => setCreating(true)}>
          <PlusIcon width={18} height={18} /> New bot
        </button>
      </div>
      {bots === null ? (
        <Skeleton />
      ) : bots.length === 0 ? (
        <p className="empty-note">You have no bots yet.</p>
      ) : (
        <ul className="settings-list" aria-label="Your bots">
          {bots.map((bot) => (
            <li key={bot.id}>
              <Link to={`/settings/user/bots/${bot.id}`} className="settings-row settings-row-link">
                <Avatar
                  user={{ id: bot.id, displayName: bot.name, avatarUrl: bot.avatarUrl }}
                  size={40}
                />
                <span className="settings-row-text">
                  <span className="settings-row-title">{bot.name}</span>
                  <span className="settings-row-meta">
                    {botStatus(bot, bot.id in presence, now)} · {where(bot)}
                  </span>
                </span>
                <ChevronRightIcon width={18} height={18} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <CreateBotDialog open={creating} onOpenChange={setCreating} onCreated={() => void load()} />
    </SettingsPage>
  );
}
