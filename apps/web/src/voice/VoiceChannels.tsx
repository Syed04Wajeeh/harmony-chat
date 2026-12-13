import type { ChannelSummary, VoiceMember } from '@harmony/shared';
import { NavLink } from 'react-router';
import { Avatar } from '../components/Avatar.js';
import { LockIcon, SpeakerIcon } from '../components/Icons.js';
import { channelPath } from '../lib/paths.js';
import { voiceChannels } from '../store/selectors.js';
import { useApp } from '../store/store.js';
import { membersIn, useVoice } from '../store/voice.js';
import { call } from './current.js';
import { CameraIcon, HeadphonesOffIcon, MicOffIcon } from './icons.js';
import { Person, stateText } from './Person.js';

function Occupant({ member, channelId }: { member: VoiceMember; channelId: string }) {
  const user = useApp((state) => state.users[member.userId]);
  const speaking = useVoice(
    (state) => state.call?.channelId === channelId && state.speaking.has(member.userId),
  );
  if (!user) return null;
  return (
    <li>
      <Person
        member={member}
        channelId={channelId}
        className="voice-occupant"
        label={`${user.displayName}: ${stateText(member, speaking)}`}
      >
        <span className="voice-ring" data-speaking={speaking || undefined}>
          <Avatar user={user} size={24} />
        </span>
        <span className="channel-name">{user.displayName}</span>
        {member.screen && <span className="voice-live">Live</span>}
        {member.camera && <CameraIcon width={16} height={16} />}
        {member.deafened ? (
          <HeadphonesOffIcon width={16} height={16} />
        ) : (
          (member.muted || !member.canSpeak) && <MicOffIcon width={16} height={16} />
        )}
      </Person>
    </li>
  );
}

function VoiceChannelItem({ channel, active }: { channel: ChannelSummary; active: boolean }) {
  const members = useVoice((state) => membersIn(state, channel.id));
  const limit = useVoice((state) => state.maxPerChannel);
  const inside = useVoice(
    (state) => state.call?.channelId === channel.id && state.call.state !== 'ended',
  );
  const full = members.length >= limit && !inside;
  return (
    <li>
      <NavLink
        to={channelPath(channel)}
        className="channel-link"
        data-harmony="channel-link"
        data-inside={inside || undefined}
        aria-current={active ? 'page' : undefined}
        title={inside ? undefined : full ? 'This channel is full' : 'Click to join'}
        onClick={(event) => {
          // Opening it in a new tab is only looking.
          if (full || event.metaKey || event.ctrlKey || event.shiftKey) return;
          void call.join(channel.id);
        }}
      >
        {channel.isPrivate ? (
          <LockIcon width={18} height={18} />
        ) : (
          <SpeakerIcon width={18} height={18} />
        )}
        <span className="channel-name">{channel.name}</span>
        {full && <span className="voice-full">Full</span>}
      </NavLink>
      {members.length > 0 && (
        <ul className="voice-occupants" aria-label={`In ${channel.name ?? 'this channel'}`}>
          {members.map((member) => (
            <Occupant key={member.userId} member={member} channelId={channel.id} />
          ))}
        </ul>
      )}
    </li>
  );
}

interface Props {
  guildId: string;
  activeChannelId: string | null;
}

/** The voice part of the channel list: every voice channel with the people in it. */
export function VoiceChannels({ guildId, activeChannelId }: Props) {
  const channels = useApp((state) => state.channels);
  const list = voiceChannels(Object.values(channels), guildId);
  if (list.length === 0) return null;
  return (
    <>
      <div className="channel-group-header">
        <span>Voice channels</span>
      </div>
      <ul>
        {list.map((channel) => (
          <VoiceChannelItem
            key={channel.id}
            channel={channel}
            active={channel.id === activeChannelId}
          />
        ))}
      </ul>
    </>
  );
}
