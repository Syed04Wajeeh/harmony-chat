import { useEffect, useState, type RefObject } from 'react';

const REST_MS = 3000;

/**
 * True while someone is doing something in an element: moving the mouse, tapping or using the
 * keyboard. Buttons that lie on top of a picture are only shown then.
 */
export function useAwake(ref: RefObject<HTMLElement | null>): boolean {
  const [awake, setAwake] = useState(true);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const rest = () => {
      // Whoever is on a button with the keyboard must keep seeing it.
      if (element.querySelector('.voice-video-controls :focus-visible')) return;
      setAwake(false);
    };
    const wake = () => {
      setAwake(true);
      clearTimeout(timer);
      timer = setTimeout(rest, REST_MS);
    };
    const left = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      clearTimeout(timer);
      timer = setTimeout(rest, REST_MS / 4);
    };
    wake();
    element.addEventListener('pointermove', wake);
    element.addEventListener('pointerdown', wake);
    element.addEventListener('focusin', wake);
    element.addEventListener('keydown', wake);
    element.addEventListener('pointerleave', left);
    return () => {
      clearTimeout(timer);
      element.removeEventListener('pointermove', wake);
      element.removeEventListener('pointerdown', wake);
      element.removeEventListener('focusin', wake);
      element.removeEventListener('keydown', wake);
      element.removeEventListener('pointerleave', left);
    };
  }, [ref]);
  return awake;
}
