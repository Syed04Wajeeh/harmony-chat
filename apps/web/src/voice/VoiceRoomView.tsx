import type { VoiceMember } from '@harmony/shared';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { Avatar } from '../components/Avatar.js';
import { ChannelHeader } from '../components/ChannelHeader.js';
import { SettingsIcon, SpeakerIcon } from '../components/Icons.js';
import { useGuildAccess } from '../hooks/usePermission.js';
import { appStore, useApp } from '../store/store.js';
import { membersIn, useVoice } from '../store/voice.js';
import { call } from './current.js';
import { CallEnded, CallTrouble, DeafenButton, MuteButton, TalkButton } from './controls.js';
import { HangUpIcon, HeadphonesOffIcon, MicOffIcon } from './icons.js';
import { Person, stateText } from './Person.js';
import { STATE_TEXT } from './VoiceBar.js';

function Tile({ member, channelId }: { member: VoiceMember; channelId: string }) {
  const user = useApp((state) => state.users[member.userId]);
  const isMe = useApp((state) => state.me?.id === member.userId);
  const speaking = useVoice(
    (state) => state.call?.channelId === channelId && state.speaking.has(member.userId),
  );
  if (!user) return null;
  const text = stateText(member, speaking);
  return (
    <li>
      <Person
        member={member}
        channelId={channelId}
        className="voice-tile"
        label={`${user.displayName}: ${text}`}
      >
        <span className="voice-ring" data-speaking={speaking || undefined}>
          <Avatar user={user} size={72} />
        </span>
        <strong>
          {user.displayName}
          {isMe && ' (you)'}
        </strong>
        <small>
          {member.deafened ? (
            <HeadphonesOffIcon width={14} height={14} />
          ) : (
            (member.muted || !member.canSpeak) && <MicOffIcon width={14} height={14} />
          )}
          {text}
        </small>
      </Person>
    </li>
  );
}

/** A voice channel on screen. Step 10 puts camera and screen pictures into the same tiles. */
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

  useEffect(() => {
    appStore.getState().setActiveChannel(channelId);
    return () => appStore.getState().setActiveChannel(null);
  }, [channelId]);

  if (!channel) return null;
  const refused = access.loaded && !access.has('connect_voice');
  const full = !here && members.length >= limit;
  return (
    <section className="channel-view" aria-label={`Voice channel ${channel.name ?? ''}`}>
      <ChannelHeader channel={channel} />
      <div className="voice-stage">
        {members.length > 0 ? (
          <ul className="voice-tiles" aria-label="In this channel">
            {members.map((member) => (
              <Tile key={member.userId} member={member} channelId={channelId} />
            ))}
          </ul>
        ) : (
          <div className="empty-state">
            <SpeakerIcon width={32} height={32} />
            <h2>{here === 'connecting' ? 'Joining…' : 'Nobody is here yet'}</h2>
            <p>The others see in the channel list when you are here, and can join you.</p>
          </div>
        )}
      </div>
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
            {(refused || full) && (
              <p className="voice-hint">
                {refused
                  ? 'You do not have permission to join this channel.'
                  : `This channel is full (${String(limit)} people). Try again when someone leaves.`}
              </p>
            )}
            <button
              type="button"
              className="button button-primary voice-join"
              disabled={refused || full}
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
