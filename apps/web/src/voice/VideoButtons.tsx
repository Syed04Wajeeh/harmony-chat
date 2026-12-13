import { useState } from 'react';
import { Modal } from '../components/Overlay.js';
import { Segmented, SwitchRow } from '../components/settings/controls.js';
import { FileIcon, PlayIcon } from '../components/Icons.js';
import { useCoarsePointer } from '../hooks/useMediaQuery.js';
import { useLinger } from '../hooks/useLinger.js';
import { useVoice } from '../store/voice.js';
import { CameraPreview } from './CameraPreview.js';
import { canShareScreen, canShareSound } from './capture.js';
import { call } from './current.js';
import { DevicePicker, useDevices } from './devices.js';
import { CameraIcon, CameraOffIcon, FlipIcon, ScreenIcon, ScreenOffIcon } from './icons.js';
import { updatePrefs, usePrefs } from './prefs.js';
import {
  allowedQualities,
  clampQuality,
  describeEncoding,
  screenEncoding,
  type ScreenKind,
} from './quality.js';
import { useVideo } from './video.js';

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function CameraDialog({ open, onOpenChange }: DialogProps) {
  const prefs = usePrefs();
  const touch = useCoarsePointer();
  const [camera, setCamera] = useState<MediaStreamTrack | null>(null);
  const devices = useDevices(camera);
  const several = devices.filter((device) => device.kind === 'videoinput').length > 1;

  function turnOn() {
    if (!camera) return;
    // The preview stops its own when it closes.
    void call.video.startCamera(camera.clone());
    onOpenChange(false);
  }

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Turn on your camera">
      <div className="form">
        <CameraPreview onOpened={setCamera} />
        {several &&
          (touch ? (
            <button
              type="button"
              className="button"
              onClick={() =>
                updatePrefs({ facing: prefs.facing === 'user' ? 'environment' : 'user' })
              }
            >
              <FlipIcon /> Use the other camera
            </button>
          ) : (
            <DevicePicker
              label="Camera"
              kind="videoinput"
              devices={devices}
              value={prefs.cameraId}
              onChange={(cameraId) => updatePrefs({ cameraId })}
            />
          ))}
        <SwitchRow
          label="Always show this first"
          checked={prefs.cameraPreview}
          onChange={(cameraPreview) => updatePrefs({ cameraPreview })}
        />
        <div className="modal-actions">
          <button type="button" className="button" onClick={() => onOpenChange(false)}>
            Cancel
          </button>
          <button
            type="button"
            className="button button-primary"
            disabled={!camera}
            onClick={turnOn}
          >
            <CameraIcon /> Turn on
          </button>
        </div>
      </div>
    </Modal>
  );
}

const KINDS: readonly { kind: ScreenKind; name: string; text: string; icon: typeof FileIcon }[] = [
  {
    kind: 'text',
    name: 'Clear text',
    text: 'For documents, websites and code. Small letters stay sharp.',
    icon: FileIcon,
  },
  {
    kind: 'motion',
    name: 'Smooth video',
    text: 'For films and games. Movement stays fluid.',
    icon: PlayIcon,
  },
];

const QUALITY_NAMES = { '720': 'Lighter', '1080': 'Sharp', '1440': 'Best' } as const;

