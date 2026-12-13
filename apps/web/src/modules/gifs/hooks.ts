import { useEffect, useState, type RefObject } from 'react';
import { useMediaQuery } from '../../hooks/useMediaQuery.js';
import { useSettings } from '../../store/settings.js';

/** The Reduce motion setting, which can override what the operating system asks for. */
export function useStillGifs(): boolean {
  const setting = useSettings((state) => state.settings.appearance.reducedMotion);
  const system = useMediaQuery('(prefers-reduced-motion: reduce)');
  return setting === 'system' ? system : setting === 'on';
}

/** Whether the element is on screen, give or take `margin` pixels above and below. */
export function useOnScreen(ref: RefObject<Element | null>, margin: number): boolean {
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => setOnScreen(entries.at(-1)?.isIntersecting ?? false),
      // The list scrolls inside the page, so the margin has to be measured from the list.
      { root: el.closest('.message-scroller'), rootMargin: `${String(margin)}px 0px` },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, margin]);
  return onScreen;
}
