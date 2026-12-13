import { describe, expect, it } from 'vitest';
import type { AgentBlock, Panel } from '@harmony/shared';
import { LOST_AFTER_MS, connectCommand, isLost, sortAgents, waitingCount } from './agents';
import { formatAge, formatAgo } from './time';

const NOW = Date.parse('2026-01-02T12:00:00.000Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const panel = (key: string, agent: Partial<AgentBlock>, updatedAgo = 1000): Panel => ({
  id: key,
  channelId: '1',
  botId: '2',
  key,
  version: 1,
  pinned: false,
  position: 0,
  createdAt: ago(updatedAgo),
  updatedAt: ago(updatedAgo),
  view: {
    blocks: [
      {
        type: 'agent',
        state: 'working',
        headline: key,
        project: 'shop',
        startedAt: ago(60_000),
        ...agent,
      },
    ],
  },
});
const request = (at: string) => ({ title: 'Wants to push', at, buttons: [] });
const keys = (entries: { panel: Panel }[]) => entries.map((entry) => entry.panel.key);

describe('sortAgents', () => {
  it('puts what waits longest first, then running agents newest first, then finished ones', () => {
    const sorted = sortAgents(
      [
        panel('old-run', { startedAt: ago(90_000) }),
        panel('new-run', { state: 'paused', startedAt: ago(10_000) }),
        panel('asked-now', { state: 'needs_you', requests: [request(ago(1000))] }),
        panel('asked-before', { state: 'needs_you', requests: [request(ago(50_000))] }),
        panel('done', { state: 'done' }, 5000),
        panel('ended', { state: 'ended' }, 2000),
      ],
      NOW,
    );
    expect(keys(sorted.needs_you)).toEqual(['asked-before', 'asked-now']);
    expect(keys(sorted.working)).toEqual(['new-run', 'old-run']);
    expect(keys(sorted.finished)).toEqual(['ended', 'done']);
  });

  it('stops asking for an answer once the agent has gone silent', () => {
    const silent = panel('silent', { state: 'needs_you' }, LOST_AFTER_MS + 1000);
    const agent = silent.view.blocks[0] as AgentBlock;
    expect(isLost(silent, agent, NOW)).toBe(true);
    expect(isLost(silent, { ...agent, state: 'done' }, NOW)).toBe(false);
    expect(waitingCount([silent], NOW)).toBe(0);
    expect(waitingCount([panel('asks', { state: 'needs_you' })], NOW)).toBe(1);
    expect(keys(sortAgents([silent], NOW).finished)).toEqual(['silent']);
  });

  it('leaves ordinary panels out', () => {
    const plain: Panel = {
      ...panel('host', {}),
      view: { blocks: [{ type: 'stat', label: 'CPU', value: 1 }] },
    };
    expect(sortAgents([plain], NOW)).toEqual({ needs_you: [], working: [], finished: [] });
  });
});

describe('connectCommand', () => {
  it('has no character that PowerShell, cmd, bash or zsh would change inside the quotes', () => {
    const command = connectCommand('https://harmony.example.ts.net', 'abc-_123');
    const script = /^node -e "([^"]+)" https:\/\/harmony\.example\.ts\.net abc-_123$/.exec(command);
    expect(script?.[1]).toBeDefined();
    expect(script?.[1]).not.toMatch(/[$`!%^\\]/);
  });
});

describe('ages', () => {
  it('uses the largest unit that fits', () => {
    expect(formatAge(NOW - 20_000, NOW)).toBe('20 sec');
    expect(formatAge(NOW - 4 * 60_000, NOW)).toBe('4 min');
    expect(formatAge(NOW - 3 * 3_600_000, NOW)).toBe('3 h');
    expect(formatAge(NOW - 24 * 3_600_000, NOW)).toBe('1 day');
    expect(formatAge(NOW + 5000, NOW)).toBe('0 sec');
  });

  it('calls the first seconds just now', () => {
    expect(formatAgo(ago(3000), NOW)).toBe('just now');
    expect(formatAgo(ago(20_000), NOW)).toBe('20 sec ago');
  });
});
