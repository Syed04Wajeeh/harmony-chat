import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { ChannelHeader } from '../components/ChannelHeader.js';
import { SettingsIcon, SpeakerIcon } from '../components/Icons.js';
import { useGuildAccess } from '../hooks/usePermission.js';
import { appStore, useApp } from '../store/store.js';
import { membersIn, useVoice } from '../store/voice.js';
import { call } from './current.js';
import { CallEnded, CallTrouble, DeafenButton, MuteButton, TalkButton } from './controls.js';
import { HangUpIcon } from './icons.js';
import { Stage } from './Stage.js';
import { useAwake } from './useAwake.js';
import { useVideo } from './video.js';
import { CameraButton, ScreenButton } from './VideoButtons.js';
import { STATE_TEXT } from './VoiceBar.js';

/** A voice channel on screen. */
export function VoiceRoomView({ channelId }: { channelId: string }) {
  const channel = useApp((state) => state.channels[channelId]);
  const members = useVoice((state) => membersIn(state, channelId));
  const limit = useVoice((state) => state.maxPerChannel);
  const here = useVoice((state) =>
    state.call?.channelId === channelId ? state.call.state : undefined,
  );
  const elsewhere = useVoice(
    ({ call }) => call !== null && call.channelId !== channelId && call.state !== 'ended',
  );
  const access = useGuildAccess(channel?.guildId ?? '', channelId);
  const ref = useRef<HTMLElement>(null);
  const awake = useAwake(ref);
  const full = useVideo((state) => here === 'connected' && state.full);

  useEffect(() => {
    appStore.getState().setActiveChannel(channelId);
    return () => appStore.getState().setActiveChannel(null);
  }, [channelId]);

  // Looking at something else ends full screen; the picture goes on in the small player.
  useEffect(() => () => call.video.full(false), []);
  useEffect(() => {
    if (!full) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) call.video.full(false);
    };
    const onChange = () => {
      if (!document.fullscreenElement) call.video.full(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onChange);
    };
  }, [full]);

  if (!channel) return null;
  const refused = access.loaded && !access.has('connect_voice');
  const packed = !here && members.length >= limit;
  return (
    <section
      ref={ref}
      className="channel-view voice-room"
      data-awake={awake || undefined}
      data-full={full || undefined}
      aria-label={`Voice channel ${channel.name ?? ''}`}
    >
      {!full && <ChannelHeader channel={channel} />}
      <Stage channelId={channelId}>
        <div className="empty-state">
          <SpeakerIcon width={32} height={32} />
          <h2>{here === 'connecting' ? 'Joining…' : 'Nobody is here yet'}</h2>
          <p>The others see in the channel list when you are here, and can join you.</p>
        </div>
      </Stage>
      <div className="voice-controls">
        {here === 'ended' ? (
          <CallEnded />
        ) : here ? (
          <>
            <p className="voice-hint" role="status">
              {here !== 'connected'
                ? STATE_TEXT[here]
                : members.length < 2
                  ? 'You are the only one here for now.'
                  : ''}
            </p>
            <CallTrouble />
            <TalkButton />
            <div className="voice-round-buttons">
              <MuteButton className="voice-round" text />
              <DeafenButton className="voice-round" text />
              <CameraButton className="voice-round" text />
              <ScreenButton className="voice-round" text />
              <Link to="/settings/user/voice" className="voice-round">
                <SettingsIcon />
                <span>Settings</span>
              </Link>
              <button
                type="button"
                className="voice-round voice-leave"
                onClick={() => void call.leave()}
              >
                <HangUpIcon />
                <span>Leave</span>
              </button>
            </div>
          </>
        ) : (
          <>
            {(refused || packed) && (
              <p className="voice-hint">
                {refused
                  ? 'You do not have permission to join this channel.'
                  : `This channel is full (${String(limit)} people). Try again when someone leaves.`}
              </p>
            )}
            <button
              type="button"
              className="button button-primary voice-join"
              disabled={refused || packed}
              onClick={() => void call.join(channelId)}
            >
              <SpeakerIcon /> {elsewhere ? 'Switch to this channel' : 'Join voice'}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
