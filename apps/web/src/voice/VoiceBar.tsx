import { Link, useNavigate } from 'react-router';
import { channelPath } from '../lib/paths.js';
import { useApp } from '../store/store.js';
import { membersIn, useVoice, type CallState } from '../store/voice.js';
import { call } from './current.js';
import { CallEnded, CallTrouble, DeafenButton, MuteButton, TalkButton } from './controls.js';
import { HangUpIcon } from './icons.js';
import { MiniPlayer } from './MiniPlayer.js';
import { useVideo } from './video.js';
import { CameraButton, ScreenButton } from './VideoButtons.js';

export const STATE_TEXT: Record<CallState, string> = {
  connecting: 'Connecting…',
  connected: 'In a call',
  reconnecting: 'Reconnecting…',
  ended: 'Call ended',
};

/** What has to be known about shared screens wherever someone is in the app. */
function SharedScreens({ channelId }: { channelId: string }) {
  const navigate = useNavigate();
  const me = useApp((state) => state.me?.id);
  const channel = useApp((state) => state.channels[channelId]);
  const users = useApp((state) => state.users);
  const members = useVoice((state) => membersIn(state, channelId));
  const watching = useVideo((state) => state.watching);
  const sharing = useVideo((state) => state.screen === 'on');
  return (
    <>
      {sharing && (
        <div className="voice-bar-share" data-mine>
          <span>The others can see your screen</span>
          <button type="button" className="button" onClick={() => call.video.stop('screen')}>
            Stop
          </button>
        </div>
      )}
      {members
        .filter(({ userId, screen }) => screen && userId !== me && !watching.has(userId))
        .map(({ userId }) => {
          const name = users[userId]?.displayName ?? 'Someone';
          return (
            <div key={userId} className="voice-bar-share">
              <span>{name} is sharing their screen</span>
              <button
                type="button"
                className="button"
                aria-label={`Watch ${name}`}
                onClick={() => {
                  if (channel) void navigate(channelPath(channel));
                  void call.watch(channelId, userId);
                }}
              >
                Watch
              </button>
            </div>
          );
        })}
    </>
  );
}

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
  const cameraOn = useVideo((state) => state.camera !== 'off');
  if (!current) return null;
  const ended = current.state === 'ended';
  const strip = variant === 'strip';
  const live = current.state === 'connected';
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
            {cameraOn && <CameraButton className="icon-button" />}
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
              {live && <CameraButton className="button" text />}
              {live && <ScreenButton className="button" text />}
            </div>
          )}
          {!shown && (
            <>
              <TalkButton />
              <CallTrouble />
              {live && <SharedScreens channelId={current.channelId} />}
              <MiniPlayer />
            </>
          )}
        </>
      )}
    </section>
  );
}
