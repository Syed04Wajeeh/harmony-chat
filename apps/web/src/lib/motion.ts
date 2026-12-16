import { prefersReducedMotion } from '../hooks/useMediaQuery.js';

/** Same curve and length as `--ease` and `--duration` in tokens.css, for animations started in code. */
const TIMING = { duration: 200, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' };

function play(element: Element, frames: Keyframe[], pseudoElement?: string): void {
  // jsdom has no animate().
  if (prefersReducedMotion() || typeof element.animate !== 'function') return;
  element.animate(frames, { ...TIMING, ...(pseudoElement && { pseudoElement }) });
}

/** Slides an element, or one of its pseudo-elements, to its place from `offset` pixels away. */
export function slide(element: Element, offset: number, pseudoElement?: string): void {
  play(element, [{ translate: `0 ${String(offset)}px` }, { translate: '0 0' }], pseudoElement);
}

/** A row that has just arrived at the end of a list. */
export function arrive(element: Element): void {
  play(element, [
    { opacity: 0, translate: '0 10px' },
    { opacity: 1, translate: '0 0' },
  ]);
}
