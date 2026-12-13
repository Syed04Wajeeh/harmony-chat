import { Link } from 'react-router';
import { channelPath } from '../lib/paths.js';
import { useApp } from '../store/store.js';
import { useVoice, type CallState } from '../store/voice.js';
import { call } from './current.js';
import { CallEnded, CallTrouble, DeafenButton, MuteButton, TalkButton } from './controls.js';
import { HangUpIcon } from './icons.js';

export const STATE_TEXT: Record<CallState, string> = {
  connecting: 'Connecting…',
  connected: 'In a call',
  reconnecting: 'Reconnecting…',
  ended: 'Call ended',
};

interface Props {
  variant: 'card' | 'strip';
  /** The voice channel itself has the same controls and messages, only bigger. */
  channelOnScreen?: string | null;
}

/**
 * Stays in view wherever the person goes while a call runs: a card above their name in the side
 * bar, or a strip across the top where there is no side bar.
 */
export function VoiceBar({ variant, channelOnScreen = null }: Props) {
  const current = useVoice((state) => state.call);
  const channel = useApp((state) => (current ? state.channels[current.channelId] : undefined));
  if (!current) return null;
  const ended = current.state === 'ended';
  const strip = variant === 'strip';
  const shown = current.channelId === channelOnScreen;
  if (shown && (strip || ended)) return null;
  return (
    <section className={`voice-bar voice-bar-${variant}`} aria-label="Voice call">
      <div className="voice-bar-top">
        <span className="voice-bar-text">
          <strong role="status" data-state={current.state}>
            {STATE_TEXT[current.state]}
          </strong>
          {channel && <Link to={channelPath(channel)}>{channel.name}</Link>}
        </span>
        {!ended && strip && (
          <>
            <MuteButton className="icon-button" />
            <DeafenButton className="icon-button" />
          </>
        )}
        {!ended && (
          <button
            type="button"
            className="icon-button voice-leave"
            aria-label="Leave call"
            title="Leave call"
            onClick={() => void call.leave()}
          >
            <HangUpIcon />
          </button>
        )}
      </div>
      {ended ? (
        <CallEnded />
      ) : (
        <>
          {!strip && (
            <div className="voice-bar-buttons">
              <MuteButton className="button" text />
              <DeafenButton className="button" text />
            </div>
          )}
          {!shown && (
            <>
              <TalkButton />
              <CallTrouble />
            </>
          )}
        </>
      )}
    </section>
  );
}
