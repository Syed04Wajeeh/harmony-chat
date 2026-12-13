import { useEffect, useMemo, useState } from 'react';
import { useNameOf } from '../../hooks/useNameOf.js';
import { useGuildAccess } from '../../hooks/usePermission.js';
import { agentOf } from '../../lib/agents.js';
import { loadPanels, panelsOf, usePanels } from '../../store/panels.js';
import type { LocalInteraction } from '../../store/interactions.js';
import { appStore, useApp } from '../../store/store.js';
import { AgentBoard } from '../agents/AgentBoard.js';
import { ConnectAgentDialog } from '../agents/ConnectAgentDialog.js';
import { CreateBotDialog } from '../bots/CreateBotDialog.js';
import { ChannelHeader } from '../ChannelHeader.js';
import { MessageContext, type MessageHandlers } from '../chat-context.js';
import { DashboardIcon, PlusIcon } from '../Icons.js';
import { InteractionItem } from '../InteractionItem.js';
import { Skeleton } from '../Skeleton.js';
import { PanelCard } from './PanelCard.js';

const NO_INTERACTIONS: readonly LocalInteraction[] = [];
const noop = () => undefined;

/** A channel that shows the panels bots publish in it instead of a message list. */
export function DashboardView({ channelId }: { channelId: string }) {
  const channel = useApp((state) => state.channels[channelId]);
  const panels = usePanels(panelsOf(channelId));
  const interactions = useApp((state) => state.interactions[channelId]) ?? NO_INTERACTIONS;
  const meId = useApp((state) => state.me?.id ?? '');
  const nameOf = useNameOf();
  const [connecting, setConnecting] = useState(false);
  const [making, setMaking] = useState(false);
  const canConnect = useGuildAccess(channel?.guildId ?? '').has('manage_guild');
  const agents = panels?.filter(agentOf) ?? [];
  const others = panels?.filter((panel) => !agentOf(panel)) ?? [];

  useEffect(() => {
    const store = appStore.getState();
    store.setActiveChannel(channelId);
    void loadPanels(channelId);
    const timer = setInterval(() => appStore.getState().pruneInteractions(), 1000);
    return () => {
      clearInterval(timer);
      appStore.getState().setActiveChannel(null);
    };
  }, [channelId]);

  // Replies to button clicks use the message components, which need these (inert) handlers.
  const handlers = useMemo<MessageHandlers>(
    () => ({
      meId,
      nameOf,
      editingId: null,
      highlightId: null,
      onReply: noop,
      onStartEdit: noop,
      onCancelEdit: noop,
      onSaveEdit: () => Promise.resolve(),
      onDelete: noop,
      onCopy: noop,
      onOpenSheet: noop,
      onJump: noop,
      onOpenImage: noop,
    }),
    [meId, nameOf],
  );

  if (!channel) return null;
  // Both add a bot to the server.
  const add = canConnect && (
    <div className="agent-toolbar">
      <button type="button" className="button" onClick={() => setMaking(true)}>
        <PlusIcon width={18} height={18} /> New bot
      </button>
      <button type="button" className="button" onClick={() => setConnecting(true)}>
        <PlusIcon width={18} height={18} /> Connect Claude Code
      </button>
    </div>
  );
  return (
    <MessageContext.Provider value={handlers}>
      <section
        className="channel-view dashboard-view"
        aria-label={`Dashboard ${channel.name ?? ''}`}
      >
        <ChannelHeader channel={channel} />
        <div className="dashboard-scroll">
          {panels === undefined ? (
            <Skeleton kind="blocks" label="Loading panels…" />
          ) : panels.length === 0 ? (
            <div className="empty-state">
              <DashboardIcon width={32} height={32} />
              <h2>Nothing here yet</h2>
              <p>
                Bots can show charts, numbers and buttons here. Claude Code can show what it is
                working on and ask you before it does something.
              </p>
              {add}
            </div>
          ) : (
            <>
              {agents.length > 0 && <AgentBoard channelId={channelId} panels={agents} />}
              {others.length > 0 && (
                <div className="dashboard-panels">
                  {others.map((panel) => (
                    <PanelCard key={panel.id} panel={panel} />
                  ))}
                </div>
              )}
              {add}
            </>
          )}
          {interactions.length > 0 && (
            <ul className="dashboard-responses" aria-live="polite">
              {interactions.map((item) => (
                <InteractionItem key={item.key} item={item} channelId={channelId} />
              ))}
            </ul>
          )}
        </div>
        <CreateBotDialog channel={channel} open={making} onOpenChange={setMaking} />
        <ConnectAgentDialog channel={channel} open={connecting} onOpenChange={setConnecting} />
      </section>
    </MessageContext.Provider>
  );
}
