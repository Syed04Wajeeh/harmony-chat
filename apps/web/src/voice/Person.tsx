import * as Popover from '@radix-ui/react-popover';
import type { VoiceMember } from '@harmony/shared';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api/client.js';
import { RangeField, SwitchRow } from '../components/settings/controls.js';
import { Modal } from '../components/Overlay.js';
import { useIsDesktop } from '../hooks/useMediaQuery.js';
import { useGuildAccess } from '../hooks/usePermission.js';
import { channelPath } from '../lib/paths.js';
import { attempt } from '../store/actions.js';
import { voiceChannels } from '../store/selectors.js';
import { useApp } from '../store/store.js';
import { call } from './current.js';
import { ScreenIcon } from './icons.js';
import { setVolume, usePrefs, volumeOf } from './prefs.js';
import { useVideo } from './video.js';

/** iPhones leave the volume to the hardware buttons; there, people can only be silenced. */
export function canSetVolume(): boolean {
  const probe = document.createElement('audio');
  probe.volume = 0.5;
  return probe.volume === 0.5;
}

export const stateText = (member: VoiceMember, speaking: boolean): string =>
  [
    soundText(member, speaking),
    ...(member.camera ? ['camera on'] : []),
    ...(member.screen ? ['sharing their screen'] : []),
  ].join(', ');

const soundText = (member: VoiceMember, speaking: boolean): string => {
  if (member.mutedByModerator) return 'Muted by a moderator';
  if (!member.canSpeak) return 'Listening only';
  if (member.deafened) return 'Deafened';
  if (member.muted) return 'Muted';
  return speaking ? 'Speaking' : 'Listening';
};

function ForMe({ userId, name }: { userId: string; name: string }) {
  const volume = usePrefs((prefs) => volumeOf(prefs, userId));
  const [before, setBefore] = useState(volume || 1);
  return (
    <>
      {canSetVolume() && (
        <RangeField
          label="Volume"
          value={Math.round(volume * 100)}
          min={0}
          max={100}
          step={5}
          format={(value) => `${String(value)}%`}
          onChange={(value) => setVolume(userId, value / 100)}
        />
      )}
      <SwitchRow
        label="Mute for me"
        description={`Only you stop hearing ${name}.`}
        checked={volume === 0}
        onChange={(mute) => {
          if (mute) setBefore(volume);
          setVolume(userId, mute ? 0 : before);
        }}
      />
    </>
  );
}

interface ModerationProps {
  member: VoiceMember;
  channelId: string;
  guildId: string;
  close: () => void;
}

function Moderation({ member, channelId, guildId, close }: ModerationProps) {
  const channels = useApp((state) => state.channels);
  const others = voiceChannels(Object.values(channels), guildId).filter((c) => c.id !== channelId);
  return (
    <>
      <SwitchRow
        label="Mute for everyone"
        description="They cannot speak in this server's voice channels until you turn this off."
        checked={member.mutedByModerator}
        onChange={(muted) =>
          void attempt(
            api.moderateVoice(channelId, member.userId, { muted }),
            'Could not change that',
          )
        }
      />
      {(member.camera || member.screen) && (
        <button
          type="button"
          className="button"
          onClick={() => {
            void attempt(
              api.moderateVoice(channelId, member.userId, { stopVideo: true }),
              'Could not turn their video off',
            );
            close();
          }}
        >
          Turn off their{' '}
          {member.camera ? (member.screen ? 'camera and screen' : 'camera') : 'shared screen'}
        </button>
      )}
      {others.length > 0 && (
        <label className="field">
          <span>Move to</span>
          <select
            value=""
            onChange={(event) => {
              void attempt(
                api.moderateVoice(channelId, member.userId, { channelId: event.target.value }),
                'Could not move them',
              );
              close();
            }}
          >
            <option value="" disabled>
              Choose a voice channel
            </option>
            {others.map((channel) => (
              <option key={channel.id} value={channel.id}>
                {channel.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        type="button"
        className="button button-danger-outline"
        onClick={() => {
          void attempt(
            api.disconnectVoice(channelId, member.userId),
            'Could not take them out of the call',
          );
          close();
        }}
      >
        Take out of the call
      </button>
    </>
  );
}

interface PersonProps {
  member: VoiceMember;
  channelId: string;
  className: string;
  label: string;
  children: ReactNode;
}

/** Someone in a call, as a button that opens what you can do about them. */
export function Person({ member, channelId, className, label, children }: PersonProps) {
  const [open, setOpen] = useState(false);
  const desktop = useIsDesktop();
  const name = useApp((state) => state.users[member.userId]?.displayName ?? 'Someone');
  const isMe = useApp((state) => state.me?.id === member.userId);
  const channel = useApp((state) => state.channels[channelId]);
  const watching = useVideo((state) => state.watching.has(member.userId));
  const navigate = useNavigate();
  const guildId = channel?.guildId ?? '';
  const access = useGuildAccess(guildId, channelId);
  const moderator = access.has('moderate_voice');

  if (isMe && !moderator) {
    return (
      <div className={className} aria-label={label} role="group">
        {children}
      </div>
    );
  }
  const controls = (
    <div className="voice-person-menu">
      {!isMe && member.screen && !watching && (
        <button
          type="button"
          className="button button-primary"
          onClick={() => {
            setOpen(false);
            if (channel) void navigate(channelPath(channel));
            void call.watch(channelId, member.userId);
          }}
        >
          <ScreenIcon /> Watch their screen
        </button>
      )}
      {!isMe && <ForMe userId={member.userId} name={name} />}
      {moderator && (
        <Moderation
          member={member}
          channelId={channelId}
          guildId={guildId}
          close={() => setOpen(false)}
        />
      )}
    </div>
  );
  if (!desktop) {
    return (
      <>
        <button
          type="button"
          className={className}
          aria-label={label}
          onClick={() => setOpen(true)}
        >
          {children}
        </button>
        <Modal open={open} onOpenChange={setOpen} title={name} variant="sheet">
          {controls}
        </Modal>
      </>
    );
  }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={className} aria-label={label}>
        {children}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="popover voice-popover"
          sideOffset={6}
          collisionPadding={8}
          aria-label={name}
        >
          <h3>{name}</h3>
          {controls}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
