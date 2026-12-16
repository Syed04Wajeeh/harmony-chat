import { useEffect, useState, type RefObject } from 'react';
import type { ProfileLook } from '@harmony/shared';
import { useProfiles } from '../store/profiles.js';
import { useSettings } from '../store/settings.js';
import { useApp } from '../store/store.js';

/** Whether this person's look is shown: always your own, others' unless you turned them off. */
export function useShowsLook(userId: string): boolean {
  const all = useSettings((state) => state.settings.appearance.showLooks);
  const own = useApp((state) => state.me?.id === userId);
  return all || own;
}

export function useLook(userId: string): ProfileLook | null {
  const shown = useShowsLook(userId);
  const look = useProfiles((state) => state.summaries[userId]?.look ?? null);
  return shown ? look : null;
}

/** True while the element is on screen; looks only move then. */
export function useInView(ref: RefObject<Element | null>): boolean {
  const [inView, setInView] = useState(true);
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) =>
      setInView(entries.at(-1)?.isIntersecting ?? true),
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return inView;
}
