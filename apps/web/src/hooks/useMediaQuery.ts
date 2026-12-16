import { useSyncExternalStore } from 'react';

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', notify);
      return () => list.removeEventListener('change', notify);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export const DESKTOP_QUERY = '(min-width: 900px)';
export const useIsDesktop = () => useMediaQuery(DESKTOP_QUERY);
/** True on touch-first devices, where Enter inserts a newline instead of sending. */
export const useCoarsePointer = () => useMediaQuery('(pointer: coarse)');
/** The Reduce motion setting (`data-motion`), or the system's choice when it is left to the system. */
export function prefersReducedMotion(): boolean {
  const setting = document.documentElement.dataset.motion;
  if (setting) return setting === 'reduce';
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
