export interface CropState {
  /** Size of the viewport in CSS pixels. */
  viewport: { width: number; height: number };
  imageWidth: number;
  imageHeight: number;
  /** 1 just covers the viewport; larger zooms in. */
  zoom: number;
  /** Offset of the image centre from the viewport centre, in viewport pixels. */
  offsetX: number;
  offsetY: number;
}

export const MAX_ZOOM = 4;

export function scaleOf({ viewport, imageWidth, imageHeight, zoom }: CropState): number {
  return Math.max(viewport.width / imageWidth, viewport.height / imageHeight) * zoom;
}

/** Keeps the image covering the whole viewport. */
export function clampOffset(state: CropState): { offsetX: number; offsetY: number } {
  const scale = scaleOf(state);
  const clamp = (value: number, size: number, viewport: number) => {
    const limit = Math.max(0, (size * scale - viewport) / 2);
    return Math.min(limit, Math.max(-limit, value));
  };
  return {
    offsetX: clamp(state.offsetX, state.imageWidth, state.viewport.width),
    offsetY: clamp(state.offsetY, state.imageHeight, state.viewport.height),
  };
}

/** The part of the source image the viewport shows, in source pixels. */
export function cropRect(state: CropState): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const scale = scaleOf(state);
  const { offsetX, offsetY } = clampOffset(state);
  const width = state.viewport.width / scale;
  const height = state.viewport.height / scale;
  return {
    x: (state.imageWidth - width) / 2 - offsetX / scale,
    y: (state.imageHeight - height) / 2 - offsetY / scale,
    width,
    height,
  };
}
