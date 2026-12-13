import { useState } from 'react';
import type { Panel } from '@harmony/shared';
import { api } from '../../api/client.js';
import { useNow } from '../../hooks/useNow.js';
import { useGuildAccess } from '../../hooks/usePermission.js';
import { hasButtons, isCut, isStale, panelHeadline, splitBlocks } from '../../lib/panels.js';
import { formatAbsolute, formatAge, formatAgo } from '../../lib/time.js';
import { attempt } from '../../store/actions.js';
import { usePanels } from '../../store/panels.js';
import { useApp } from '../../store/store.js';
import { ChevronDownIcon, MoreIcon, PinIcon, TrashIcon } from '../Icons.js';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../Menu.js';
import { ConfirmDialog } from '../Overlay.js';
import { PanelBlock } from './Blocks.js';

const AGE_MS = 10_000;

/** A bot's panel needs the bot itself when it has buttons and no address Harmony could call. */
export function useBotOffline(panel: Panel): boolean {
  const needed = usePanels(
    (state) => state.gatewayBots[panel.channelId]?.includes(panel.botId) ?? false,
  );
  const gone = useApp(
    (state) => !(panel.botId in state.presence) && Object.keys(state.presence).length > 0,
  );
  return needed && gone && hasButtons(panel);
}

/** A bot's panel: what matters in one line, its numbers and buttons, and the rest on demand. */
export function PanelCard({ panel }: { panel: Panel }) {
  const channel = useApp((state) => state.channels[panel.channelId]);
  const botName = useApp((state) => state.users[panel.botId]?.displayName) ?? 'The bot';
  const meId = useApp((state) => state.me?.id);
  const access = useGuildAccess(channel?.guildId ?? '', channel?.guildId ? channel.id : undefined);
  const canManage = access.has('manage_channels') || channel?.createdBy === meId;
  const open = usePanels((state) => state.open[panel.id] ?? false);
  const [deleting, setDeleting] = useState(false);
  const now = useNow(AGE_MS);
  const offline = useBotOffline(panel);
  const stale = isStale(panel, now);
  const title = panel.view.title ?? panel.key;
  const headline = panelHeadline(panel.view);
  const { main, more } = splitBlocks(panel.view);
  const foldable = more.length > 0 || main.some(isCut);

  async function togglePin() {
    const updated = await attempt(
      api.setPanelPinned(panel.id, !panel.pinned),
      'Could not change the pin',
    );
    if (updated) {
      usePanels
        .getState()
        .receive({ type: 'panel.updated', channelId: panel.channelId, panel: updated });
    }
  }

  return (
    <article
      className="panel-card"
      aria-label={title}
      data-panel-key={panel.key}
      data-stale={stale || undefined}
    >
      <header className="panel-card-header">
        <div className="panel-card-heading">
          <h3>{title}</h3>
          <p>
            {botName} ·{' '}
            <time dateTime={panel.updatedAt} title={formatAbsolute(panel.updatedAt)}>
              {formatAgo(panel.updatedAt, now)}
            </time>
          </p>
        </div>
        {canManage && (
          <Menu>
            <MenuTrigger
              className="icon-button icon-button-small panel-card-menu"
              aria-label={`Options for ${title}`}
            >
              <MoreIcon width={18} height={18} />
            </MenuTrigger>
            <MenuContent align="end">
              {channel?.kind !== 'dashboard' && (
                <MenuItem icon={<PinIcon />} onSelect={() => void togglePin()}>
                  {panel.pinned ? 'Unpin from the channel' : 'Pin above the messages'}
                </MenuItem>
              )}
              <MenuItem icon={<TrashIcon />} danger onSelect={() => setDeleting(true)}>
                Remove panel
              </MenuItem>
            </MenuContent>
          </Menu>
        )}
      </header>
      {headline && !headline.repeats && (
        <p className="panel-headline" data-tone={headline.tone}>
          {headline.text}
        </p>
      )}
      {(stale || offline) && (
        <p className="panel-notice" role="note">
          {stale
            ? `Out of date: nothing new for ${formatAge(Date.parse(panel.updatedAt), now)}. ${botName} may have stopped.`
            : `${botName} is offline, so its buttons do not work right now.`}
        </p>
      )}
      <div className="panel-grid">
        {(open ? [...main, ...more] : main).map((block, index) => (
          <PanelBlock
            key={block.id ?? `${block.type}-${String(index)}`}
            block={block}
            panel={panel}
            full={open}
            disabled={offline}
          />
        ))}
      </div>
      {foldable && (
        <button
          type="button"
          className="panel-more"
          aria-expanded={open}
          onClick={() => usePanels.getState().setOpen(panel.id, !open)}
        >
          {open ? 'Hide details' : 'Show details'}
          <ChevronDownIcon width={16} height={16} />
        </button>
      )}
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Remove ${title}?`}
        description="The bot can publish it again. This removes it for everyone."
        confirmLabel="Remove"
        danger
        onConfirm={() => void attempt(api.deletePanel(panel.id), 'Could not remove the panel')}
      />
    </article>
  );
}
