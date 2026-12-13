import { useLayoutEffect, useRef, type RefObject } from 'react';
import { slide } from '../lib/motion.js';

/**
 * Moves the selection marker from the old item to the new one instead of letting it jump.
 * `selector` finds the selected item inside `container`; the marker is that item's `pseudo` element,
 * or the item itself when none is given. `active` changes whenever the selection does.
 */
export function useGlide(
  container: RefObject<HTMLElement | null>,
  active: string | null,
  selector: string,
  pseudo?: '::after',
): void {
  const last = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const item = container.current?.querySelector<HTMLElement>(selector) ?? null;
    const previous = last.current;
    last.current = item;
    if (!item || !previous?.isConnected || previous === item) return;
    const offset = middle(previous) - middle(item);
    if (offset !== 0) slide(item, offset, pseudo);
  }, [container, active, selector, pseudo]);
}

/** The middle stays put while a marker shrinks or grows. */
function middle(element: HTMLElement): number {
  const box = element.getBoundingClientRect();
  return box.top + box.height / 2;
}
