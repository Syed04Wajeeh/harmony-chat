import { useEffect, useRef, useState } from 'react';
import type { MicProblem } from '../store/voice.js';
import { isSelfie, openCamera } from './capture.js';
import { cameraMessage, micProblem } from './messages.js';
import { usePrefs } from './prefs.js';
import { CAMERA } from './quality.js';

interface Props {
  /** The open camera, or null while there is none. It stops with the preview: keep a clone. */
  onOpened: (track: MediaStreamTrack | null) => void;
}

/** What the others would see; nothing leaves the device. */
export function CameraPreview({ onOpened }: Props) {
  const cameraId = usePrefs((prefs) => prefs.cameraId);
  const facing = usePrefs((prefs) => prefs.facing);
  const ref = useRef<HTMLVideoElement>(null);
  const opened = useRef(onOpened);
  const [problem, setProblem] = useState<MicProblem | null>(null);
  const [mirror, setMirror] = useState(true);
  const [ready, setReady] = useState(false);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    opened.current = onOpened;
  }, [onOpened]);

  useEffect(() => {
    let track: MediaStreamTrack | null = null;
    let gone = false;
    openCamera(CAMERA, { deviceId: cameraId, facing }).then(
      (camera) => {
        if (gone) return camera.stop();
        track = camera;
        setProblem(null);
        setMirror(isSelfie(camera));
        if (ref.current) ref.current.srcObject = new MediaStream([camera]);
        opened.current(camera);
      },
      (error: unknown) => {
        if (!gone) setProblem(micProblem(error));
      },
    );
    return () => {
      gone = true;
      track?.stop();
      opened.current(null);
    };
  }, [cameraId, facing, tries]);

  return (
    <div className="voice-preview">
      <video
        ref={ref}
        className="voice-video"
        data-mirror={mirror || undefined}
        muted
        autoPlay
        playsInline
        aria-label="Your camera"
        onPlaying={() => setReady(true)}
      />
      {problem ? (
        <div className="voice-video-wait" role="alert">
          <p>{cameraMessage(problem)}</p>
          <button type="button" className="button" onClick={() => setTries((count) => count + 1)}>
            Try again
          </button>
        </div>
      ) : (
        !ready && (
          <span className="voice-video-wait" role="status">
            Your browser may ask to use the camera. Choose Allow.
          </span>
        )
      )}
    </div>
  );
}
