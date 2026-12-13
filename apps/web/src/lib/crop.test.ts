import { describe, expect, it } from 'vitest';
import { clampOffset, cropRect, type CropState } from './crop.js';

const square: CropState = {
  viewport: { width: 200, height: 200 },
  imageWidth: 800,
  imageHeight: 400,
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
};
const banner: CropState = { ...square, viewport: { width: 300, height: 100 } };

describe('crop math', () => {
  it('centres a wide image at zoom 1', () => {
    expect(cropRect(square)).toEqual({ x: 200, y: 0, width: 400, height: 400 });
  });

  it('shows a smaller area when zoomed in', () => {
    expect(cropRect({ ...square, zoom: 2 })).toEqual({ x: 300, y: 100, width: 200, height: 200 });
  });

  it('moves the window opposite to the drag and clamps at the edges', () => {
    expect(cropRect({ ...square, offsetX: 50 }).x).toBe(100);
    expect(cropRect({ ...square, offsetX: 10_000 }).x).toBe(0);
    expect(cropRect({ ...square, offsetX: -10_000 }).x).toBe(400);
    expect(clampOffset({ ...square, offsetY: 99 }).offsetY).toBe(0);
  });

  it('covers a wide viewport and leaves room to move up and down', () => {
    const rect = cropRect(banner);
    expect(rect.width).toBe(800);
    expect(rect.width / rect.height).toBeCloseTo(3);
    expect(cropRect({ ...banner, offsetY: 10_000 }).y).toBeCloseTo(0);
    expect(clampOffset({ ...banner, offsetX: 99 }).offsetX).toBe(0);
  });

  it('never leaves the image bounds', () => {
    for (const base of [square, banner]) {
      for (const zoom of [1, 1.5, 4]) {
        for (const offset of [-1000, 0, 1000]) {
          const rect = cropRect({ ...base, zoom, offsetX: offset, offsetY: offset });
          expect(rect.x).toBeGreaterThanOrEqual(-0.001);
          expect(rect.y).toBeGreaterThanOrEqual(-0.001);
          expect(rect.x + rect.width).toBeLessThanOrEqual(base.imageWidth + 0.001);
          expect(rect.y + rect.height).toBeLessThanOrEqual(base.imageHeight + 0.001);
        }
      }
    }
  });
});
