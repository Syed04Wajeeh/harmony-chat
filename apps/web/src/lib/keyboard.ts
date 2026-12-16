/** Smaller height changes are browser bars sliding in and out, not a keyboard. */
const KEYBOARD_THRESHOLD_PX = 120;

export interface ViewportSizes {
  /** The tallest the page has been at this width, so without a keyboard. */
  fullHeight: number;
  layoutHeight: number;
  visualHeight: number;
  offsetTop: number;
}

export interface KeyboardLayout {
  open: boolean;
  /** Where the app has to sit, or null when the browser already resized the page itself. */
  frame: { top: number; height: number } | null;
}

export function keyboardLayout(sizes: ViewportSizes): KeyboardLayout {
  // Rounding makes the two heights differ by up to a pixel when they are really equal.
  const hidden = sizes.layoutHeight - sizes.visualHeight;
  return {
    open: sizes.fullHeight - sizes.visualHeight > KEYBOARD_THRESHOLD_PX,
    // The visible part cannot start lower than what is hidden, whatever iOS still reports as offset.
    frame:
      hidden > 2 ? { top: Math.min(sizes.offsetTop, hidden), height: sizes.visualHeight } : null,
  };
}

const NOT_TYPED = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

export function opensKeyboard(target: EventTarget | null): target is HTMLElement {
  if (target instanceof HTMLInputElement) return !target.readOnly && !NOT_TYPED.has(target.type);
  if (target instanceof HTMLTextAreaElement) return !target.readOnly;
  return target instanceof HTMLElement && target.isContentEditable;
}

/** iPadOS reports itself as a Mac, but no Mac has a touch screen. */
export function isIos(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> = navigator): boolean {
  return (
    /iPhone|iPad|iPod/.test(nav.userAgent) ||
    (nav.userAgent.includes('Macintosh') && nav.maxTouchPoints > 1)
  );
}
