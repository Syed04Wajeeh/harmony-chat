import { useVoice } from '../store/voice.js';
import { usePrefs } from './prefs.js';

/** Keys that put something into a text field; the others may be held while typing. */
const types = (event: KeyboardEvent) =>
  event.key.length === 1 ||
  ['Enter', 'Tab', 'Backspace', 'Delete', 'Dead', 'Process'].includes(event.key);

const inTextField = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    (target.matches('textarea, select, input') &&
      !target.matches('[type="radio"], [type="checkbox"], [type="range"]')));

const active = () => {
  const { call } = useVoice.getState();
  return (
    usePrefs.getState().mode === 'push' &&
    (call?.state === 'connected' || call?.state === 'reconnecting')
  );
};

/** Holds the line open while the chosen key is down and this window has the focus. */
export function listenForPushKey(talk: (talking: boolean) => void): () => void {
  let held = false;
  const release = () => {
    if (!held) return;
    held = false;
    talk(false);
  };
  const down = (event: KeyboardEvent) => {
    if (event.code !== usePrefs.getState().pushKey.code || !active()) return;
    if (types(event)) {
      if (inTextField(event.target)) return;
      event.preventDefault();
    }
    if (event.repeat || held) return;
    held = true;
    talk(true);
  };
  const up = (event: KeyboardEvent) => {
    if (event.code === usePrefs.getState().pushKey.code) release();
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', release);
  return () => {
    release();
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', release);
  };
}
