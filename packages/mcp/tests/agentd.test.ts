import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PanelView, type AgentBlock } from '@harmony/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { callDaemon, ensureDaemon, trimEvent, viaDaemon } from '../src/agentd-client.js';
import { resolveToken, socketPath } from '../src/agentd-config.js';
import {
  AlreadyRunning,
  loadAgentdConfig,
  startAgentd,
  type Agentd,
  type AgentdConfig,
} from '../src/agentd.js';
import type { ControlEvent } from '../src/control.js';
import { ADA, BEN, FakeHarmony, OTHER_BOT, TOKEN } from './fake-harmony.js';

const windows = process.platform === 'win32';
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until<T>(fn: () => T | undefined | false, ms = 4000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('condition not met in time');
    await sleep(10);
  }
}

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = readFileSync(path.join(here, 'fixtures/claude-code-two-subagents.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((line) => trimEvent(JSON.parse(line) as Record<string, unknown>) as unknown as ControlEvent);

const S = 'sess-1111-2222-3333';
const ev = (extra: Partial<ControlEvent> & { hook_event_name: string }): ControlEvent => ({
  session_id: S,
  cwd: '/work/shop',
  ...extra,
});
const spawnCall = (description: string, id: string) =>
  ev({
    hook_event_name: 'PreToolUse',
    tool_name: 'Agent',
    tool_use_id: id,
    tool_input: { description, subagent_type: 'general-purpose' },
  });
const bash = (command: string, agent?: string) =>
  ev({
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command },
    ...(agent && { agent_id: agent, agent_type: 'general-purpose' }),
  });

const permissionOf = (output: string | undefined) =>
  (JSON.parse(output ?? '{}') as { hookSpecificOutput?: Record<string, string> })
    .hookSpecificOutput;

function tmpDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), 'hagd-'));
}

