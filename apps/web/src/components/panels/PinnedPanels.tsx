import type { Panel } from '@harmony/shared';
import { useEffect } from 'react';
import { agentOf } from '../../lib/agents.js';
import { useNow } from '../../hooks/useNow.js';
import { isStale, panelHeadline } from '../../lib/panels.js';
import { loadPanels, panelsOf, usePanels } from '../../store/panels.js';
import { ChevronDownIcon } from '../Icons.js';
import { PanelCard } from './PanelCard.js';

const NONE: never[] = [];

function Summary({ panel, now }: { panel: Panel; now: number }) {
  const agent = agentOf(panel);
  const headline = agent ? null : panelHeadline(panel.view);
  const stale = isStale(panel, now);
  const text = stale ? 'out of date' : (agent?.headline ?? headline?.text);
  return (
    <span className="pinned-summary" data-tone={stale ? 'neutral' : (headline?.tone ?? 'neutral')}>
      <strong>{panel.view.title ?? panel.key}</strong>
      {text && <span>{text}</span>}
    </span>
  );
}

/** Panels pinned in a text channel: one line above the messages that opens into the cards. */
export function PinnedPanels({ channelId }: { channelId: string }) {
  const panels = usePanels(panelsOf(channelId));
  const open = usePanels((state) => state.open[`pins:${channelId}`] ?? false);
  const now = useNow(30_000);
  useEffect(() => {
    void loadPanels(channelId);
  }, [channelId]);

  const pinned = (panels ?? NONE).filter((panel) => panel.pinned);
  if (pinned.length === 0) return null;
  return (
    <section className="pinned-panels" aria-label="Pinned panels" data-open={open || undefined}>
      <button
        type="button"
        className="pinned-panels-toggle"
        aria-expanded={open}
        onClick={() => usePanels.getState().setOpen(`pins:${channelId}`, !open)}
      >
        <span className="pinned-summaries">
          {pinned.map((panel) => (
            <Summary key={panel.id} panel={panel} now={now} />
          ))}
        </span>
        <ChevronDownIcon width={16} height={16} className="pinned-panels-chevron" />
      </button>
      {open && (
        <div className="pinned-panels-body">
          {pinned.map((panel) => (
            <PanelCard key={panel.id} panel={panel} />
          ))}
        </div>
      )}
    </section>
  );
}