/** Before sharing: what it is for. While sharing: the same choices, which then apply at once. */
export function ScreenDialog({ open, onOpenChange }: DialogProps) {
  const { screenKind, quality, screenSound } = usePrefs();
  const max = useVoice((state) => state.maxQuality);
  const sharing = useVideo((state) => state.screen === 'on');
  const shown = clampQuality(quality, max);
  const qualities = allowedQualities(max);
  const sound = canShareSound();

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={sharing ? 'Your shared screen' : 'Share your screen'}
    >
      <div className="form">
        <fieldset className="field kind-picker">
          <legend>What are you showing?</legend>
          {KINDS.map(({ kind, name, text, icon: KindIcon }) => (
            <label
              key={kind}
              className="kind-option"
              data-selected={screenKind === kind || undefined}
            >
              <KindIcon width={22} height={22} aria-hidden="true" />
              <span>
                <strong>{name}</strong>
                <small>{text}</small>
              </span>
              <input
                type="radio"
                name="screen-kind"
                checked={screenKind === kind}
                onChange={() => updatePrefs({ screenKind: kind })}
              />
            </label>
          ))}
        </fieldset>
        {qualities.length > 1 && (
          <div className="field">
            <span>Picture</span>
            <Segmented
              legend="Picture"
              name="screen-quality"
              options={qualities}
              labels={QUALITY_NAMES}
              value={shown}
              onChange={(picked) => updatePrefs({ quality: picked })}
            />
            <small>{describeEncoding(screenEncoding(screenKind, shown))}</small>
          </div>
        )}
        {sound ? (
          <SwitchRow
            label="Share the sound too"
            description="Works for a browser tab, and on some computers for the whole screen. The next window has a switch for it as well; leave that on."
            checked={screenSound}
            onChange={(checked) => updatePrefs({ screenSound: checked })}
          />
        ) : (
          <p className="voice-note">
            This browser shares the picture only, without sound. Chrome and Edge can also share the
            sound.
          </p>
        )}
        <div className="modal-actions">
          {sharing ? (
            <button type="button" className="button" onClick={() => onOpenChange(false)}>
              Done
            </button>
          ) : (
            <button type="button" className="button" onClick={() => onOpenChange(false)}>
              Cancel
            </button>
          )}
          <button
            type="button"
            className="button button-primary"
            onClick={() => {
              void call.video.shareScreen(sound && screenSound);
              onOpenChange(false);
            }}
          >
            <ScreenIcon /> {sharing ? 'Show something else' : 'Choose what to share'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

interface ButtonProps {
  className: string;
  text?: boolean;
}

export function CameraButton({ className, text = false }: ButtonProps) {
  const offered = useVoice((state) => state.camera);
  const state = useVideo((video) => video.camera);
  const allowed = useVideo((video) => video.canCamera);
  const preview = usePrefs((prefs) => prefs.cameraPreview);
  const [asking, setAsking] = useState(false);
  const dialog = useLinger(asking);
  if (!offered) return null;
  const on = state !== 'off';
  return (
    <>
      <button
        type="button"
        className={className}
        data-on={on || undefined}
        disabled={!on && !allowed}
        aria-label={on ? 'Turn camera off' : 'Turn camera on'}
        title={
          on
            ? 'Stop showing your camera'
            : allowed
              ? 'Let the others see you'
              : 'You cannot use your camera in this channel'
        }
        onClick={() => {
          if (on) call.video.stop('camera');
          else if (preview) setAsking(true);
          else void call.video.startCamera();
        }}
      >
        {on ? <CameraIcon /> : <CameraOffIcon />}
        {text && <span>Camera</span>}
      </button>
      {dialog && <CameraDialog open={asking} onOpenChange={setAsking} />}
    </>
  );
}

export function ScreenButton({ className, text = false }: ButtonProps) {
  const offered = useVoice((state) => state.screen);
  const state = useVideo((video) => video.screen);
  const allowed = useVideo((video) => video.canScreen);
  const [asking, setAsking] = useState(false);
  const dialog = useLinger(asking);
  if (!offered || !canShareScreen()) return null;
  const on = state === 'on';
  return (
    <>
      <button
        type="button"
        className={className}
        data-on={on || undefined}
        disabled={state === 'starting' || (!on && !allowed)}
        aria-label={on ? 'Stop sharing your screen' : 'Share your screen'}
        title={
          on
            ? 'Stop sharing your screen'
            : allowed
              ? 'Show the others your screen or a window'
              : 'You cannot share your screen in this channel'
        }
        onClick={() => {
          if (on) call.video.stop('screen');
          else setAsking(true);
        }}
      >
        {on ? <ScreenOffIcon /> : <ScreenIcon />}
        {text && <span>{on ? 'Stop' : 'Share'}</span>}
      </button>
      {dialog && <ScreenDialog open={asking} onOpenChange={setAsking} />}
    </>
  );
}
