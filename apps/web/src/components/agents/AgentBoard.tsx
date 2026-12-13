import type { Panel } from '@harmony/shared';
import { useEffect, useState } from 'react';
import { useNow } from '../../hooks/useNow.js';
import { sortAgents, type AgentEntry } from '../../lib/agents.js';
import { appStore, useApp } from '../../store/store.js';
import { useUi } from '../../store/ui.js';
import { ChevronRightIcon } from '../Icons.js';
import { AgentCard } from './AgentCard.js';

const Cards = ({ entries }: { entries: readonly AgentEntry[] }) =>
  entries.map(({ panel, agent }) => <AgentCard key={panel.id} panel={panel} agent={agent} />);

/** Answers to buttons on a card are one short line: shown briefly instead of piling up below. */
function useAnswersAsToasts(channelId: string, botIds: ReadonlySet<string>) {
  const interactions = useApp((state) => state.interactions[channelId]);
  useEffect(() => {
    for (const item of interactions ?? []) {
      if (!item.action || !item.botId || !botIds.has(item.botId) || item.kind === 'pending')
        continue;
      const { pushToast } = useUi.getState();
      if (item.kind === 'ephemeral') pushToast(item.content, 'info');
      else pushToast("That computer didn't answer. It may be asleep or offline.");
      appStore.getState().dismissInteraction(channelId, item.key);
    }
  }, [interactions, channelId, botIds]);
}

/** Every agent of a dashboard channel, sorted by whether it needs someone. */
export function AgentBoard({
  channelId,
  panels,
}: {
  channelId: string;
  /** Only panels with an agent on them. */
  panels: readonly Panel[];
}) {
  const now = useNow(30_000);
  const sections = sortAgents(panels, now);
  const quiet = sections.needs_you.length + sections.working.length === 0;
  const [opened, setOpened] = useState<boolean | null>(null);
  // With nothing else to look at, what just finished is not hidden behind a tap.
  const open = opened ?? quiet;
  const [botIds] = useState(() => new Set<string>());
  for (const panel of panels) botIds.add(panel.botId);
  useAnswersAsToasts(channelId, botIds);

  return (
    <div className="agent-board">
      {sections.needs_you.length > 0 && (
        <section aria-label="Needs you">
          <h2 className="agent-section" data-kind="needs_you">
            Needs you
          </h2>
          <Cards entries={sections.needs_you} />
        </section>
      )}
      {sections.working.length > 0 && (
        <section aria-label="Working">
          <h2 className="agent-section" data-kind="working">
            Working
          </h2>
          <Cards entries={sections.working} />
        </section>
      )}
      {sections.finished.length > 0 && (
        <section aria-label="Finished">
          <button
            type="button"
            className="agent-fold"
            aria-expanded={open}
            onClick={() => setOpened(!open)}
          >
            <ChevronRightIcon width={18} height={18} className="agent-chevron" />
            Finished, {sections.finished.length}
          </button>
          {open && <Cards entries={sections.finished} />}
        </section>
      )}
    </div>
  );
}