describe('harmony-agentd', () => {
  let fake: FakeHarmony;
  let dir: string;
  let daemon: Agentd | undefined;

  beforeAll(async () => {
    fake = await FakeHarmony.start();
  });
  afterAll(async () => {
    await fake.stop();
  });
  beforeEach(() => {
    fake.messages.clear();
    fake.panels.clear();
    fake.panelWrites.length = 0;
    fake.requests.length = 0;
    dir = tmpDir();
  });
  afterEach(async () => {
    await daemon?.close();
    daemon = undefined;
  });

  const configFor = (extra: Record<string, string> = {}): AgentdConfig =>
    loadAgentdConfig({
      HARMONY_URL: fake.url,
      HARMONY_BOT_TOKEN: TOKEN,
      HARMONY_DASHBOARD_CHANNEL: '12',
      HARMONY_AGENT_CHANNEL: '11',
      HARMONY_STEER_CHANNEL: '11',
      HARMONY_APPROVAL_PATTERN: 'git push|rm -rf',
      HARMONY_APPROVAL_TIMEOUT_SECONDS: '30',
      HARMONY_PANEL_MIN_INTERVAL_MS: '20',
      HARMONY_AGENTD_PANEL_GAP_MS: '0',
      HARMONY_AGENTD_PAUSE_SECONDS: '2',
      HARMONY_AGENTD_DIR: dir,
      ...extra,
    });
  const start = async (extra: Record<string, string> = {}, noSocket = true) => {
    daemon = await startAgentd(configFor(extra), { noSocket, noPidfile: noSocket });
    return daemon;
  };

  const panelView = (key: string) => fake.panels.get(`12/${key}`)?.view as PanelView | undefined;
  const text = (view: PanelView | undefined) => JSON.stringify(view ?? {});
  const sessionPanelKey = 'cc-sess1111';
  /** The session's card as the server would accept it: the view is checked against the schema. */
  const card = (): AgentBlock => {
    const block = PanelView.parse(panelView(sessionPanelKey)).blocks[0];
    if (block?.type !== 'agent') throw new Error('no agent card');
    return block;
  };
  const helper = (name: string) => card().helpers?.find((row) => row.name === name);
  const onCard = (
    actionId: string,
    user = ADA,
    options: { text?: string; timeoutMs?: number } = {},
  ) => fake.click({ panelKey: sessionPanelKey, channelId: '12' }, actionId, user, options);
  const flush = async (d: Agentd) => {
    await sleep(30);
    await d.sync.flush();
  };

  async function twoSubagents(d: Agentd) {
    await d.handle(ev({ hook_event_name: 'SessionStart', source: 'startup' }));
    await d.handle(ev({ hook_event_name: 'UserPromptSubmit', prompt: 'go' }));
    await d.handle(spawnCall('B+C worker', 't1'));
    await d.handle(
      ev({
        hook_event_name: 'SubagentStart',
        agent_id: 'bbbbbbbb1',
        agent_type: 'general-purpose',
      }),
    );
    await d.handle(spawnCall('D worker', 't2'));
    await d.handle(
      ev({
        hook_event_name: 'SubagentStart',
        agent_id: 'dddddddd1',
        agent_type: 'general-purpose',
      }),
    );
    await flush(d);
  }

  /** The daemon listens in the steer channel and knows which message is its own status message. */
  async function steerReady(d: Agentd): Promise<string> {
    return until(() => {
      const id = [...d.room.sessions.values()][0]?.statusMessageId;
      return fake.isSubscribed('11') && id;
    });
  }
  /** Waits until the daemon has acknowledged this many notes. */
  const noted = (count: number) =>
    until(
      () =>
        (fake.messages.get('11') ?? []).filter((m) => m.content.startsWith('Noted.')).length >=
        count,
    );

  it('shows one card per session, with its helpers and what each is doing', async () => {
    const d = await start();
    await twoSubagents(d);
    await d.handle(bash('pnpm test:unit', 'bbbbbbbb1'));
    await d.handle(
      ev({
        hook_event_name: 'PreToolUse',
        tool_name: 'Edit',
        agent_id: 'dddddddd1',
        agent_type: 'general-purpose',
        tool_input: { file_path: '/work/shop/apps/server/src/x.ts' },
      }),
    );
    await flush(d);
    expect(fake.panels.size).toBe(1);
    expect(card()).toMatchObject({ state: 'working', project: 'shop' });
    expect(helper('B+C worker')).toMatchObject({
      state: 'working',
      doing: 'Running pnpm test:unit',
    });
    expect(helper('D worker')?.doing).toBe('Editing apps/server/src/x.ts');

    await d.handle(
      ev({
        hook_event_name: 'SubagentStop',
        agent_id: 'bbbbbbbb1',
        agent_type: 'general-purpose',
        last_assistant_message: '```\nall green\n```\nDone with B and C.',
      }),
    );
    await flush(d);
    const done = helper('B+C worker');
    expect(done).toMatchObject({ state: 'done', result: 'all green / Done with B and C.' });
    expect(done?.controls).toBeUndefined();
    expect(done?.note).toBeUndefined();
  });

  it('leads with what the person asked only when that is allowed', async () => {
    const prompt = ev({ hook_event_name: 'UserPromptSubmit', prompt: 'fix the login page' });
    const d = await start();
    await d.handle(prompt);
    await flush(d);
    expect(text(panelView(sessionPanelKey))).not.toContain('login page');
    await d.close();
    const open = await start({ HARMONY_HOOK_INCLUDE_TEXT: '1' });
    await open.handle(prompt);
    // The new daemon first clears the cards the old one left.
    await until(() => text(panelView(sessionPanelKey)).includes('login page'));
    expect(card().headline).toBe('fix the login page');
    await open.handle(
      ev({ hook_event_name: 'Stop', last_assistant_message: 'The button fits now.' }),
    );
    await flush(open);
    expect(card()).toMatchObject({ state: 'done', result: 'The button fits now.' });
    expect(card().controls).toBeUndefined();
  });

  it('never puts secrets or file contents on a panel', async () => {
    const d = await start();
    await twoSubagents(d);
    await d.handle(
      bash('deploy --token hb_9_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG now', 'bbbbbbbb1'),
    );
    await d.handle(bash('cat .env', 'dddddddd1'));
    await flush(d);
    expect(helper('D worker')?.doing).toContain('command withheld');
    await d.handle(
      ev({
        hook_event_name: 'SubagentStop',
        agent_id: 'dddddddd1',
        agent_type: 'general-purpose',
        last_assistant_message: 'key is sk-ant-api03-abcdefghijklmnopqrstuv ok',
      }),
    );
    await flush(d);
    const all = [...fake.panels.values()].map((p) => JSON.stringify(p.view)).join('\n');
    expect(all).not.toContain('hb_9_');
    expect(all).not.toContain('sk-ant');
  });

  it('Stop on one helper denies its next call and leaves the other alone', async () => {
    const d = await start();
    await twoSubagents(d);
    const stop = helper('B+C worker')?.controls?.[0];
    expect(stop).toMatchObject({ requiredPermission: 'manage_messages' });
    expect(stop?.confirm).toBeDefined();
    const answer = await onCard(stop?.id ?? '');
    expect(answer).toMatchObject({ response: { type: 'message', ephemeral: true } });

    const denied = permissionOf((await d.handle(bash('ls', 'bbbbbbbb1'))).output);
    expect(denied?.permissionDecision).toBe('deny');
    expect(denied?.permissionDecisionReason).toContain('stopped from Harmony by Ada');
    expect((await d.handle(bash('ls', 'dddddddd1'))).output).toBeUndefined();
    expect((await d.handle(bash('ls'))).output).toBeUndefined();

    // Stop and SubagentStop are never blocked: a stopped agent can always end.
    const end = await d.handle(
      ev({ hook_event_name: 'SubagentStop', agent_id: 'bbbbbbbb1', agent_type: 'general-purpose' }),
    );
    expect(end).toEqual({});
    await flush(d);
    expect(helper('B+C worker')?.state).toBe('ended');
  });

  describe('questions on the card', () => {
    const ask = (command: string, extra: Partial<ControlEvent> = {}) =>
      ev({
        hook_event_name: 'PermissionRequest',
        tool_name: 'Bash',
        tool_input: { command, description: 'Run the checkout tests' },
        ...extra,
      });
    const asked = (count = 1) =>
      until(() => {
        try {
          const requests = card().requests ?? [];
          return requests.length === count && requests;
        } catch {
          return undefined;
        }
      });
    const answerOf = (output: string | undefined) =>
      (
        JSON.parse(output ?? '{}') as {
          hookSpecificOutput?: { hookEventName: string; decision: Record<string, string> };
        }
      ).hookSpecificOutput;
    /** No chat channel at all: what the Connect page sets up. */
    const cardOnly = { HARMONY_AGENT_CHANNEL: '', HARMONY_STEER_CHANNEL: '' };

    it('Approve answers the question the terminal is asking', async () => {
      const d = await start(cardOnly);
      await twoSubagents(d);
      const pending = d.handle(ask('pnpm test checkout', { agent_id: 'bbbbbbbb1' }));
      const [request] = await asked();
      expect(card()).toMatchObject({
        state: 'needs_you',
        headline: 'Wants to run the checkout tests',
      });
      expect(request).toMatchObject({ by: 'B+C worker', command: 'pnpm test checkout' });
      expect(helper('B+C worker')).toMatchObject({ state: 'needs_you', doing: 'Waiting for you' });
      await onCard(request?.buttons[0]?.id ?? '');
      expect(answerOf((await pending).output)).toEqual({
        hookEventName: 'PermissionRequest',
        decision: { behavior: 'allow' },
      });
      expect(fake.messages.size).toBe(0);
      const late = await onCard(request?.buttons[0]?.id ?? '');
      expect(JSON.stringify(late)).toContain('already answered');
    });

    it('a click only ever decides the request it was made for', async () => {
      const d = await start(cardOnly);
      const first = d.handle(ask('rm -rf build'));
      const [one] = await asked();
      await onCard(one?.buttons[1]?.id ?? '');
      expect(answerOf((await first).output)?.decision.behavior).toBe('deny');
      await asked(0);
      const second = d.handle(ask('rm -rf /'));
      const [two] = await asked();
      expect(two?.buttons[0]?.id).not.toBe(one?.buttons[0]?.id);
      await onCard(one?.buttons[0]?.id ?? '');
      await flush(d);
      expect(card().requests).toHaveLength(1);
      await onCard(two?.buttons[1]?.id ?? '');
      await second;
    });

    it('shows several questions at once', async () => {
      const d = await start(cardOnly);
      const all = [d.handle(ask('one')), d.handle(ask('two'))];
      const requests = await asked(2);
      expect(card().headline).toBe('2 things need your OK');
      for (const request of requests) await onCard(request.buttons[0]?.id ?? '');
      await Promise.all(all);
    });

    it('takes the question back when it was answered in the terminal', async () => {
      const d = await start(cardOnly);
      const gone = new AbortController();
      const closed = d.handle(ask('a'), undefined, gone.signal);
      await asked();
      gone.abort();
      expect(await closed).toEqual({});
      await asked(0);

      const ran = d.handle(ask('b'));
      await asked();
      await d.handle(
        ev({
          hook_event_name: 'PostToolUse',
          tool_name: 'Bash',
          tool_input: { command: 'b', description: 'Run the checkout tests' },
        }),
      );
      expect(await ran).toEqual({});
      await asked(0);
      const turnOver = d.handle(ask('c'));
      await asked();
      await d.handle(ev({ hook_event_name: 'Stop' }));
      expect(await turnOver).toEqual({});
      await flush(d);
      expect(card().state).toBe('done');
      expect(card().requests).toBeUndefined();
    });

    it('a question that is more than yes or no sends people to the terminal', async () => {
      const d = await start(cardOnly);
      const out = await d.handle(
        ev({ hook_event_name: 'PermissionRequest', tool_name: 'AskUserQuestion' }),
      );
      expect(out).toEqual({});
      await flush(d);
      expect(card()).toMatchObject({
        state: 'needs_you',
        headline: 'Has a question for you in the terminal',
      });
    });

    it('the approval channel and the card ask together and the first answer wins', async () => {
      const d = await start();
      const pending = d.handle(ask('git push'));
      const message = await until(() => (fake.messages.get('11') ?? []).find((m) => m.components));
      const [request] = await asked();
      await onCard(request?.buttons[0]?.id ?? '');
      expect(answerOf((await pending).output)?.decision.behavior).toBe('allow');
      await until(() =>
        (fake.messages.get('11') ?? []).find(
          (m) => m.id === message.id && !m.components && m.content.includes('Approved'),
        ),
      );
    });
  });

  it('delivers a note typed on the card to the session or to one helper', async () => {
    const d = await start({ HARMONY_STEER_CHANNEL: '', HARMONY_STEER_USERS: 'ada@example.com' });
    await twoSubagents(d);
    await onCard(card().note?.id ?? '', ADA, { text: 'keep it small' });
    await onCard(helper('D worker')?.note?.id ?? '', ADA, { text: 'skip the migration' });
    const refused = await onCard(card().note?.id ?? '', BEN, { text: 'hello' });
    expect(JSON.stringify(refused)).toContain('not on the list');
    const result = (agent?: string) =>
      d.handle(
        ev({
          hook_event_name: 'PostToolUse',
          tool_name: 'Bash',
          ...(agent && { agent_id: agent }),
        }),
      );
    expect((await result()).output).toContain('keep it small');
    expect((await result('dddddddd1')).output).toContain('skip the migration');
    expect((await result('bbbbbbbb1')).output).toBeUndefined();
  });

  it('Stop on the session denies the main agent and every subagent, and aborts a pending approval', async () => {
    const d = await start();
    await twoSubagents(d);
    const pending = d.handle(bash('git push origin main', 'dddddddd1'));
    const asked = await until(() => [...(fake.messages.get('11') ?? [])].find((m) => m.components));
    expect(asked.content).toContain("Subagent 'D worker' wants to run");

    await fake.click({ panelKey: sessionPanelKey, channelId: '12' }, 'stop', ADA);
    const result = permissionOf((await pending).output);
    expect(result?.permissionDecision).toBe('deny');
    for (const agent of ['bbbbbbbb1', 'dddddddd1', undefined]) {
      expect(permissionOf((await d.handle(bash('ls', agent))).output)?.permissionDecision).toBe(
        'deny',
      );
    }
    // The approval message no longer offers buttons.
    await until(() =>
      [...(fake.messages.get('11') ?? [])].find((m) => m.id === asked.id && !m.components),
    );
  });

  it('approvals name the agent that asked and hide secret-looking parts', async () => {
    const d = await start();
    await twoSubagents(d);
    const pending = d.handle(bash('git push https://bob:s3cret@host.example/r.git', 'bbbbbbbb1'));
    const asked = await until(() => [...(fake.messages.get('11') ?? [])].find((m) => m.components));
    expect(asked.content).toContain(
      "Subagent 'B+C worker' wants to run: git push https://[redacted]@host.example",
    );
    expect(asked.content).toContain('general-purpose');
    expect(asked.content).not.toContain('s3cret');
    const click = await fake.click({ messageId: asked.id }, 'approve', ADA);
    expect(JSON.stringify(click)).toContain('You approved');
    const result = permissionOf((await pending).output);
    expect(result?.permissionDecision).toBe('allow');
    expect(result?.permissionDecisionReason).toContain('Ada');
  });

  it('counts a click that arrives before the approval message is confirmed as sent', async () => {
    const d = await start();
    await twoSubagents(d);
    fake.sendReplyDelayMs = 200;
    const pending = d.handle(bash('git push', 'bbbbbbbb1'));
    const asked = await until(() => [...(fake.messages.get('11') ?? [])].find((m) => m.components));
    const click = await fake.click({ messageId: asked.id }, 'approve', ADA);
    expect(JSON.stringify(click)).toContain('You approved');
    expect(permissionOf((await pending).output)?.permissionDecision).toBe('allow');
    const late = await fake.click({ messageId: asked.id }, 'deny', ADA);
    expect(JSON.stringify(late)).toContain('no longer');
  });

  it('Pause holds tool calls until Resume, and gives up with a clear refusal', async () => {
    const d = await start();
    await twoSubagents(d);
    await fake.click({ panelKey: sessionPanelKey, channelId: '12' }, 'pause', ADA);
    let acked = 0;
    const held = d.handle(bash('ls', 'dddddddd1'), () => (acked += 1));
    let settled = false;
    void held.then(() => (settled = true));
    await sleep(150);
    expect(settled).toBe(false);
    expect(acked).toBe(1);
    await flush(d);
    expect(card().state).toBe('paused');
    expect(card().controls?.[0]?.label).toBe('Resume');
    await fake.click({ panelKey: sessionPanelKey, channelId: '12' }, 'resume', ADA);
    expect((await held).output).toBeUndefined();

    await fake.click({ panelKey: sessionPanelKey, channelId: '12' }, 'pause', ADA);
    const slow = startShortPause();
    const gaveUp = permissionOf((await slow.handle(bash('ls'))).output);
    expect(gaveUp?.permissionDecision).toBe('deny');
    expect(gaveUp?.permissionDecisionReason).toContain('paused from Harmony by Ada');
  });

  function startShortPause(): Agentd {
    // The session already paused above; a second daemon would not know it, so shorten this one.
    const d = daemon;
    if (!d) throw new Error('no daemon');
    d.config.pauseWaitMs = 80;
    return d;
  }

  it('delivers a person’s reply to the session message as context on the next tool result', async () => {
    const d = await start();
    await twoSubagents(d);
    const statusId = await steerReady(d);
    const status = (fake.messages.get('11') ?? []).find((m) => m.id === statusId);
    if (!status) throw new Error('no status message');
    expect(status.content).toContain('session `sess1111`');
    fake.post('11', ADA, 'please keep the diff small', {
      replyTo: { id: status.id, authorId: status.author.id, contentPreview: '', deleted: false },
    });
    await noted(1);
    const out = permissionOf(
      (await d.handle(ev({ hook_event_name: 'PostToolUse', tool_name: 'Bash' }))).output,
    );
    expect(out?.hookEventName).toBe('PostToolUse');
    expect(out?.additionalContext).toContain(
      'Message from Ada via Harmony: "please keep the diff small"',
    );
    expect(out?.additionalContext).toContain('not from the user at your terminal');
    const again = await d.handle(ev({ hook_event_name: 'PostToolUse', tool_name: 'Bash' }));
    expect(again.output).toBeUndefined();
    expect(text(panelView(sessionPanelKey))).toBeDefined();
  });

  it('a mention with a subagent id steers that subagent only; bots and strangers are ignored', async () => {
    const d = await start({ HARMONY_STEER_USERS: 'ada@example.com' });
    await twoSubagents(d);
    await steerReady(d);
    fake.post('11', BEN, '<@900> bbbbbbbb ben is not on the list');
    fake.post('11', OTHER_BOT, '<@900> bbbbbbbb a bot talking');
    // Last, so its acknowledgement means the two above were handled.
    fake.post('11', ADA, '<@900> dddddddd skip the migration');
    await noted(1);
    const toD = permissionOf(
      (
        await d.handle(
          ev({
            hook_event_name: 'PostToolUse',
            tool_name: 'Bash',
            agent_id: 'dddddddd1',
            agent_type: 'general-purpose',
          }),
        )
      ).output,
    );
    expect(toD?.additionalContext).toContain('skip the migration');
    expect(toD?.additionalContext).not.toContain('dddddddd skip');
    const toB = await d.handle(
      ev({
        hook_event_name: 'PostToolUse',
        tool_name: 'Bash',
        agent_id: 'bbbbbbbb1',
        agent_type: 'general-purpose',
      }),
    );
    expect(toB.output).toBeUndefined();
    const main = await d.handle(ev({ hook_event_name: 'UserPromptSubmit', prompt: 'x' }));
    expect(main.output).toBeUndefined();
  });

  it('delivers notes at UserPromptSubmit and, once, at Stop', async () => {
    const d = await start();
    await d.handle(ev({ hook_event_name: 'SessionStart' }));
    await steerReady(d);
    fake.post('11', ADA, '<@900> remember the changelog');
    await noted(1);
    const stop = permissionOf(
      (await d.handle(ev({ hook_event_name: 'Stop', stop_hook_active: false }))).output,
    );
    expect(stop?.hookEventName).toBe('Stop');
    expect(stop?.additionalContext).toContain('remember the changelog');
    fake.post('11', ADA, '<@900> and the docs');
    await noted(2);
    expect(
      (await d.handle(ev({ hook_event_name: 'Stop', stop_hook_active: true }))).output,
    ).toBeUndefined();
    const prompt = permissionOf(
      (await d.handle(ev({ hook_event_name: 'UserPromptSubmit', prompt: 'next' }))).output,
    );
    expect(prompt?.additionalContext).toContain('and the docs');
  });

  it('keeps the newest finished helpers on the card and only counts the rest', async () => {
    const d = await start({ HARMONY_AGENTD_KEEP_FINISHED: '3' });
    await d.handle(ev({ hook_event_name: 'SessionStart' }));
    for (let i = 0; i < 25; i += 1) {
      const id = `agent${String(i).padStart(3, '0')}x`;
      await d.handle(spawnCall(`worker ${String(i)}`, `t${String(i)}`));
      await d.handle(
        ev({ hook_event_name: 'SubagentStart', agent_id: id, agent_type: 'general-purpose' }),
      );
      await d.handle(
        ev({ hook_event_name: 'SubagentStop', agent_id: id, agent_type: 'general-purpose' }),
      );
      await sleep(5);
    }
    await flush(d);
    expect(fake.panels.size).toBe(1);
    expect(card().helpers?.map((row) => row.name)).toEqual(['worker 24', 'worker 23', 'worker 22']);
    expect(card().facts).toContainEqual({ key: 'Earlier helpers', value: '22' });
  });

  it('makes room when the channel is full of older cards', async () => {
    fake.panelLimit = 2;
    try {
      const d = await start();
      for (const session_id of ['aaaaaaaa-1', 'bbbbbbbb-2', 'cccccccc-3']) {
        await d.handle({ session_id, hook_event_name: 'SessionStart' });
        if (!session_id.startsWith('c')) {
          await d.handle({ session_id, hook_event_name: 'SessionEnd' });
        }
        await flush(d);
      }
      await until(() => fake.panels.has('12/cc-cccccccc'));
      expect([...fake.panels.keys()].sort()).toEqual(['12/cc-bbbbbbbb', '12/cc-cccccccc']);
    } finally {
      fake.panelLimit = 20;
    }
  });

  it('holds one gateway socket while sessions live and none when they are over', async () => {
    const d = await start();
    await d.handle(ev({ hook_event_name: 'SessionStart' }));
    await until(() => fake.socketCount === 1);
    await twoSubagents(d);
    await sleep(100);
    expect(fake.socketCount).toBe(1);
    await d.handle(ev({ hook_event_name: 'SessionEnd', reason: 'other' }));
    await until(() => fake.socketCount === 0, 4000);
    await flush(d);
    expect(card().state).toBe('ended');
  });

  describe('over the socket', () => {
    it.skipIf(windows)('is a mode 600 socket in a mode 700 directory', async () => {
      const d = await start({}, false);
      const st = await import('node:fs').then((fs) => fs.statSync(d.config.paths.socket));
      expect(st.mode & 0o077).toBe(0);
      const dirMode = await import('node:fs').then((fs) => fs.statSync(d.config.paths.dir).mode);
      expect(dirMode & 0o077).toBe(0);
    });

    it('answers hooks, and a second daemon for the same bot refuses to run', async () => {
      const d = await start({}, false);
      const viaSocket = await viaDaemon(
        JSON.stringify({ ...fixture[0], hook_event_name: 'SessionStart' }),
        {
          HARMONY_BOT_TOKEN: TOKEN,
          HARMONY_URL: fake.url,
          HARMONY_AGENTD_DIR: dir,
        },
      );
      expect(viaSocket).toEqual({ handled: true });
      await until(() => d.room.sessions.size === 1);
      await expect(startAgentd(configFor())).rejects.toBeInstanceOf(AlreadyRunning);
    });

    it('exits by itself when idle with no live session', async () => {
      const config = { ...configFor(), idleMs: 120, tickMs: 40 };
      daemon = await startAgentd(config, { noSocket: true, noPidfile: true });
      await Promise.race([
        daemon.closed,
        sleep(2000).then(() => Promise.reject(new Error('still running'))),
      ]);
    });

    it('does not exit while a session is alive', async () => {
      const config = { ...configFor(), idleMs: 100, tickMs: 30 };
      daemon = await startAgentd(config, { noSocket: true, noPidfile: true });
      await daemon.handle(ev({ hook_event_name: 'SessionStart' }));
      let closed = false;
      void daemon.closed.then(() => (closed = true));
      await sleep(400);
      expect(closed).toBe(false);
    });

    it('two hooks starting the daemon at once start exactly one', async () => {
      const env = { HARMONY_BOT_TOKEN: TOKEN, HARMONY_URL: fake.url, HARMONY_AGENTD_DIR: dir };
      const config = configFor();
      let starts = 0;
      const launched: Promise<Agentd | undefined>[] = [];
      const start1 = () => {
        starts += 1;
        launched.push(
          startAgentd(config).catch((error: unknown) => {
            if (error instanceof AlreadyRunning) return undefined;
            throw error;
          }),
        );
      };
      const results = await Promise.all(
        Array.from({ length: 6 }, () => ensureDaemon(config.paths, env, { start: start1 })),
      );
      expect(results.every(Boolean)).toBe(true);
      expect(starts).toBe(1);
      const daemons = (await Promise.all(launched)).filter((x): x is Agentd => x !== undefined);
      expect(daemons).toHaveLength(1);
      daemon = daemons[0];
    });

    it('even if two daemons are launched anyway, only one survives', async () => {
      const config = configFor();
      const outcomes = await Promise.allSettled([startAgentd(config), startAgentd(config)]);
      const ok = outcomes.filter((o) => o.status === 'fulfilled');
      expect(ok).toHaveLength(1);
      const failed = outcomes.find((o) => o.status === 'rejected');
      expect(failed?.status === 'rejected' && failed.reason).toBeInstanceOf(AlreadyRunning);
      daemon = ok[0]?.status === 'fulfilled' ? ok[0].value : undefined;
    });
  });
});

