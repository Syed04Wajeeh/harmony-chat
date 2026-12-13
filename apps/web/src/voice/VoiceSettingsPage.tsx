import { useEffect, useRef, useState } from 'react';
import { useCoarsePointer } from '../hooks/useMediaQuery.js';
import { Segmented, SwitchRow } from '../components/settings/controls.js';
import { SettingsCard, SettingsPage } from '../components/settings/SettingsLayout.js';
import { useVoice } from '../store/voice.js';
import { micMessage } from './messages.js';
import { LEVELS, TEST_SECONDS, testMic, type TestPhase, type TestResult } from './micTest.js';
import { updatePrefs, usePrefs } from './prefs.js';
import { chime } from './sounds.js';

const canPickOutput = () => 'setSinkId' in HTMLMediaElement.prototype;

/** The names stay hidden by the browser until the microphone was allowed once. */
function useDevices(refreshKey: unknown): MediaDeviceInfo[] {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    const media = navigator.mediaDevices as MediaDevices | undefined;
    if (!media) return;
    let gone = false;
    const load = () => {
      media.enumerateDevices().then(
        (found) => !gone && setDevices(found),
        () => undefined,
      );
    };
    load();
    media.addEventListener('devicechange', load);
    return () => {
      gone = true;
      media.removeEventListener('devicechange', load);
    };
  }, [refreshKey]);
  return devices;
}

function DevicePicker({
  label,
  kind,
  devices,
  value,
  onChange,
}: {
  label: string;
  kind: MediaDeviceKind;
  devices: readonly MediaDeviceInfo[];
  value: string;
  onChange: (deviceId: string) => void;
}) {
  const named = devices.filter(
    (device) => device.kind === kind && device.label && device.deviceId !== 'default',
  );
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Same as the system</option>
        {value && !named.some((device) => device.deviceId === value) && (
          <option value={value}>The one you picked (not connected)</option>
        )}
        {named.map((device) => (
          <option key={device.deviceId} value={device.deviceId}>
            {device.label}
          </option>
        ))}
      </select>
    </label>
  );
}

const PHASE_TEXT: Record<TestPhase, string> = {
  idle: 'Say something, then hear how you sound to the others.',
  starting: 'Your browser may ask to use the microphone. Choose Allow.',
  recording: 'Speak now…',
  playing: 'This is how you sound.',
  done: '',
};

function MicTest({ onTested }: { onTested: () => void }) {
  const inputId = usePrefs((prefs) => prefs.inputId);
  const outputId = usePrefs((prefs) => prefs.outputId);
  const [phase, setPhase] = useState<TestPhase>('idle');
  const [level, setLevel] = useState(0);
  const [result, setResult] = useState<TestResult | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  async function run() {
    const controller = new AbortController();
    running.current = controller;
    setResult(null);
    const outcome = await testMic(
      { inputId, outputId },
      { phase: setPhase, level: setLevel },
      controller.signal,
    );
    if (controller.signal.aborted) return;
    setResult(outcome);
    onTested();
  }

  const busy = phase !== 'idle' && phase !== 'done';
  const verdict = !result
    ? PHASE_TEXT[phase]
    : result.problem
      ? micMessage(result.problem)
      : result.heard
        ? 'Your microphone works.'
        : 'It was silent. Check that the right microphone is picked and not switched off, then try again.';
  return (
    <div className="voice-test">
      <button
        type="button"
        className="button"
        onClick={() => (busy ? running.current?.abort() : void run())}
      >
        {busy ? 'Stop' : 'Test microphone'}
      </button>
      <div
        className="voice-meter"
        role="meter"
        aria-label="Microphone level"
        aria-valuemin={0}
        aria-valuemax={LEVELS}
        aria-valuenow={level}
      >
        {Array.from({ length: LEVELS }, (_, bar) => (
          <i key={bar} data-lit={bar < level || undefined} />
        ))}
      </div>
      <p role="status">
        {verdict}
        {phase === 'recording' && ` (${String(TEST_SECONDS)} seconds)`}
      </p>
    </div>
  );
}

const MODIFIERS: Record<string, string> = {
  Control: 'Ctrl',
  Shift: 'Shift',
  Alt: /Mac/.test(navigator.userAgent) ? 'Option' : 'Alt',
  Meta: /Mac/.test(navigator.userAgent) ? 'Command' : 'Windows key',
};

