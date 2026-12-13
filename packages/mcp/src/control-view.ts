import type { AgentBlock, AgentRequest, AgentRow, AgentState, PanelView } from '@harmony/shared';
import { approvalButtons, type Risk } from './approvals.js';
import {
  agentStatus,
  sessionStatus,
  type Agent,
  type AgentStatusWord,
  type PendingRequest,
  type Session,
} from './control.js';
import { clip, oneLine } from './redact.js';

export const STOP_BUTTON = 'stop';
export const PAUSE_BUTTON = 'pause';
export const RESUME_BUTTON = 'resume';
export const NOTE_BUTTON = 'note';

export const sessionKey = (session: Session) => `cc-${session.short}`;

export interface ViewOptions {
  /** Permission a person needs to press Stop or Pause and to send a note. */
  permission: string;
  /** Permission a person needs to approve or deny. */
  approvalPermission: string;
  risk: Risk;
  /** Without controls the card only shows; nothing on it can be pressed. */
  controls: boolean;
}

/** How many of the limit's rows are used: the oldest finished ones are dropped first. */
const ROWS = 20;
const SHOWN_REQUESTS = 5;

/** Running subagents first (newest start first), then the latest finished ones. */
export function orderedAgents(session: Session): Agent[] {
  return [...session.agents.values()].sort((a, b) => {
    const live = Number(b.endedAt === undefined) - Number(a.endedAt === undefined);
    if (live !== 0) return live;
    return (b.endedAt ?? b.startedAt) - (a.endedAt ?? a.startedAt);
  });
}

const iso = (at: number) => new Date(at).toISOString();

const AGENT_STATE: Record<AgentStatusWord, AgentState> = {
  running: 'working',
  'waiting for approval': 'needs_you',
  stopping: 'stopping',
  stopped: 'ended',
  done: 'done',
  'ended early': 'ended',
};

export function sessionState(session: Session): AgentState {
  switch (sessionStatus(session)) {
    case 'ended':
      return 'ended';
    case 'stopping':
      return 'stopping';
    case 'waiting for approval':
      return 'needs_you';
    case 'paused':
      return 'paused';
    case 'waiting for input':
      // Claude Code also reports an idle prompt as waiting; that is a finished turn, not a question.
      return session.busy ? 'needs_you' : restingState(session);
    case 'running':
      return 'working';
    case 'idle':
      return restingState(session);
  }
}

/** The main agent's turn is over; helpers it left in the background keep the session working. */
const restingState = (session: Session): AgentState =>
  [...session.agents.values()].some((agent) => agent.endedAt === undefined) ? 'working' : 'done';

function headline(session: Session, state: AgentState): string {
  if (state === 'needs_you') {
    const [first, second] = session.requests;
    if (first && second) return `${String(session.requests.length)} things need your OK`;
    if (first) return first.title;
    return session.asking ?? 'Waiting for you in the terminal';
  }
  if (session.title) return session.title;
  if (state === 'done') return 'Finished, ready for the next prompt';
  if (state === 'ended') return 'Finished';
  return session.activity || 'Working';
}

const requestView = (request: PendingRequest, options: ViewOptions): AgentRequest => ({
  title: clip(request.title, 200),
  ...(request.agent && { by: clip(request.agent.label, 100) }),
  at: iso(request.at),
  ...(request.command && { command: clip(request.command, 2000) }),
  ...(request.hidden && { hint: 'Parts that looked like secrets are hidden.' }),
  buttons: approvalButtons(
    { title: request.title, risk: options.risk, requiredPermission: options.approvalPermission },
    `approve-${request.id}`,
    `deny-${request.id}`,
  ),
});

