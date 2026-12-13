import type { AgentBlock, AgentState, Panel } from '@harmony/shared';

/** Cards are rewritten every 30 seconds while their agent lives; silence this long means it is gone. */
export const LOST_AFTER_MS = 3 * 60_000;

export type AgentSection = 'needs_you' | 'working' | 'finished';

export interface AgentEntry {
  panel: Panel;
  agent: AgentBlock;
}

/** The agent a panel is about; panels without an agent block are ordinary ones. */
export const agentOf = (panel: Panel): AgentBlock | undefined =>
  panel.view.blocks.find((block) => block.type === 'agent');

export const isOver = (state: AgentState): boolean => state === 'done' || state === 'ended';

export const isLost = (panel: Panel, agent: AgentBlock, now: number): boolean =>
  !isOver(agent.state) && now - Date.parse(panel.updatedAt) > LOST_AFTER_MS;

/** What is waiting for someone comes first, then what runs, newest first in each. */
export function sortAgents(
  panels: readonly Panel[],
  now: number,
): Record<AgentSection, AgentEntry[]> {
  const sections: Record<AgentSection, AgentEntry[]> = { needs_you: [], working: [], finished: [] };
  for (const panel of panels) {
    const agent = agentOf(panel);
    if (!agent) continue;
    const section =
      isOver(agent.state) || isLost(panel, agent, now)
        ? 'finished'
        : agent.state === 'needs_you'
          ? 'needs_you'
          : 'working';
    sections[section].push({ panel, agent });
  }
  // The one that has waited longest is the one to answer first.
  sections.needs_you.sort((a, b) => waitingSince(a.agent) - waitingSince(b.agent));
  sections.working.sort((a, b) => Date.parse(b.agent.startedAt) - Date.parse(a.agent.startedAt));
  sections.finished.sort((a, b) => Date.parse(b.panel.updatedAt) - Date.parse(a.panel.updatedAt));
  return sections;
}

const waitingSince = (agent: AgentBlock): number =>
  Date.parse(agent.requests?.[0]?.at ?? agent.startedAt);

/** How many agents in a channel wait for a person: the number beside the channel's name. */
export const waitingCount = (panels: readonly Panel[] | undefined, now: number): number =>
  panels ? sortAgents(panels, now).needs_you.length : 0;

/** What someone pastes into a terminal; the same line works in PowerShell, cmd, bash and zsh. */
export const connectCommand = (origin: string, code: string): string =>
  `node -e "fetch('${origin}/agent/connect.cjs').then(r=>r.text()).then(eval)" ${origin} ${code}`;
