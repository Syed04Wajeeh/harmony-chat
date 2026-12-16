import { usePrefs } from './prefs.js';

const CHIMES = {
  join: [440, 587],
  leave: [587, 440],
  test: [440, 554, 659],
} as const;

const PEAK = 0.07;
const NOTE_SECONDS = 0.16;

type SinkContext = AudioContext & { setSinkId?: (id: string) => Promise<void> };
let context: SinkContext | undefined;

/** Two soft notes, made on the spot: up when someone comes in, down when someone goes. */
export async function chime(kind: keyof typeof CHIMES): Promise<void> {
  const { sounds, outputId } = usePrefs.getState();
  if (!sounds && kind !== 'test') return;
  try {
    context ??= new AudioContext();
    await context.resume();
    if (context.setSinkId) await context.setSinkId(outputId).catch(() => undefined);
    const start = context.currentTime + 0.02;
    CHIMES[kind].forEach((frequency, index) => {
      if (!context) return;
      const at = start + index * NOTE_SECONDS;
      const gain = context.createGain();
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(PEAK, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + NOTE_SECONDS * 2);
      gain.connect(context.destination);
      const tone = context.createOscillator();
      tone.frequency.value = frequency;
      tone.connect(gain);
      tone.start(at);
      tone.stop(at + NOTE_SECONDS * 2);
    });
  } catch {
    // A missing chime is not worth a message.
  }
}