function helperView(session: Session, agent: Agent, options: ViewOptions): AgentRow {
  const status = agentStatus(session, agent);
  const live = agent.endedAt === undefined;
  const stop = agent.stopped ?? session.stopped;
  const facts = [
    { key: 'Kind', value: clip(agent.type, 100) },
    { key: 'Tool calls', value: String(agent.tools) },
    { key: 'Id', value: agent.short },
  ];
  if (agent.denied > 0) facts.push({ key: 'Refused calls', value: String(agent.denied) });
  if (stop) facts.push({ key: 'Stopped by', value: clip(stop.by.displayName, 100) });
  const canStop = options.controls && live && !stop;
  return {
    id: `h-${String(agent.number)}`,
    name: clip(agent.label, 100),
    state: AGENT_STATE[status],
    ...(live && {
      doing: clip(status === 'waiting for approval' ? 'Waiting for you' : agent.activity, 200),
    }),
    startedAt: iso(agent.startedAt),
    ...(agent.endedAt !== undefined && { endedAt: iso(agent.endedAt) }),
    ...(agent.summary && { result: clip(oneLine(agent.summary), 300) }),
    facts,
    ...(canStop && {
      controls: [
        {
          id: `${STOP_BUTTON}-${String(agent.number)}`,
          label: 'Stop',
          style: 'danger',
          confirm: {
            title: 'Stop this helper?',
            body: 'It stops before its next step. The rest of the session goes on.',
            confirmLabel: 'Stop',
          },
          requiredPermission: options.permission,
        },
      ],
      note: {
        id: `${NOTE_BUTTON}-${String(agent.number)}`,
        label: 'Send',
        takesText: true,
        placeholder: 'Send a note to this helper',
        requiredPermission: options.permission,
      },
    }),
  };
}

function controls(session: Session, options: ViewOptions): AgentBlock['controls'] {
  return [
    session.paused
      ? {
          id: RESUME_BUTTON,
          label: 'Resume',
          style: 'primary',
          requiredPermission: options.permission,
        }
      : {
          id: PAUSE_BUTTON,
          label: 'Pause',
          style: 'secondary',
          requiredPermission: options.permission,
        },
    {
      id: STOP_BUTTON,
      label: 'Stop',
      style: 'danger',
      confirm: {
        title: 'Stop this agent?',
        body: 'It stops before its next step, and so do its helpers. Type a new prompt in the terminal to start it again.',
        confirmLabel: 'Stop',
      },
      requiredPermission: options.permission,
    },
  ];
}

function facts(session: Session): NonNullable<AgentBlock['facts']> {
  const list = [
    { key: 'Session', value: session.short },
    { key: 'Tool calls', value: String(session.tools) },
  ];
  if (session.model) list.push({ key: 'Model', value: session.model });
  if (session.denied > 0) list.push({ key: 'Refused calls', value: String(session.denied) });
  if (session.prunedAgents > 0) {
    list.push({ key: 'Earlier helpers', value: String(session.prunedAgents) });
  }
  if (session.steer.length > 0) {
    list.push({ key: 'Notes on the way', value: String(session.steer.length) });
  }
  return list;
}

/** A session as one card. */
export function renderSession(session: Session, options: ViewOptions): PanelView {
  const state = sessionState(session);
  const live = state !== 'done' && state !== 'ended';
  const text = headline(session, state);
  const project = clip(session.folder || 'Claude Code', 100);
  const helpers = orderedAgents(session).slice(0, ROWS);
  const block: AgentBlock = {
    type: 'agent',
    id: 'agent',
    state,
    headline: clip(text, 200),
    project,
    ...(live &&
      session.activity &&
      session.activity !== text && { doing: clip(session.activity, 200) }),
    ...(!live && session.result && { result: session.result }),
    startedAt: iso(session.startedAt),
    ...(session.endedAt !== undefined && { endedAt: iso(session.endedAt) }),
    ...(options.controls &&
      live && {
        requests: session.requests
          .slice(0, SHOWN_REQUESTS)
          .map((request) => requestView(request, options)),
      }),
    helpers: helpers.map((agent) => helperView(session, agent, options)),
    ...(options.controls &&
      live &&
      !session.stopped && {
        controls: controls(session, options),
        note: {
          id: NOTE_BUTTON,
          label: 'Send',
          takesText: true,
          placeholder: 'Send a note to this agent',
          requiredPermission: options.permission,
        },
      }),
    facts: facts(session),
    log: session.notes.map((note) => ({ at: iso(note.at), text: note.text || '…' })),
  };
  return { title: clip(`Claude Code in ${project}`, 100), blocks: [block] };
}
