import { describe, expect, it } from 'vitest';
import { isIos, keyboardLayout, opensKeyboard } from './keyboard.js';

describe('keyboardLayout', () => {
  it('leaves the layout to the browser when it resized the page (Android)', () => {
    expect(
      keyboardLayout({ fullHeight: 800, layoutHeight: 480, visualHeight: 480.4, offsetTop: 0 }),
    ).toEqual({ open: true, frame: null });
  });

  it('follows the visible part when the keyboard covers the page (iOS)', () => {
    expect(
      keyboardLayout({ fullHeight: 800, layoutHeight: 800, visualHeight: 460, offsetTop: 0 }),
    ).toEqual({ open: true, frame: { top: 0, height: 460 } });
    expect(
      keyboardLayout({ fullHeight: 800, layoutHeight: 800, visualHeight: 460, offsetTop: 210 }),
    ).toEqual({ open: true, frame: { top: 210, height: 460 } });
  });

  it('ignores an offset left behind after the keyboard closed (iOS)', () => {
    expect(
      keyboardLayout({ fullHeight: 800, layoutHeight: 800, visualHeight: 800, offsetTop: 24 }),
    ).toEqual({ open: false, frame: null });
  });

  it('does not take a sliding address bar for a keyboard', () => {
    expect(
      keyboardLayout({ fullHeight: 800, layoutHeight: 740, visualHeight: 740, offsetTop: 0 }),
    ).toEqual({ open: false, frame: null });
  });
});

describe('opensKeyboard', () => {
  it('is true for fields you type in and false for other controls', () => {
    const make = (html: string) => {
      const box = document.createElement('div');
      box.innerHTML = html;
      return box.firstElementChild;
    };
    expect(opensKeyboard(make('<textarea></textarea>'))).toBe(true);
    expect(opensKeyboard(make('<input type="search">'))).toBe(true);
    expect(opensKeyboard(make('<input type="range">'))).toBe(false);
    expect(opensKeyboard(make('<input readonly>'))).toBe(false);
    // jsdom has no isContentEditable, so this is undefined here.
    expect(opensKeyboard(make('<button></button>'))).toBeFalsy();
    expect(opensKeyboard(null)).toBe(false);
  });
});

describe('isIos', () => {
  it('knows an iPad that says it is a Mac', () => {
    expect(isIos({ userAgent: 'Mozilla/5.0 (iPhone; …)', maxTouchPoints: 5 })).toBe(true);
    expect(isIos({ userAgent: 'Mozilla/5.0 (Macintosh; …)', maxTouchPoints: 5 })).toBe(true);
    expect(isIos({ userAgent: 'Mozilla/5.0 (Macintosh; …)', maxTouchPoints: 0 })).toBe(false);
    expect(isIos({ userAgent: 'Mozilla/5.0 (Linux; Android 16)', maxTouchPoints: 5 })).toBe(false);
  });
});
