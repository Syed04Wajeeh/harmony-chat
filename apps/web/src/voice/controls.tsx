import type { PointerEvent } from 'react';
import { useVoice } from '../store/voice.js';
import { call } from './current.js';
import { HeadphonesIcon, HeadphonesOffIcon, MicIcon, MicOffIcon } from './icons.js';
import { micMessage } from './messages.js';
import { usePrefs } from './prefs.js';

interface Props {
  className: string;
  /** Show the words next to the icon, not only to screen readers. */
  text?: boolean;
}

export function MuteButton({ className, text = false }: Props) {
  const canSpeak = useVoice((state) => state.canSpeak);
  const muted = useVoice((state) => state.muted || state.micProblem !== null);
  const label = canSpeak && !muted ? 'Mute' : 'Unmute';
  return (
    <button
      type="button"
      className={className}
      data-off={muted || !canSpeak || undefined}
      disabled={!canSpeak}
      aria-label={label}
      title={
        !canSpeak
          ? 'You can only listen in this channel'
          : muted
            ? 'Let the others hear you'
            : 'Stop the others from hearing you'
      }
      onClick={() => call.toggleMute()}
    >
      {muted || !canSpeak ? <MicOffIcon /> : <MicIcon />}
      {text && <span>{label}</span>}
    </button>
  );
}

export function DeafenButton({ className, text = false }: Props) {
  const deafened = useVoice((state) => state.deafened);
  const label = deafened ? 'Undeafen' : 'Deafen';
  return (
    <button
      type="button"
      className={className}
      data-off={deafened || undefined}
      aria-label={label}
      title={deafened ? 'Hear the others again' : 'Stop hearing the others (also mutes you)'}
      onClick={() => call.toggleDeafen()}
    >
      {deafened ? <HeadphonesOffIcon /> : <HeadphonesIcon />}
      {text && <span>{label}</span>}
    </button>
  );
}

/** Push to talk with a finger, the mouse or the keyboard. */
export function TalkButton() {
  const mode = usePrefs((prefs) => prefs.mode);
  const key = usePrefs((prefs) => prefs.pushKey.label);
  const talking = useVoice((state) => state.talking);
  const muted = useVoice((state) => state.muted || !state.canSpeak);
  if (mode !== 'push') return null;
  const release = () => call.talk(false);
  return (
    <button
      type="button"
      className="button voice-talk"
      data-talking={talking || undefined}
      disabled={muted}
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        call.talk(true);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) call.talk(true);
      }}
      onKeyUp={release}
      onBlur={release}
    >
      {muted ? (
        'Unmute to talk'
      ) : talking ? (
        'The others hear you'
      ) : (
        <>
          Hold to talk <kbd className="voice-key">{key}</kbd>
        </>
      )}
    </button>
  );
}

/** What stands between this person and a working call, each with one thing to press. */
export function CallTrouble() {
  const needsTap = useVoice((state) => state.needsTap);
  const problem = useVoice((state) => state.micProblem);
  return (
    <>
      {needsTap && (
        <button
          type="button"
          className="button button-primary"
          onClick={() => void call.allowSound()}
        >
          Turn on the sound
        </button>
      )}
      {problem && (
        <div className="voice-trouble" role="alert">
          <p>{micMessage(problem)} You can still listen.</p>
          <button type="button" className="button" onClick={() => call.retryMic()}>
            Try again
          </button>
        </div>
      )}
    </>
  );
}

/** An ended call: why, and a way back in if there is one. */
export function CallEnded() {
  const current = useVoice((state) => state.call);
  if (current?.state !== 'ended') return null;
  return (
    <div className="voice-trouble" role="alert">
      <p>{current.message}</p>
      <div className="voice-trouble-actions">
        {current.retryLabel && (
          <button
            type="button"
            className="button button-primary"
            onClick={() => void call.join(current.channelId)}
          >
            {current.retryLabel}
          </button>
        )}
        <button type="button" className="button" onClick={() => void call.leave()}>
          Close
        </button>
      </div>
    </div>
  );
}