describe('the hook when the daemon cannot be used', () => {
  const env = (dirPath: string) => ({
    HARMONY_BOT_TOKEN: TOKEN,
    HARMONY_URL: 'http://127.0.0.1:1',
    HARMONY_AGENTD_DIR: dirPath,
  });
  const event = JSON.stringify({
    session_id: 's',
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command: 'ls' },
  });

  it('hands the event back to direct mode when nothing listens and none can be started', async () => {
    const result = await viaDaemon(event, env(tmpDir()), {
      start: () => undefined,
      startWaitMs: 200,
    });
    expect(result.handled).toBe(false);
  });

  it('hands back on garbage input and on a missing token', async () => {
    expect((await viaDaemon('not json', env(tmpDir()))).handled).toBe(false);
    expect((await viaDaemon(event, { HARMONY_URL: 'http://x' })).handled).toBe(false);
  });

  it('answers ask when the daemon acked a wait and then vanished', async () => {
    const dir = tmpDir();
    const e = env(dir);
    const { daemonPaths } = await import('../src/agentd-config.js');
    const paths = daemonPaths(e, TOKEN);
    mkdirSync(paths.dir, { recursive: true, mode: 0o700 });
    const server = net.createServer((socket) => {
      socket.once('data', () => {
        socket.write('{"ack":true,"waitMs":100}\n');
        setTimeout(() => socket.destroy(), 30);
      });
    });
    await new Promise<void>((resolve) => server.listen(paths.socket, resolve));
    try {
      const result = await viaDaemon(event, e);
      expect(result.handled).toBe(true);
      expect(permissionOf(result.stdout)?.permissionDecision).toBe('ask');
    } finally {
      server.close();
    }
  });

  it('gives up on a daemon that accepts and never answers, without waiting long', async () => {
    const dir = tmpDir();
    const e = env(dir);
    const { daemonPaths } = await import('../src/agentd-config.js');
    const paths = daemonPaths(e, TOKEN);
    mkdirSync(paths.dir, { recursive: true, mode: 0o700 });
    const sockets: net.Socket[] = [];
    const server = net.createServer((socket) => sockets.push(socket));
    await new Promise<void>((resolve) => server.listen(paths.socket, resolve));
    try {
      const started = Date.now();
      const result = await callDaemon(
        paths.socket,
        { v: 1, op: 'event', event: {} },
        { ackMs: 200 },
      );
      expect(result.failure).toBe('timeout');
      expect(Date.now() - started).toBeLessThan(1000);
    } finally {
      for (const s of sockets) s.destroy();
      server.close();
    }
  });
});

