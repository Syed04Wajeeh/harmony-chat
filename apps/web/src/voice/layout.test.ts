import { describe, expect, it } from 'vitest';
import { focused, GAP, grid, type Box, type Layout } from './layout.js';

const DESKTOP = { width: 1100, height: 700 };
const PHONE = { width: 366, height: 560 };
const PHONE_ON_ITS_SIDE = { width: 800, height: 270 };

const overlap = (a: Box, b: Box) =>
  a.left < b.left + b.width - 0.1 &&
  b.left < a.left + a.width - 0.1 &&
  a.top < b.top + b.height - 0.1 &&
  b.top < a.top + a.height - 0.1;

function expectTidy({ boxes, height }: Layout, width: number) {
  for (const [index, box] of boxes.entries()) {
    expect(box.width / box.height).toBeCloseTo(16 / 9, 3);
    expect(box.left).toBeGreaterThanOrEqual(-0.1);
    expect(box.left + box.width).toBeLessThanOrEqual(width + 0.1);
    expect(box.top + box.height).toBeLessThanOrEqual(height + 0.1);
    for (const other of boxes.slice(index + 1)) expect(overlap(box, other)).toBe(false);
  }
}

describe('where the tiles go', () => {
  it.each([DESKTOP, PHONE, PHONE_ON_ITS_SIDE])(
    'fits up to twelve without overlapping in %o',
    (space) => {
      for (let count = 1; count <= 12; count++) {
        const layout = grid(count, space);
        expect(layout.boxes).toHaveLength(count);
        expectTidy(layout, space.width);
        for (let focus = 0; focus < count; focus++) {
          const one = focused(count, focus, space);
          expect(one.boxes).toHaveLength(count);
          expectTidy(one, space.width);
        }
      }
    },
  );

  it('uses all the width for one, puts two beside each other and centres the last row', () => {
    expect(grid(1, DESKTOP).boxes[0]?.width).toBe(DESKTOP.width);
    const [left, right] = grid(2, { width: 1400, height: 600 }).boxes;
    expect(left?.top).toBe(right?.top);
    const [, , third] = grid(3, DESKTOP).boxes;
    expect((third?.left ?? 0) + (third?.width ?? 0) / 2).toBeCloseTo(DESKTOP.width / 2);
  });

  it('puts people below each other on a phone held upright', () => {
    const [first, second] = grid(2, PHONE).boxes;
    expect(first?.width).toBe(PHONE.width);
    expect(second?.top).toBeCloseTo((first?.top ?? 0) + (first?.height ?? 0) + GAP);
  });

  it('puts the small ones beside the chosen one when a phone is turned', () => {
    const { boxes } = focused(4, 0, PHONE_ON_ITS_SIDE);
    expect(boxes[0]?.height).toBeCloseTo(PHONE_ON_ITS_SIDE.height);
    expect(new Set(boxes.slice(1).map((box) => box.left)).size).toBe(1);
  });

  it('gives the chosen one most of the space and scrolls when there are too many', () => {
    const { boxes, height } = focused(4, 2, DESKTOP);
    expect(height).toBeLessThanOrEqual(DESKTOP.height + 0.1);
    expect(boxes[2]?.width).toBeGreaterThan((boxes[0]?.width ?? 0) * 3);
    expect(grid(30, PHONE).height).toBeGreaterThan(PHONE.height);
  });
});
