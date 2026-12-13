import type { Gif } from '@harmony/shared';

const COLUMNS = 2;

/** Fills the shorter column next, so the order KLIPY chose reads from top to bottom. */
export function intoColumns(gifs: readonly Gif[]): Gif[][] {
  const columns = Array.from({ length: COLUMNS }, () => ({ height: 0, gifs: [] as Gif[] }));
  for (const gif of gifs) {
    const shortest = columns.reduce((a, b) => (b.height < a.height ? b : a));
    shortest.gifs.push(gif);
    shortest.height += gif.height / gif.width;
  }
  return columns.map((column) => column.gifs);
}