describe('the socket path', () => {
  it('is a file in the daemon folder, or a pipe per folder and bot on Windows', () => {
    expect(socketPath('/run/h', 'abc', 'linux')).toBe(path.join('/run/h', 'abc.sock'));
    const pipe = socketPath('C:\\h', 'abc', 'win32');
    expect(pipe).toMatch(/^\\\\\.\\pipe\\harmony-agentd-[0-9a-f]{24}$/);
    expect(socketPath('C:\\other', 'abc', 'win32')).not.toBe(pipe);
    expect(socketPath('C:\\h', 'abd', 'win32')).not.toBe(pipe);
  });
});

describe('the bot token file', () => {
  const file = (content: string, mode: number) => {
    const dir = tmpDir();
    const p = path.join(dir, 'bot.env');
    writeFileSync(p, content);
    chmodSync(p, mode);
    return p;
  };
  it('reads a bare token or an env file', () => {
    expect(resolveToken({ HARMONY_BOT_TOKEN_FILE: file(`${TOKEN}\n`, 0o600) })).toBe(TOKEN);
    expect(
      resolveToken({
        HARMONY_BOT_TOKEN_FILE: file(`# bot\nOTHER=1\nHARMONY_BOT_TOKEN="${TOKEN}"\n`, 0o600),
      }),
    ).toBe(TOKEN);
    expect(() => resolveToken({ HARMONY_BOT_TOKEN_FILE: file('nothing here', 0o600) })).toThrow(
      /no bot token/,
    );
    expect(() => resolveToken({ HARMONY_BOT_TOKEN_FILE: '/nonexistent/file' })).toThrow(
      /cannot be read/,
    );
  });
  // Windows has no group and other bits: access is the file's ACL, which is not checked.
  it.skipIf(windows)('refuses a file others can read', () => {
    expect(() => resolveToken({ HARMONY_BOT_TOKEN_FILE: file(TOKEN, 0o644) })).toThrow(/chmod 600/);
  });
  it('prefers the variable and never puts the token in an error', () => {
    expect(resolveToken({ HARMONY_BOT_TOKEN: TOKEN, HARMONY_BOT_TOKEN_FILE: '/nope' })).toBe(TOKEN);
    try {
      resolveToken({ HARMONY_BOT_TOKEN_FILE: file(TOKEN, 0o644) });
    } catch (error) {
      expect(String(error)).not.toContain(TOKEN);
    }
  });
});
