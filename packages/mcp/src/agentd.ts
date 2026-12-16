import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import net from 'node:net';
import type { Message } from '@harmony/shared';
import {
  daemonPaths,
  intFrom,
  parseApprovalSettings,
  requireToken,
  type ApprovalSettings,
  type DaemonPaths,
} from './agentd-config.js';
import { callDaemon, type AgentdReply, type AgentdRequest } from './agentd-client.js';
import { Approvals, personOf, type ApprovalResult } from './approvals.js';
import { HarmonyClient, type InteractionAnswer } from './client.js';
import { ConfigError } from './config.js';
import {
  ControlRoom,
  cleanName,
  sessionStatus,
  type Agent,
  type ControlEvent,
  type PendingRequest,
  type Person,
  type Session,
} from './control.js';
import {
  NOTE_BUTTON,
  PAUSE_BUTTON,
  RESUME_BUTTON,
  STOP_BUTTON,
  renderSession,
  sessionKey,
  type ViewOptions,
} from './control-view.js';
import { defuseMassMentions } from './format.js';
import { needsApproval, preToolUseOutput, subjectOf, type HookInput } from './hook.js';
import { PanelSync } from './panel-sync.js';
import { clip, describeDoing, describeWish, isShell, oneLine, redact } from './redact.js';
import { ChannelResolver } from './tools.js';

export interface AgentdConfig {
  url: string;
  token: string;
  /** Channel (kind dashboard or text) that holds the panels. */
  dashboardChannel: string;
  /** Text channel for approvals; unset means the approval pattern is not used. */
  approvalChannel: string | undefined;
  /** Text channel for "needs your input" notes; unset: none are posted. */
  notifyChannel: string | undefined;
  /** Text channel watched for notes to the agents; unset turns steering off. */
  steerChannel: string | undefined;
  approval: ApprovalSettings;
  /** Permission a person needs to press Stop, Pause or Resume. */
  controlPermission: string;
  /** If set, only these logins may steer. */
  steerUsers: Set<string> | undefined;
  controls: boolean;
  pauseWaitMs: number;
  idleMs: number;
  staleMs: number;
  panelMinIntervalMs: number;
  panelGapMs: number;
  keepFinished: number;
  keepEndedSessions: number;
  summaryLines: number;
  includeText: boolean;
  /** How often the daemon looks for stale sessions and idleness (tests lower it). */
  tickMs: number;
  paths: DaemonPaths;
}

