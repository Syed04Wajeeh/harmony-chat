import { micProblem } from './messages.js';
import type { MicProblem } from '../store/voice.js';

export const TEST_SECONDS = 5;
export const LEVELS = 12;
/** Below this, in 0 to 1, a room counts as silent. */
const HEARD = 0.02;

export type TestPhase = 'idle' | 'starting' | 'recording' | 'playing' | 'done';

export interface TestResult {
  problem?: MicProblem;
  heard: boolean;
}

/** Root mean square to a number of lit bars; speech is quiet, so the scale is stretched. */
export const barsFor = (rms: number): number =>
  Math.min(LEVELS, Math.round(Math.sqrt(Math.min(1, rms * 4)) * LEVELS));

/**
 * Records a few seconds, shows the level meanwhile and then plays them back, so a person hears
 * what the others would hear. The recording never leaves the browser.
 */
export async function testMic(
  devices: { inputId: string; outputId: string },
  on: { phase: (phase: TestPhase) => void; level: (bars: number) => void },
  signal: AbortSignal,
): Promise<TestResult> {
  let stream: MediaStream | undefined;
  let context: AudioContext | undefined;
  let url: string | undefined;
  try {
    on.phase('starting');
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(devices.inputId && { deviceId: devices.inputId }),
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    signal.throwIfAborted();
    context = new AudioContext();
    await context.resume();
    const analyser = context.createAnalyser();
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (event) => chunks.push(event.data);
    const stopped = new Promise((resolve) => {
      recorder.onstop = resolve;
    });
    recorder.start();
    on.phase('recording');
    let loudest = 0;
    const until = Date.now() + TEST_SECONDS * 1000;
    while (Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 60));
      signal.throwIfAborted();
      analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
      loudest = Math.max(loudest, rms);
      on.level(barsFor(rms));
    }
    recorder.stop();
    await stopped;
    for (const track of stream.getTracks()) track.stop();
    on.level(0);
    if (loudest < HEARD) return { heard: false };
    on.phase('playing');
    url = URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType }));
    const audio = new Audio(url);
    if (devices.outputId && 'setSinkId' in audio) {
      await audio.setSinkId(devices.outputId).catch(() => undefined);
    }
    await new Promise<void>((resolve) => {
      audio.onended = audio.onerror = () => resolve();
      signal.addEventListener('abort', () => {
        audio.pause();
        resolve();
      });
      audio.play().catch(() => resolve());
    });
    return { heard: true };
  } catch (error) {
    if (signal.aborted) return { heard: true };
    return { heard: false, problem: micProblem(error) };
  } finally {
    for (const track of stream?.getTracks() ?? []) track.stop();
    void context?.close().catch(() => undefined);
    if (url) URL.revokeObjectURL(url);
    on.level(0);
    on.phase(signal.aborted ? 'idle' : 'done');
  }
}
