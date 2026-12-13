import { useEffect } from 'react';
import { isIos, keyboardLayout, opensKeyboard } from '../lib/keyboard.js';

/**
 * Keeps the app above the on-screen keyboard without the page sliding away.
 *
 * Android: `interactive-widget=resizes-content` in index.html makes the browser shrink the page,
 * and CSS (`100dvh`) follows in the same frame, so nothing is set here.
 * iOS: the page keeps its height, so `--app-height` and `--app-top` follow the visual viewport.
 */
export function useVisualViewport(): void {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const touch = window.matchMedia('(pointer: coarse)');
    let width = window.innerWidth;
    let fullHeight = window.innerHeight;
    let wasOpen = false;

    const update = () => {
      // While pinch-zoomed the visual viewport is not the keyboard; leave the layout alone.
      if (viewport.scale > 1.01) return;
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        fullHeight = 0;
      }
      fullHeight = Math.max(fullHeight, window.innerHeight);
      const layout = keyboardLayout({
        fullHeight,
        layoutHeight: window.innerHeight,
        visualHeight: viewport.height,
        offsetTop: viewport.offsetTop,
      });
      const { frame } = layout;
      // On a desktop a shorter window is just a shorter window.
      const open = layout.open && touch.matches;
      if (frame) {
        root.style.setProperty('--app-height', `${frame.height}px`);
        root.style.setProperty('--app-top', `${frame.top}px`);
      } else {
        root.style.removeProperty('--app-height');
        root.style.removeProperty('--app-top');
      }
      root.dataset.keyboard = open ? 'open' : 'closed';
      // The list or sheet around the field just got shorter; keep the field in sight.
      if (open && !wasOpen && opensKeyboard(document.activeElement)) {
        document.activeElement.scrollIntoView({ block: 'nearest' });
      }
      if (wasOpen && !open && window.scrollY !== 0) window.scrollTo(0, 0);
      wasOpen = open;
    };

    // Safari slides the whole page up to a field the keyboard would cover. It decides from where
    // the field is when it gets focus, so the field is out of the way for that one frame.
    const onFocus = (event: FocusEvent) => {
      const field = event.target;
      if (wasOpen || !opensKeyboard(field)) return;
      field.style.transform = 'translateY(-2000px)';
      requestAnimationFrame(() => {
        field.style.transform = '';
      });
    };

    const ios = isIos();
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    if (ios) document.addEventListener('focus', onFocus, true);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      document.removeEventListener('focus', onFocus, true);
      for (const name of ['--app-height', '--app-top']) root.style.removeProperty(name);
      delete root.dataset.keyboard;
    };
  }, []);
}