const list = (raw: string | undefined) =>
  (raw ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

export function loadAgentdConfig(env: Record<string, string | undefined>): AgentdConfig {
  const token = requireToken(env);
  const dashboardChannel = (env.HARMONY_DASHBOARD_CHANNEL ?? env.HARMONY_HOOK_RUN_CHANNEL)?.trim();
  if (!dashboardChannel) {
    throw new ConfigError(
      'Set HARMONY_DASHBOARD_CHANNEL to the channel that shows the agent panels.',
    );
  }
  const agentChannel = (env.HARMONY_AGENT_CHANNEL ?? env.HARMONY_DEFAULT_CHANNEL)?.trim();
  const approvalChannel = env.HARMONY_APPROVAL_CHANNEL?.trim() || agentChannel || undefined;
  const approval = parseApprovalSettings(env);
  const users = list(env.HARMONY_STEER_USERS);
  const pauseSeconds = intFrom(
    env.HARMONY_AGENTD_PAUSE_SECONDS,
    120,
    'HARMONY_AGENTD_PAUSE_SECONDS',
  );
  return {
    url: (env.HARMONY_URL?.trim() || 'http://127.0.0.1:8471').replace(/\/+$/, ''),
    token,
    dashboardChannel,
    approvalChannel,
    notifyChannel: env.HARMONY_AGENTD_NOTIFY === '0' ? undefined : agentChannel,
    steerChannel: env.HARMONY_STEER_CHANNEL?.trim() || undefined,
    approval,
    controlPermission: env.HARMONY_CONTROL_PERMISSION?.trim() || 'manage_messages',
    steerUsers: users.length > 0 ? new Set(users) : undefined,
    controls: env.HARMONY_AGENTD_CONTROLS !== '0',
    pauseWaitMs: pauseSeconds * 1000,
    idleMs: intFrom(env.HARMONY_AGENTD_IDLE_MINUTES, 30, 'HARMONY_AGENTD_IDLE_MINUTES') * 60_000,
    staleMs: intFrom(env.HARMONY_AGENTD_STALE_MINUTES, 30, 'HARMONY_AGENTD_STALE_MINUTES') * 60_000,
    panelMinIntervalMs: intFrom(
      env.HARMONY_PANEL_MIN_INTERVAL_MS,
      1000,
      'HARMONY_PANEL_MIN_INTERVAL_MS',
      0,
    ),
    panelGapMs: intFrom(env.HARMONY_AGENTD_PANEL_GAP_MS, 150, 'HARMONY_AGENTD_PANEL_GAP_MS', 0),
    keepFinished: intFrom(env.HARMONY_AGENTD_KEEP_FINISHED, 10, 'HARMONY_AGENTD_KEEP_FINISHED', 0),
    keepEndedSessions: intFrom(env.HARMONY_AGENTD_KEEP_ENDED, 8, 'HARMONY_AGENTD_KEEP_ENDED', 0),
    summaryLines: intFrom(env.HARMONY_AGENTD_SUMMARY_LINES, 2, 'HARMONY_AGENTD_SUMMARY_LINES', 0),
    includeText: env.HARMONY_HOOK_INCLUDE_TEXT === '1',
    tickMs: intFrom(env.HARMONY_AGENTD_TICK_MS, 30_000, 'HARMONY_AGENTD_TICK_MS', 10),
    paths: daemonPaths(env, token),
  };
}

export class AlreadyRunning extends Error {}

/** Questions whose answer is more than yes or no: the card says where to look instead. */
const TERMINAL_ONLY: Partial<Record<string, string>> = {
  AskUserQuestion: 'Has a question for you in the terminal',
  ExitPlanMode: 'Has a plan for you to read in the terminal',
};

/** The same tool call seen by two hook events, which share no id here. */
const callOf = (event: ControlEvent): string =>
  `${event.tool_name ?? ''} ${JSON.stringify(event.tool_input ?? {})}`;

const permissionRequestOutput = (
  decision: { behavior: 'allow' } | { behavior: 'deny'; message: string },
) => ({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } });

/** A Windows named pipe is not a file: it has no mode and disappears with its process. */
const socketIsFile = process.platform !== 'win32';

/**
 * Takes the pidfile, or throws `AlreadyRunning` when a live daemon holds it: its process is alive
 * and either answers on the socket or only just wrote the file (it is about to listen).
 */
async function claimPidfile(paths: DaemonPaths): Promise<void> {
  mkdirSync(paths.dir, { recursive: true, mode: 0o700 });
  chmodSync(paths.dir, 0o700);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const fd = openSync(paths.pid, 'wx', 0o600);
      writeFileSync(fd, String(process.pid));
      closeSync(fd);
      return;
    } catch {
      let owner = 0;
      let age = Infinity;
      try {
        owner = Number(readFileSync(paths.pid, 'utf8').trim());
        age = Date.now() - statSync(paths.pid).mtimeMs;
      } catch {
        // gone between the attempts: try again
      }
      let alive = false;
      if (owner) {
        try {
          process.kill(owner, 0);
          alive = true;
        } catch {
          // not running
        }
      }
      if (
        alive &&
        (age < 10_000 || (await callDaemon(paths.socket, { v: 1, op: 'ping' })).reply?.ok)
      ) {
        throw new AlreadyRunning();
      }
      rmSync(paths.pid, { force: true });
    }
  }
  throw new AlreadyRunning();
}

const out = (output: unknown): { output?: string } => ({ output: JSON.stringify(output) });

const additionalContext = (eventName: string, text: string) =>
  out({ hookSpecificOutput: { hookEventName: eventName, additionalContext: text } });

export interface Agentd {
  room: ControlRoom;
  sync: PanelSync;
  config: AgentdConfig;
  /** Handles one hook event; `announce` is called first when the answer will take a while. */
  handle(
    event: ControlEvent,
    announce?: (waitMs: number) => void,
    gone?: AbortSignal,
  ): Promise<{ output?: string }>;
  /** Resolves when the daemon decided to exit (idle) or `close` ran. */
  closed: Promise<void>;
  close(): Promise<void>;
  /** Warnings and errors the daemon logged, for tests. */
  log: string[];
}

