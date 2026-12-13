import type { Block, Panel, PanelView } from '@harmony/shared';
import { describe, expect, it } from 'vitest';
import { compactItems, isStale, panelHeadline, splitBlocks } from './panels.js';

const view = (...blocks: Block[]): PanelView => ({ blocks });
const stat = (label: string, tone?: 'good' | 'warn' | 'bad'): Block => ({
  type: 'stat',
  label,
  value: 7,
  unit: '%',
  ...(tone && { tone }),
});
const status = (...states: ('ok' | 'warn' | 'bad' | 'unknown' | 'off')[]): Block => ({
  type: 'status',
  items: states.map((state, i) => ({ label: `s${String(i)}`, state })),
});
const table = (rows: number): Block => ({
  type: 'table',
  columns: [{ key: 'a', label: 'A' }],
  rows: Array.from({ length: rows }, () => ({ a: 1 })),
});
const buttons = (id: string): Block => ({ type: 'actions', buttons: [{ id, label: id }] });

describe('panelHeadline', () => {
  it("is the bot's own line when it gives one", () => {
    expect(
      panelHeadline({ ...view(status('bad')), headline: { text: 'Fine', tone: 'good' } }),
    ).toEqual({ text: 'Fine', tone: 'good' });
  });

  it('names what is wrong before anything else', () => {
    expect(panelHeadline(view(stat('CPU', 'warn'), status('ok', 'bad', 'warn')))).toEqual({
      text: 's1: down',
      tone: 'bad',
    });
    expect(panelHeadline(view(status('bad', 'bad')))?.text).toBe('2 down: s0, s1');
    expect(panelHeadline(view(status('ok', 'warn')))).toEqual({
      text: 's1: needs a look',
      tone: 'warn',
    });
    expect(panelHeadline(view(status('ok'), stat('CPU', 'bad')))).toEqual({
      text: 'CPU: 7%',
      tone: 'bad',
    });
  });

  it('says all is well, and does not count what is switched off', () => {
    expect(panelHeadline(view(status('ok', 'ok', 'off')))).toEqual({
      text: 'All 2 OK',
      tone: 'good',
    });
    expect(panelHeadline(view(status('ok', 'unknown')))?.tone).toBe('neutral');
  });

  it('repeats the first number only where the card is folded away', () => {
    expect(panelHeadline(view(stat('CPU')))).toEqual({
      text: 'CPU: 7%',
      tone: 'neutral',
      repeats: true,
    });
    expect(panelHeadline(view(table(1)))).toBeNull();
  });
});

describe('splitBlocks', () => {
  it('keeps numbers and one row of buttons, and puts long lists behind the details', () => {
    const [cpu, list, rows, act] = [
      stat('CPU'),
      status('ok', 'ok', 'ok', 'ok', 'ok'),
      table(9),
      buttons('a'),
    ];
    expect(splitBlocks(view(cpu, list, rows, act))).toEqual({
      main: [cpu, act],
      more: [list, rows],
    });
  });

  it('shows a list with a problem', () => {
    const list = status('ok', 'ok', 'ok', 'ok', 'bad');
    expect(splitBlocks(view(stat('CPU'), list, table(1))).main).toContain(list);
  });

  it('hides nothing when little would be hidden, or nothing would be left', () => {
    const short = view(stat('CPU'), status('ok', 'ok'));
    expect(splitBlocks(short)).toEqual({ main: short.blocks, more: [] });
    const only = view(table(50));
    expect(splitBlocks(only)).toEqual({ main: only.blocks, more: [] });
  });

  it('keeps something to read beside the buttons', () => {
    const rows = table(3);
    const act = buttons('a');
    expect(splitBlocks(view(rows, table(2), act)).main).toEqual([rows, act]);
  });

  it('puts many rows of buttons behind the details', () => {
    const { main } = splitBlocks(view(stat('CPU'), buttons('a'), buttons('b')));
    expect(main).toHaveLength(1);
  });

  it('lets the bot decide', () => {
    const cpu: Block = { ...stat('CPU'), details: true };
    const rows: Block = { ...table(9), details: false };
    expect(splitBlocks(view(cpu, rows))).toEqual({ main: [rows], more: [cpu] });
  });
});

it('cuts a long list to what matters, in the order the bot gave', () => {
  const block = status('ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'warn', 'bad');
  if (block.type !== 'status') throw new Error('unreachable');
  expect(compactItems(block.items).map((item) => item.label)).toEqual([
    's0',
    's1',
    's2',
    's3',
    's6',
    's7',
  ]);
});

it('is stale only after several missed turns, and only if the bot promised any', () => {
  const at = Date.parse('2026-12-13T12:00:00Z');
  const panel = (refreshSeconds?: number) =>
    ({
      updatedAt: new Date(at).toISOString(),
      view: { ...view(stat('CPU')), ...(refreshSeconds && { refreshSeconds }) },
    }) as Panel;
  expect(isStale(panel(60), at + 170_000)).toBe(false);
  expect(isStale(panel(60), at + 190_000)).toBe(true);
  // A fast panel gets a minute, so a short hiccup does not flash a warning.
  expect(isStale(panel(5), at + 50_000)).toBe(false);
  expect(isStale(panel(), at + 1e10)).toBe(false);
});