function nameOfKey({ key, code }: { key: string; code: string }): string {
  const [, modifier, side] = /^(Control|Shift|Alt|Meta)(Left|Right)$/.exec(code) ?? [];
  if (modifier && side) return `${side} ${MODIFIERS[modifier] ?? modifier}`;
  if (key === ' ') return 'Space';
  return key.length === 1 ? key.toUpperCase() : code;
}

function PushKey() {
  const label = usePrefs((prefs) => prefs.pushKey.label);
  const [waiting, setWaiting] = useState(false);
  return (
    <div className="field">
      <span>Key to hold</span>
      <button
        type="button"
        className="button voice-key-picker"
        aria-label={waiting ? 'Press the key you want' : `Key to hold: ${label}. Change it`}
        onClick={() => setWaiting(true)}
        onBlur={() => setWaiting(false)}
        onKeyDown={(event) => {
          if (!waiting) return;
          event.preventDefault();
          event.stopPropagation();
          if (event.key !== 'Escape') {
            updatePrefs({ pushKey: { code: event.code, label: nameOfKey(event) } });
          }
          setWaiting(false);
        }}
      >
        {waiting ? 'Press a key…' : <kbd className="voice-key">{label}</kbd>}
      </button>
    </div>
  );
}

export function VoiceSettingsPage() {
  const prefs = usePrefs();
  const [tests, setTests] = useState(0);
  const inCall = useVoice((state) => state.call?.state === 'connected');
  const devices = useDevices(`${String(tests)}${String(inCall)}`);
  const touch = useCoarsePointer();
  const unnamed = !devices.some((device) => device.label);

  return (
    <SettingsPage title="Voice" back="/settings/user">
      <p className="settings-lead">
        Your microphone and sound in voice channels. Saved on this device only.
      </p>
      <div className="voice-settings">
        <SettingsCard title="Microphone">
          <DevicePicker
            label="Microphone"
            kind="audioinput"
            devices={devices}
            value={prefs.inputId}
            onChange={(inputId) => updatePrefs({ inputId })}
          />
          {unnamed && (
            <p className="settings-card-description">
              Run the test once to see the names of your microphones and speakers here.
            </p>
          )}
          <MicTest onTested={() => setTests((count) => count + 1)} />
        </SettingsCard>
        <SettingsCard title="Speaker">
          {canPickOutput() ? (
            <DevicePicker
              label="Speaker or headphones"
              kind="audiooutput"
              devices={devices}
              value={prefs.outputId}
              onChange={(outputId) => updatePrefs({ outputId })}
            />
          ) : (
            <p className="settings-card-description">
              This browser always uses the speaker your system has selected.
            </p>
          )}
          <div>
            <button type="button" className="button" onClick={() => void chime('test')}>
              Play a test sound
            </button>
          </div>
          <SwitchRow
            label="Join and leave sounds"
            description="Two soft notes when someone enters or leaves your voice channel."
            checked={prefs.sounds}
            onChange={(sounds) => updatePrefs({ sounds })}
          />
        </SettingsCard>
        <SettingsCard title="When the others hear you">
          <Segmented
            legend="When the others hear you"
            name="voice-mode"
            options={['open', 'push'] as const}
            labels={{ open: 'Always', push: 'Hold to talk' }}
            value={prefs.mode}
            onChange={(mode) => updatePrefs({ mode })}
          />
          {prefs.mode === 'open' ? (
            <p className="settings-card-description">The others hear you until you press Mute.</p>
          ) : (
            <>
              {!touch && <PushKey />}
              <p className="settings-card-description">
                {touch
                  ? 'The others hear you only while you press the "Hold to talk" button that appears during a call.'
                  : 'The others hear you only while you hold the key and the Harmony window is in front. You can also hold the "Hold to talk" button with the mouse. A letter or symbol key does nothing while you type a message.'}
              </p>
            </>
          )}
        </SettingsCard>
        {touch && 'wakeLock' in navigator && (
          <SettingsCard title="Phone">
            <SwitchRow
              label="Keep the screen on during a call"
              description="Some phones stop the microphone when the screen locks."
              checked={prefs.keepAwake}
              onChange={(keepAwake) => updatePrefs({ keepAwake })}
            />
          </SettingsCard>
        )}
      </div>
    </SettingsPage>
  );
}