export interface AgentdDeps {
  client?: HarmonyClient;
  now?: () => number;
  /** Don't listen on a socket (unit tests drive `handle` directly). */
  noSocket?: boolean;
  /** Don't write the pidfile. */
  noPidfile?: boolean;
}

export async function startAgentd(config: AgentdConfig, deps: AgentdDeps = {}): Promise<Agentd> {
  const now = deps.now ?? Date.now;
  const log: string[] = [];
  const warn = (text: string) => {
    log.push(text);
    if (log.length > 100) log.shift();
    if (!deps.noSocket)
      console.error(`harmony-agentd: ${text.replaceAll(config.token, '[token]')}`);
  };
  if (!deps.noPidfile) await claimPidfile(config.paths);

  const client = deps.client ?? new HarmonyClient({ url: config.url, token: config.token });
  const resolver = new ChannelResolver(client, undefined);
  const approvals = new Approvals(client);
  const room = new ControlRoom({
    now,
    keepFinished: config.keepFinished,
    summaryLines: config.summaryLines,
    includeText: config.includeText,
  });
  const viewOptions: ViewOptions = {
    permission: config.controlPermission,
    approvalPermission: config.approval.permission,
    risk: config.approval.risk,
    controls: config.controls,
  };

  let dashboardId: string | undefined;
  let approvalId: string | undefined;
  let notifyId: string | undefined;
  let steerId: string | undefined;
  let cleaned = false;
  const resolveChannels = async () => {
    dashboardId ??= await resolver.resolve(config.dashboardChannel, ['dashboard', 'text']);
    if (!cleaned) {
      cleaned = true;
      // Panels left by an earlier daemon would show buttons that do nothing.
      try {
        for (const panel of await client.listPanels(dashboardId)) {
          if (panel.botId === client.botId && /^(cc|ag)-/.test(panel.key)) {
            await client.deletePanel(dashboardId, panel.key);
          }
        }
      } catch (error) {
        warn(`could not clear old panels: ${error instanceof Error ? error.message : 'error'}`);
      }
    }
    return dashboardId;
  };

  const removeSessionPanels = (session: Session) => {
    void sync.remove(sessionKey(session));
    room.sessions.delete(session.id);
  };

  /** Which card may go when the channel is full: the session that ended first. */
  const pickVictim = (): string | undefined => {
    const ended = [...room.sessions.values()]
      .filter((session) => session.endedAt !== undefined)
      .sort((a, b) => (a.endedAt ?? 0) - (b.endedAt ?? 0))[0];
    return ended ? sessionKey(ended) : undefined;
  };
  const onEvicted = (key: string) => {
    for (const session of room.sessions.values()) {
      if (key === sessionKey(session)) room.sessions.delete(session.id);
    }
  };

  const sync = new PanelSync(client, {
    minIntervalMs: config.panelMinIntervalMs,
    gapMs: config.panelGapMs,
    pickVictim,
    onEvicted,
    ...(deps.now && { now: deps.now }),
    onError: warn,
  });

  // -- panels follow the model -----------------------------------------------------------------

  const publish = async (session: Session) => {
    let channelId: string;
    try {
      channelId = await resolveChannels();
    } catch (error) {
      warn(`dashboard channel unavailable: ${error instanceof Error ? error.message : 'error'}`);
      return;
    }
    if (room.sessions.get(session.id) !== session) return;
    sync.set(channelId, sessionKey(session), () => renderSession(session, viewOptions));
    for (const old of room.prunable(session)) room.forget(session, old);
    const ended = [...room.sessions.values()]
      .filter((candidate) => candidate.endedAt !== undefined)
      .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0));
    for (const stale of ended.slice(config.keepEndedSessions)) removeSessionPanels(stale);
  };
  room.onChange = (session) => {
    void publish(session);
    void syncGateway();
  };

  // -- the gateway socket: held while a session lives ------------------------------------------

  let release: (() => void) | undefined;
  let acquiring = false;
  let unwatch: (() => void) | undefined;
  let removeListener: (() => void) | undefined;
  let lastSteerId = '0';
  const seenSteer = new Set<string>();

  client.setInteractionHandler((interaction) => {
    if (interaction.type !== 'action') {
      return { type: 'message', content: 'Nothing to do here.', ephemeral: true };
    }
    const source = interaction.action.source;
    const person = personOf(interaction);
    if (source.kind === 'message') {
      return approvals.handleAction(source.messageId, interaction.action.id, person);
    }
    return handleCardAction(source.key, interaction.action.id, interaction.action.text, person);
  });

  function handleCardAction(
    key: string,
    actionId: string,
    text: string | undefined,
    person: Person,
  ): InteractionAnswer {
    const session = [...room.sessions.values()].find((each) => sessionKey(each) === key);
    if (!session) return say('That agent is no longer being tracked.');
    const [verb = '', which] = actionId.split('-');

    if (verb === 'approve' || verb === 'deny') {
      const request = session.requests.find((each) => each.id === which);
      const decision = verb === 'approve' ? 'approved' : 'denied';
      if (!request?.decide(decision, person)) return say('This was already answered.');
      return say(verb === 'approve' ? 'Approved. The agent goes on.' : 'Denied.');
    }

    // A number after the verb means one helper, not the whole session.
    const agent = which && [...session.agents.values()].find((a) => String(a.number) === which);
    if (which && !agent) return say('That helper is no longer being tracked.');
    const target = agent || undefined;
    switch (verb) {
      case STOP_BUTTON: {
        const stopped = target
          ? room.stopAgent(session, target, person)
          : room.stopSession(session, person);
        return say(stopped ? 'Stopping. It ends before its next step.' : 'It already stopped.');
      }
      case PAUSE_BUTTON:
        return say(
          room.pause(session, person)
            ? 'Paused. It waits before its next step until you press Resume.'
            : 'It cannot be paused now.',
        );
      case RESUME_BUTTON:
        return say(room.resume(session, person) ? 'Resumed.' : 'It is not paused.');
      case NOTE_BUTTON: {
        if (!text) return say('Type a note first.');
        if (config.steerUsers && !config.steerUsers.has(person.login.toLowerCase())) {
          return say('You are not on the list of people who may send notes.');
        }
        if (session.endedAt !== undefined || (target && target.endedAt !== undefined)) {
          return say('It has already finished.');
        }
        return say(
          room.queueSteer(session, target, person, text)
            ? 'Sent. The agent reads it after its current step.'
            : 'Too many notes are waiting; try again in a moment.',
        );
      }
      default:
        return say('That button no longer does anything.');
    }
  }
  const say = (content: string): InteractionAnswer => ({
    type: 'message',
    content,
    ephemeral: true,
  });

  async function syncGateway(): Promise<void> {
    const wanted = room.live().length > 0;
    if (wanted && !release && !acquiring) {
      acquiring = true;
      try {
        release = await client.holdGateway();
        await watchSteer();
      } catch (error) {
        warn(`gateway: ${error instanceof Error ? error.message : 'error'}`);
      } finally {
        acquiring = false;
      }
    } else if (!wanted && release) {
      unwatch?.();
      removeListener?.();
      unwatch = removeListener = undefined;
      release();
      release = undefined;
    }
  }

  // -- steering: messages in the steer channel ---------------------------------------------------

  async function watchSteer(): Promise<void> {
    if (!config.steerChannel || unwatch) return;
    steerId ??= await resolver.resolve(config.steerChannel, ['text']);
    const channelId = steerId;
    if (lastSteerId === '0') {
      lastSteerId = (await client.getMessages(channelId, { limit: 1 })).messages.at(-1)?.id ?? '0';
    }
    const link = client.gateway;
    removeListener = link.addListener({
      channelId,
      onMessage: (message) => onSteerMessage(message),
      onGap: () => {
        client.getMessages(channelId, { limit: 30 }).then(
          (page) => page.messages.forEach((message) => onSteerMessage(message)),
          (error: unknown) => warn(`steer catch-up: ${String(error)}`),
        );
      },
      onFatal: (code) => warn(`steer channel: ${code}`),
    });
    unwatch = link.watch(channelId, lastSteerId).unwatch;
  }

  function onSteerMessage(message: Message): void {
    if (BigInt(message.id) <= BigInt(lastSteerId) || seenSteer.has(message.id)) return;
    seenSteer.add(message.id);
    if (seenSteer.size > 500) seenSteer.delete(seenSteer.values().next().value as string);
    lastSteerId = message.id;
    if (message.author.isBot || message.deleted || message.webhookId) return;
    if (config.steerUsers && !config.steerUsers.has(message.author.login.toLowerCase())) return;
    const from: Person = {
      id: message.author.id,
      login: message.author.login,
      displayName: message.author.displayName,
    };
    const mention = `<@${client.botId}>`;
    const mentioned = message.content.includes(mention);
    const live = room.live();
    let session: Session | undefined;
    let agent: Agent | undefined;
    let text = message.content.replaceAll(mention, '').trim();
    if (message.replyTo) {
      session = live.find((candidate) => candidate.statusMessageId === message.replyTo?.id);
    }
    if (!session && mentioned) {
      const first = text.split(/\s+/)[0]?.toLowerCase().replace(/^#/, '') ?? '';
      for (const candidate of live) {
        if (first === candidate.short) {
          session = candidate;
          text = text.slice(first.length + (text.startsWith('#') ? 1 : 0)).trim();
          break;
        }
        const match = [...candidate.agents.values()].find((a) => a.short === first);
        if (match) {
          session = candidate;
          agent = match;
          text = text.slice(first.length + (text.startsWith('#') ? 1 : 0)).trim();
          break;
        }
      }
      if (!session && live.length === 1) session = live[0];
      if (!session) {
        const which = live.map((candidate) => `\`${candidate.short}\` (${candidate.folder})`);
        void client
          .sendMessage(message.channelId, {
            content: defuseMassMentions(
              which.length > 0
                ? `Which session? Start your note with an id: ${which.join(', ')}.`
                : 'No Claude Code session is running right now.',
            ),
            replyToId: message.id,
          })
          .catch(() => undefined);
        return;
      }
    }
    if (!session || text === '') return;
    if (agent && agent.endedAt !== undefined) agent = undefined;
    const queued = room.queueSteer(session, agent, from, text);
    const target = agent ? `subagent '${agent.label}'` : `session \`${session.short}\``;
    void client
      .sendMessage(message.channelId, {
        content: defuseMassMentions(
          queued
            ? `Noted. It reaches ${target} with its next tool result.`
            : `Too many notes are waiting for ${target}; try again in a moment.`,
        ),
        replyToId: message.id,
      })
      .catch(() => warn('could not acknowledge a steering message'));
  }

  async function postStatusMessage(session: Session): Promise<void> {
    if (!config.steerChannel) return;
    try {
      steerId ??= await resolver.resolve(config.steerChannel, ['text']);
      const posted = await client.sendMessage(steerId, {
        content: defuseMassMentions(
          `**Claude Code** in \`${session.folder.replaceAll('`', '') || 'a folder'}\` · session \`${session.short}\`\nReply to this message, or mention me and start with \`${session.short}\`, to send the agent a note. It arrives with its next tool result and is marked as coming from chat.`,
        ),
      });
      session.statusMessageId = posted.id;
    } catch (error) {
      warn(`steer status message: ${error instanceof Error ? error.message : 'error'}`);
    }
  }

  // -- events -----------------------------------------------------------------------------------

  async function notify(session: Session, text: string): Promise<void> {
    if (!config.notifyChannel) return;
    try {
      notifyId ??= await resolver.resolve(config.notifyChannel, ['text']);
      await client.sendMessage(notifyId, {
        content: defuseMassMentions(
          `**Claude Code needs your input** · \`${session.folder.replaceAll('`', '') || 'session'}\` \`${session.short}\`\n${redact(clip(text, 600)).text}`,
        ).replaceAll('<@', '<​@'),
      });
    } catch (error) {
      warn(`notification: ${error instanceof Error ? error.message : 'error'}`);
    }
  }

  function whoLabel(session: Session, agent: Agent | undefined): string {
    return agent ? `Subagent '${agent.label}'` : `Claude Code (${session.folder || 'session'})`;
  }

  /** Asks people on the card, and in the approval channel if there is one. */
  async function decide(
    event: ControlEvent,
    session: Session,
    agent: Agent | undefined,
    options: { announce: (waitMs: number) => void; gone: AbortSignal; alsoInTerminal: boolean },
  ): Promise<ApprovalResult> {
    if (config.approvalChannel) {
      approvalId ??= await resolver.resolve(config.approvalChannel, ['text']);
    }
    const timeoutMs = config.approval.approvalSeconds * 1000;
    options.announce(timeoutMs);
    const label = whoLabel(session, agent);
    const raw = subjectOf(event as HookInput);
    const subject = redact(oneLine(raw));
    const shown = redact(raw);
    const detailLines = [
      `Asked by: ${label}${agent ? ` (\`${cleanName(agent.type)}\`)` : ''} · folder \`${(session.folder || '?').replaceAll('`', '')}\` · session \`${session.short}\``,
      '```',
      clip(shown.text.replaceAll('```', "'''"), 1200),
      '```',
    ];
    if (subject.changed) detailLines.push('Parts that looked like secrets are hidden.');

    const withdrawn = new AbortController();
    let shownOnCard: PendingRequest | undefined;
    session.approvals += 1;
    if (agent) agent.approvals += 1;
    room.onChange(session, agent);
    try {
      return await approvals.request(
        {
          ...(config.approvalChannel && { channelId: approvalId }),
          title: clip(`${label} wants to run: ${clip(subject.text, 110)}`, 200),
          details: defuseMassMentions(detailLines.join('\n')).replaceAll('<@', '<\u200b@'),
          risk: config.approval.risk,
          timeoutMs,
          requiredPermission: config.approval.permission,
          signal: AbortSignal.any([session.abort.signal, withdrawn.signal, options.gone]),
        },
        {
          waiting: (answer) => {
            shownOnCard = {
              // Not a counter: a click meant for one request must never land on a later one.
              id: randomBytes(5).toString('hex'),
              title: describeWish(event.tool_name, event.tool_input, session.cwd),
              command: isShell(event.tool_name) ? shown.text : undefined,
              hidden: shown.changed,
              agent,
              at: now(),
              call: callOf(event),
              decide: answer,
              withdraw: () => withdrawn.abort(),
              alsoInTerminal: options.alsoInTerminal,
            };
            session.requests.push(shownOnCard);
            room.onChange(session, agent);
          },
        },
      );
    } finally {
      session.requests = session.requests.filter((request) => request !== shownOnCard);
      session.approvals -= 1;
      if (agent) agent.approvals -= 1;
      room.onChange(session, agent);
    }
  }

  function logDecision(event: ControlEvent, session: Session, result: ApprovalResult): void {
    const what = describeDoing(event.tool_name, event.tool_input, session.cwd);
    const who = result.by ? cleanName(result.by.displayName) : undefined;
    const line = {
      approved: `${who ?? 'Someone'} approved: ${what}`,
      denied: `${who ?? 'Someone'} denied: ${what}`,
      timeout: `Nobody answered: ${what}`,
      cancelled: `No longer asked: ${what}`,
    }[result.decision];
    room.note(session, line);
  }

  const personName = (result: ApprovalResult) =>
    result.by ? `${result.by.displayName} (@${result.by.login})` : 'someone';

  async function askApproval(
    event: ControlEvent,
    session: Session,
    agent: Agent | undefined,
    announce: (waitMs: number) => void,
    gone: AbortSignal,
  ): Promise<{ output?: string }> {
    const result = await decide(event, session, agent, { announce, gone, alsoInTerminal: false });
    logDecision(event, session, result);
    const who = personName(result);
    if (result.decision === 'approved') {
      return out(permission('allow', `Approved in Harmony by ${who}.`));
    }
    if (result.decision === 'denied') {
      return out(permission('deny', `Denied in Harmony by ${who}.`));
    }
    if (result.decision === 'cancelled') {
      const stop = session.stopped ?? agent?.stopped;
      return out(
        permission(
          'deny',
          stop
            ? room.stopReason(stop.by, session.stopped ? 'session' : 'subagent')
            : 'The approval was cancelled.',
        ),
      );
    }
    return out(
      permission(
        config.approval.onTimeout,
        `No decision in Harmony within ${String(config.approval.approvalSeconds)}s${config.approval.onTimeout === 'ask' ? '; asking in the terminal.' : '; denied.'}`,
      ),
    );
  }

  /**
   * Claude Code is about to ask in the terminal. The card asks the same thing; with no answer from
   * Harmony the hook says nothing and the terminal's own question stands.
   */
  async function answerTerminalQuestion(
    event: ControlEvent,
    session: Session,
    agent: Agent | undefined,
    announce: (waitMs: number) => void,
    gone: AbortSignal,
  ): Promise<{ output?: string }> {
    const onlyThere = event.tool_name && TERMINAL_ONLY[event.tool_name];
    if (onlyThere) {
      room.ask(session, onlyThere);
      return {};
    }
    if (!config.controls && !config.approvalChannel) return {};
    const result = await decide(event, session, agent, { announce, gone, alsoInTerminal: true });
    logDecision(event, session, result);
    const stop = session.stopped ?? agent?.stopped;
    if (result.decision === 'approved') return out(permissionRequestOutput({ behavior: 'allow' }));
    if (result.decision === 'denied') {
      return out(
        permissionRequestOutput({
          behavior: 'deny',
          message: `Denied in Harmony by ${personName(result)}.`,
        }),
      );
    }
    if (stop) {
      return out(
        permissionRequestOutput({
          behavior: 'deny',
          message: room.stopReason(stop.by, session.stopped ? 'session' : 'subagent'),
        }),
      );
    }
    return {};
  }

  function permission(decision: 'allow' | 'deny' | 'ask', reason: string): unknown {
    return JSON.parse(preToolUseOutput(decision, reason)) as unknown;
  }

  /** Events that show the terminal's question was answered there take it off the card. */
  function settleInTerminal(event: ControlEvent, session: Session, agent: Agent | undefined): void {
    const over = ['Stop', 'SubagentStop', 'UserPromptSubmit'].includes(event.hook_event_name);
    if (!over && event.hook_event_name !== 'PostToolUse') return;
    const call = callOf(event);
    room.withdraw(
      session,
      (request) =>
        request.alsoInTerminal && request.agent === agent && (over || request.call === call),
    );
  }

  async function handle(
    event: ControlEvent,
    announce: (waitMs: number) => void = () => undefined,
    gone: AbortSignal = new AbortController().signal,
  ): Promise<{ output?: string }> {
    const isNew = !room.sessions.has(event.session_id);
    const { session, agent } = room.ingest(event);
    if (isNew) void postStatusMessage(session);
    settleInTerminal(event, session, agent);
    switch (event.hook_event_name) {
      case 'PreToolUse': {
        for (;;) {
          const gate = room.gate(session, agent);
          if (gate.type === 'deny') return out(permission('deny', gate.reason));
          if (gate.type === 'allow') break;
          announce(config.pauseWaitMs);
          const resumed = await room.waitWhilePaused(session, config.pauseWaitMs);
          if (!resumed) {
            return out(
              permission(
                'deny',
                `This session is paused from Harmony by ${cleanName(gate.by.displayName)}. Do not retry now; tell the user you are waiting to be resumed.`,
              ),
            );
          }
        }
        const pattern = config.approval.approvalPattern;
        if (
          pattern &&
          (config.approvalChannel || config.controls) &&
          needsApproval(pattern, event as HookInput)
        ) {
          const decision = await askApproval(event, session, agent, announce, gone);
          // A denied or stopped call does not count as work done.
          if (!decision.output?.includes('"deny"')) room.toolStarted(session, agent, event);
          return decision;
        }
        room.toolStarted(session, agent, event);
        return {};
      }
      case 'PermissionRequest':
        return answerTerminalQuestion(event, session, agent, announce, gone);
      case 'PostToolUse': {
        const text = room.takeSteer(session, agent);
        return text ? additionalContext('PostToolUse', text) : {};
      }
      case 'UserPromptSubmit': {
        const text = room.takeSteer(session, undefined);
        return text ? additionalContext('UserPromptSubmit', text) : {};
      }
      case 'Stop': {
        // Notes that arrived while the agent was finishing: one more round, once per Stop.
        if (agent || event.stop_hook_active || session.stopped) return {};
        const text = room.takeSteer(session, undefined);
        return text ? additionalContext('Stop', text) : {};
      }
      case 'Notification':
        if (event.notification_type !== 'auth_success' && event.message) {
          void notify(session, event.message);
        }
        return {};
      case 'SessionEnd':
        if (session.statusMessageId && steerId) {
          void client
            .editMessage(
              session.statusMessageId,
              `Claude Code session \`${session.short}\` ended.`,
              {
                clearComponents: true,
              },
            )
            .catch(() => undefined);
        }
        return {};
      default:
        return {};
    }
  }

  // -- the unix socket ----------------------------------------------------------------------------

  let lastActivity = now();
  let server: net.Server | undefined;
  let resolveClosed: () => void = () => undefined;
  const closed = new Promise<void>((resolve) => {
    resolveClosed = resolve;
  });

  const isEvent = (value: unknown): value is ControlEvent =>
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ControlEvent).session_id === 'string' &&
    typeof (value as ControlEvent).hook_event_name === 'string';

  async function serve(socket: net.Socket, request: AgentdRequest): Promise<void> {
    const write = (reply: AgentdReply) => {
      if (!socket.destroyed) socket.write(`${JSON.stringify(reply)}\n`);
    };
    lastActivity = now();
    try {
      if (request.op === 'ping') return write({ ok: true });
      if (request.op === 'status') {
        return write({
          ok: true,
          status: [...room.sessions.values()].map((session) => ({
            session: session.short,
            status: sessionStatus(session),
            agents: session.agents.size,
          })),
        });
      }
      if (request.op === 'shutdown') {
        write({ ok: true });
        setImmediate(() => void close());
        return;
      }
      if (request.op === 'event' && isEvent(request.event)) {
        // Claude Code ends the hook when the question is settled elsewhere; its socket closes then.
        const gone = new AbortController();
        socket.once('close', () => gone.abort());
        const { output } = await handle(
          request.event,
          (waitMs) => write({ ack: true, waitMs }),
          gone.signal,
        );
        return write({ ok: true, ...(output && { output }) });
      }
      write({ ok: false, error: 'bad_request' });
    } catch (error) {
      warn(`event failed: ${error instanceof Error ? error.message : 'error'}`);
      write({ ok: false, error: 'internal' });
    } finally {
      socket.end();
    }
  }

  if (!deps.noSocket) {
    try {
      // A stale socket file from a dead daemon is replaced; a live one was ruled out by the pidfile.
      if (socketIsFile) rmSync(config.paths.socket, { force: true });
      server = net.createServer((socket) => {
        let buffer = '';
        let handled = false;
        socket.setEncoding('utf8');
        socket.setTimeout(5000, () => socket.destroy());
        socket.on('error', () => undefined);
        socket.on('data', (chunk: string) => {
          if (handled) return;
          buffer += chunk;
          if (buffer.length > 256 * 1024) return socket.destroy();
          const newline = buffer.indexOf('\n');
          if (newline < 0) return;
          handled = true;
          socket.setTimeout(0);
          let request: AgentdRequest;
          try {
            request = JSON.parse(buffer.slice(0, newline)) as AgentdRequest;
          } catch {
            socket.end(`${JSON.stringify({ ok: false, error: 'bad_json' })}\n`);
            return;
          }
          void serve(socket, request);
        });
      });
      const previous = process.umask(0o177);
      try {
        await new Promise<void>((resolve, reject) => {
          server?.once('error', reject);
          server?.listen(config.paths.socket, resolve);
        });
      } finally {
        process.umask(previous);
      }
      if (socketIsFile) chmodSync(config.paths.socket, 0o600);
    } catch (error) {
      rmSync(config.paths.pid, { force: true });
      if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') throw new AlreadyRunning();
      throw error;
    }
  }

  const tick = setInterval(() => {
    room.expireStale(config.staleMs);
    void syncGateway();
    if (room.live().length === 0 && now() - lastActivity > config.idleMs) void close();
  }, config.tickMs);
  tick.unref();
  // A write the server missed (a restart, a rate limit) is repaired by the next of these.
  const heartbeat = setInterval(() => {
    for (const session of room.live()) void publish(session);
  }, 30_000);
  heartbeat.unref();

  let closing: Promise<void> | undefined;
  async function close(): Promise<void> {
    closing ??= (async () => {
      clearInterval(tick);
      clearInterval(heartbeat);
      room.onChange = () => undefined;
      await sync.flush().catch(() => undefined);
      sync.close();
      unwatch?.();
      removeListener?.();
      release?.();
      release = undefined;
      client.closeGateway();
      await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
      if (!deps.noSocket) {
        if (socketIsFile) rmSync(config.paths.socket, { force: true });
        rmSync(config.paths.pid, { force: true });
      }
      resolveClosed();
    })();
    return closing;
  }

  return { room, sync, config, handle, closed, close, log };
}

/** Asks a running daemon to exit (used by tests and `harmony-agentd stop`). */
export async function stopDaemon(socket: string): Promise<boolean> {
  const { reply } = await callDaemon(socket, { v: 1, op: 'shutdown' });
  return reply?.ok === true;
}
