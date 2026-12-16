import { viewButtons, type Block, type Panel, type PanelView, type Tone } from '@harmony/shared';

export interface Headline {
  text: string;
  tone: Tone;
  /** It only repeats a number the card shows anyway, so it is for the folded strip. */
  repeats?: boolean;
}

type StatusItem = Extract<Block, { type: 'status' }>['items'][number];

export const COMPACT_TABLE_ROWS = 5;
export const COMPACT_STATUS_ITEMS = 6;
/** Blocks this short are not worth a "Show details" button. */
const SMALL_LINES = 4;

const statusItems = (view: PanelView): StatusItem[] =>
  view.blocks.flatMap((block) => (block.type === 'status' ? block.items : []));

const figure = (value: string | number, unit?: string) => {
  const text = typeof value === 'number' ? value.toLocaleString() : value;
  return unit ? `${text}${unit.length > 1 ? ' ' : ''}${unit}` : text;
};

function problemsLine(items: readonly StatusItem[], one: string, many: string): string {
  const [first] = items;
  if (first && items.length === 1) return `${first.label}: ${first.detail ?? one}`;
  return `${String(items.length)} ${many}: ${items.map((item) => item.label).join(', ')}`;
}

/** The line people read first: the bot's own, else the worst thing in the panel, else its first number. */
export function panelHeadline(view: PanelView): Headline | null {
  if (view.headline) return { text: view.headline.text, tone: view.headline.tone ?? 'neutral' };
  const items = statusItems(view);
  const bad = items.filter((item) => item.state === 'bad');
  if (bad.length > 0) return { text: problemsLine(bad, 'down', 'down'), tone: 'bad' };
  const loud = view.blocks.filter((block) => block.type === 'stat');
  const toned = (tone: Tone) => loud.find((stat) => stat.tone === tone);
  const badStat = toned('bad');
  if (badStat) {
    return { text: `${badStat.label}: ${figure(badStat.value, badStat.unit)}`, tone: 'bad' };
  }
  const warn = items.filter((item) => item.state === 'warn');
  if (warn.length > 0) {
    return { text: problemsLine(warn, 'needs a look', 'need a look'), tone: 'warn' };
  }
  const warnStat = toned('warn');
  if (warnStat) {
    return { text: `${warnStat.label}: ${figure(warnStat.value, warnStat.unit)}`, tone: 'warn' };
  }
  const ok = items.filter((item) => item.state === 'ok').length;
  const unknown = items.filter((item) => item.state === 'unknown');
  if (unknown.length > 0) {
    return { text: problemsLine(unknown, 'no answer', 'not answering'), tone: 'neutral' };
  }
  if (ok > 0) return { text: ok === 1 ? 'All OK' : `All ${String(ok)} OK`, tone: 'good' };
  const [stat] = loud;
  if (stat) {
    return {
      text: `${stat.label}: ${figure(stat.value, stat.unit)}`,
      tone: stat.tone ?? 'neutral',
      repeats: true,
    };
  }
  return null;
}

const hasProblem = (block: Block) =>
  block.type === 'status' &&
  block.items.some((item) => item.state !== 'ok' && item.state !== 'off');

function lines(block: Block): number {
  switch (block.type) {
    case 'kv':
      return block.pairs.length;
    case 'status':
      return block.items.length;
    case 'markdown':
      return Math.ceil(block.text.length / 80) + (block.text.match(/\n/g)?.length ?? 0);
    case 'stat':
    case 'progress':
      return 1;
    default:
      return Infinity;
  }
}

/**
 * What a card shows at once and what waits behind "Show details". The bot decides with `details`;
 * otherwise numbers, problems, the first chart and one row of buttons come first, and tables,
 * lists and everything else wait unless they are short or all there is.
 */
export function splitBlocks(view: PanelView): { main: Block[]; more: Block[] } {
  const firstChart = view.blocks.find((block) => block.type === 'chart');
  const rows = view.blocks.filter((block) => block.type === 'actions').length;
  const first = (block: Block) => {
    if (block.details !== undefined) return !block.details;
    if (block.type === 'actions') return rows === 1;
    return (
      block.type === 'stat' ||
      block.type === 'progress' ||
      block === firstChart ||
      hasProblem(block)
    );
  };
  let main = view.blocks.filter(first);
  // Buttons alone do not say anything, so the first block with content stays beside them.
  if (!main.some((block) => block.type !== 'actions')) {
    const lead = view.blocks.find((block) => block.type !== 'actions' && !block.details);
    if (lead) main = view.blocks.filter((block) => block === lead || main.includes(block));
  }
  if (main.length === 0) return { main: view.blocks, more: [] };
  const more = view.blocks.filter((block) => !main.includes(block));
  const small = more
    .filter((block) => !block.details)
    .reduce((sum, block) => sum + lines(block), 0);
  if (small <= SMALL_LINES) {
    const kept = more.filter((block) => block.details);
    return { main: view.blocks.filter((block) => !kept.includes(block)), more: kept };
  }
  return { main, more };
}

/** A long list in the compact card: the items that matter most, in the bot's own order. */
export function compactItems(items: readonly StatusItem[]): StatusItem[] {
  if (items.length <= COMPACT_STATUS_ITEMS) return [...items];
  const rank = { bad: 0, warn: 1, unknown: 2, ok: 3, off: 4 } as const;
  const kept = new Set(
    [...items].sort((a, b) => rank[a.state] - rank[b.state]).slice(0, COMPACT_STATUS_ITEMS),
  );
  return items.filter((item) => kept.has(item));
}

export const isCut = (block: Block): boolean =>
  (block.type === 'table' && block.rows.length > COMPACT_TABLE_ROWS) ||
  (block.type === 'status' && block.items.length > COMPACT_STATUS_ITEMS);

/** The bot said how often it writes and has missed several turns. */
export const isStale = (panel: Panel, now: number): boolean =>
  panel.view.refreshSeconds !== undefined &&
  now - Date.parse(panel.updatedAt) > Math.max(panel.view.refreshSeconds * 3000, 60_000);

export const hasButtons = (panel: Panel): boolean => viewButtons(panel.view).length > 0;
