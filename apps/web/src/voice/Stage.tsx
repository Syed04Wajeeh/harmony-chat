import type { VoiceMember } from '@harmony/shared';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Avatar } from '../components/Avatar.js';
import { CloseIcon, DashboardIcon, EyeIcon, SettingsIcon } from '../components/Icons.js';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../components/Menu.js';
import { useCoarsePointer } from '../hooks/useMediaQuery.js';
import { useLinger } from '../hooks/useLinger.js';
import { useApp } from '../store/store.js';
import { membersIn, useVoice } from '../store/voice.js';
import { canPopOut } from './capture.js';
import { call } from './current.js';
import type { VideoSource } from './engine.js';
import {
  ExitFullScreenIcon,
  FlipIcon,
  FullScreenIcon,
  HeadphonesOffIcon,
  MicOffIcon,
  PopOutIcon,
  ScreenIcon,
  SoundIcon,
  SoundOffIcon,
} from './icons.js';
import { focused, grid, type Box } from './layout.js';
import { canSetVolume, Person, stateText } from './Person.js';
import { popOut } from './PopOut.js';
import { setVolume, streamKey, updatePrefs, usePrefs, volumeOf } from './prefs.js';
import { useVideo, videoKey } from './video.js';
import { ScreenDialog } from './VideoButtons.js';
import { VideoView } from './VideoView.js';

/** Faces alone do not need a whole screen. */
const MAX_FACE_WIDTH = 320;

function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

interface VideoControlsProps {
  userId: string;
  source: VideoSource;
  name: string;
  mine: boolean;
  /** Finds the element for browsers that can only pop out a bare video. */
  element: () => HTMLVideoElement | null;
}

function VideoControls({ userId, source, name, mine, element }: VideoControlsProps) {
  const full = useVideo((state) => state.full);
  const popped = useVideo((state) => state.popped === videoKey(userId, source));
  const sound = useVideo(
    (state) =>
      source === 'screen' &&
      state.videos.some((v) => v.userId === userId && v.source === 'screen' && v.sound),
  );
  const volume = usePrefs((prefs) => volumeOf(prefs, streamKey(userId)));
  const saveData = usePrefs((prefs) => prefs.saveData);
  const screen = source === 'screen';
  return (
    <div className="voice-video-controls">
      {sound && (
        <span className="voice-video-volume">
          <button
            type="button"
            className="voice-video-button"
            aria-label={volume === 0 ? 'Turn on the sound of this screen' : 'Mute this screen'}
            onClick={() => setVolume(streamKey(userId), volume === 0 ? 1 : 0)}
          >
            {volume === 0 ? <SoundOffIcon /> : <SoundIcon />}
          </button>
          {canSetVolume() && (
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              aria-label="Volume of this screen"
              value={Math.round(volume * 100)}
              onChange={(event) => setVolume(streamKey(userId), Number(event.target.value) / 100)}
            />
          )}
        </span>
      )}
      {!mine && (
        <Menu>
          <MenuTrigger
            className="voice-video-button"
            aria-label="Picture quality"
            title="Picture quality"
          >
            <SettingsIcon />
          </MenuTrigger>
          <MenuContent align="end">
            <MenuItem checked={!saveData} onSelect={() => updatePrefs({ saveData: false })}>
              Best picture
            </MenuItem>
            <MenuItem checked={saveData} onSelect={() => updatePrefs({ saveData: true })}>
              Save data
            </MenuItem>
          </MenuContent>
        </Menu>
      )}
      {!mine && !popped && canPopOut() && (
        <button
          type="button"
          className="voice-video-button"
          aria-label="Open in a small window"
          title="Open in a small window that stays in front"
          onClick={() => void popOut(userId, source, element()).catch(() => undefined)}
        >
          <PopOutIcon />
        </button>
      )}
      <button
        type="button"
        className="voice-video-button"
        aria-label={full ? 'Leave full screen' : 'Full screen'}
        title={full ? 'Leave full screen' : 'Full screen'}
        onClick={() => call.video.full(!full)}
      >
        {full ? <ExitFullScreenIcon /> : <FullScreenIcon />}
      </button>
      {!full && (
        <button
          type="button"
          className="voice-video-button"
          aria-label="Show everyone"
          title="Show everyone at the same size"
          onClick={() => call.video.focus(null)}
        >
          <DashboardIcon />
        </button>
      )}
      {screen && !mine && (
        <button
          type="button"
          className="voice-video-button"
          aria-label={`Stop watching ${name}`}
          title="Stop watching"
          onClick={() => call.video.unwatch(userId)}
        >
          <CloseIcon />
        </button>
      )}
    </div>
  );
}

function Viewers({ userId, channelId }: { userId: string; channelId: string }) {
  const members = useVoice((state) => membersIn(state, channelId));
  const users = useApp((state) => state.users);
  const names = members
    .filter((member) => member.watching.includes(userId))
    .map((member) => users[member.userId]?.displayName ?? 'Someone');
  if (names.length === 0) return <span className="voice-viewers">Nobody is watching yet</span>;
  return (
    <Menu>
      <MenuTrigger
        className="voice-viewers"
        aria-label={`${String(names.length)} watching: ${names.join(', ')}`}
      >
        <EyeIcon width={16} height={16} /> {names.length}
      </MenuTrigger>
      <MenuContent align="start" className="menu voice-viewer-list">
        <strong>Watching now</strong>
        {names.map((name, index) => (
          <span key={index}>{name}</span>
        ))}
      </MenuContent>
    </Menu>
  );
}

const LiveBadge = () => <span className="voice-live">Live</span>;

interface TileProps {
  member: VoiceMember;
  channelId: string;
  box: Box;
  large: boolean;
  hidden: boolean;
  /** The small ones show only the most necessary. */
  small: boolean;
}

function TileFrame({
  box,
  large,
  hidden,
  speaking = false,
  children,
}: Pick<TileProps, 'box' | 'large' | 'hidden'> & { speaking?: boolean; children: ReactNode }) {
  return (
    <li
      className="voice-tile-place"
      style={box}
      data-large={large || undefined}
      data-speaking={speaking || undefined}
      hidden={hidden}
    >
      {children}
    </li>
  );
}

function Label({
  member,
  speaking,
  small,
}: {
  member: VoiceMember;
  speaking: boolean;
  small: boolean;
}) {
  const name = useApp((state) => state.users[member.userId]?.displayName ?? 'Someone');
  const isMe = useApp((state) => state.me?.id === member.userId);
  return (
    <>
      {member.deafened ? (
        <HeadphonesOffIcon width={16} height={16} />
      ) : (
        (member.muted || !member.canSpeak) && <MicOffIcon width={16} height={16} />
      )}
      <strong>
        {name}
        {isMe && ' (you)'}
      </strong>
      {!small && <small className="sr-only">{stateText(member, speaking)}</small>}
    </>
  );
}

function PersonTile({ member, channelId, box, large, hidden, small }: TileProps) {
  const ref = useRef<HTMLDivElement>(null);
  const user = useApp((state) => state.users[member.userId]);
  const isMe = useApp((state) => state.me?.id === member.userId);
  const inside = useVoice((state) => state.call?.channelId === channelId);
  const speaking = useVoice((state) => inside && state.speaking.has(member.userId));
  const video = useVideo((state) => inside && hasCamera(state, member.userId, isMe));
  const mirror = useVideo((state) => state.mirror);
  const popped = useVideo((state) => state.popped === videoKey(member.userId, 'camera'));
  const touch = useCoarsePointer();
  if (!user) return null;
  const key = videoKey(member.userId, 'camera');
  const text = stateText(member, speaking);
  const label = `${user.displayName}: ${text}`;

  if (!video) {
    const size = small ? (box.height < 90 ? 28 : 40) : box.width < 220 ? 56 : 72;
    return (
      <TileFrame box={box} large={large} hidden={hidden} speaking={speaking}>
        <Person member={member} channelId={channelId} className="voice-tile" label={label}>
          <span className="voice-ring" data-speaking={speaking || undefined}>
            <Avatar user={user} size={size} />
          </span>
          <span className="voice-tile-name">
            <Label member={member} speaking={speaking} small={small} />
          </span>
        </Person>
      </TileFrame>
    );
  }
  return (
    <TileFrame box={box} large={large} hidden={hidden} speaking={speaking}>
      <div className="voice-tile voice-tile-video" ref={ref}>
        {popped ? (
          <PoppedOut />
        ) : (
          <VideoView userId={member.userId} source="camera" mirror={isMe && mirror} />
        )}
        {!large && (
          <button
            type="button"
            className="voice-tile-open"
            aria-label={`Show ${user.displayName} large`}
            onClick={() => call.video.focus(key)}
          />
        )}
        <div className="voice-tile-bottom">
          <Person member={member} channelId={channelId} className="voice-name" label={label}>
            <Label member={member} speaking={speaking} small={small} />
          </Person>
        </div>
        {isMe && touch && !small && (
          <button
            type="button"
            className="voice-video-button voice-flip"
            aria-label="Use the other camera"
            onClick={() => void call.video.flip()}
          >
            <FlipIcon />
          </button>
        )}
        {large && (
          <VideoControls
            userId={member.userId}
            source="camera"
            name={user.displayName}
            mine={isMe}
            element={() => ref.current?.querySelector('video') ?? null}
          />
        )}
      </div>
    </TileFrame>
  );
}

function PoppedOut() {
  return (
    <div className="voice-card">
      <PopOutIcon width={28} height={28} />
      <p>Playing in its own window</p>
      <button type="button" className="button" onClick={() => useVideo.setState({ popped: null })}>
        Bring it back
      </button>
    </div>
  );
}

/** This person's own shared screen: proof that it is on, and who is looking. */
function MyScreen({ small, userId }: { small: boolean; userId: string }) {
  const everything = useVideo((state) => state.screenIsEverything);
  const [open, setOpen] = useState(false);
  const dialog = useLinger(open);
  return (
    <>
      {everything ? (
        <div className="voice-card">
          <ScreenIcon width={28} height={28} />
          <p>{small ? 'Your screen' : 'You are sharing your whole screen'}</p>
        </div>
      ) : (
        <VideoView userId={userId} source="screen" />
      )}
      {!small && (
        <div className="voice-own-actions">
          <button type="button" className="button" onClick={() => setOpen(true)}>
            <SettingsIcon /> Change
          </button>
          <button
            type="button"
            className="button button-danger"
            onClick={() => call.video.stop('screen')}
          >
            Stop sharing
          </button>
        </div>
      )}
      {dialog && <ScreenDialog open={open} onOpenChange={setOpen} />}
    </>
  );
}

function ScreenTile({ member, channelId, box, large, hidden, small }: TileProps) {
  const ref = useRef<HTMLDivElement>(null);
  const { userId } = member;
  const user = useApp((state) => state.users[userId]);
  const isMe = useApp((state) => state.me?.id === userId);
  const inside = useVoice((state) => state.call?.channelId === channelId);
  const key = videoKey(userId, 'screen');
  const watching = useVideo((state) => inside && state.watching.has(userId));
  const popped = useVideo((state) => state.popped === key);
  if (!user) return null;
  const mine = isMe && inside;
  return (
    <TileFrame box={box} large={large} hidden={hidden}>
      <div className="voice-tile voice-tile-video" data-screen ref={ref}>
        {mine ? (
          <MyScreen small={small} userId={userId} />
        ) : popped ? (
          <PoppedOut />
        ) : watching ? (
          <VideoView userId={userId} source="screen" />
        ) : (
          <div className="voice-card">
            {!small && box.height >= 200 && <Avatar user={user} size={48} />}
            {!small && <p>{user.displayName} is sharing their screen</p>}
            <button
              type="button"
              className="button button-primary"
              aria-label={`Watch ${user.displayName}`}
              onClick={() => void call.watch(channelId, userId)}
            >
              Watch
            </button>
          </div>
        )}
        {!large && (watching || mine) && (
          <button
            type="button"
            className="voice-tile-open"
            aria-label={`Show the screen of ${user.displayName} large`}
            onClick={() => call.video.focus(key)}
          />
        )}
        <div className="voice-tile-bottom">
          <LiveBadge />
          {!small && (watching || mine) && (
            <span className="voice-name">
              <ScreenIcon width={16} height={16} />
              <strong>{mine ? 'Your screen' : user.displayName}</strong>
            </span>
          )}
          {!small && <Viewers userId={userId} channelId={channelId} />}
        </div>
        {large && watching && (
          <VideoControls
            userId={userId}
            source="screen"
            name={user.displayName}
            mine={mine}
            element={() => ref.current?.querySelector('video') ?? null}
          />
        )}
        {large && mine && (
          <div className="voice-video-controls">
            <button
              type="button"
              className="voice-video-button"
              aria-label="Show everyone"
              title="Show everyone at the same size"
              onClick={() => call.video.focus(null)}
            >
              <DashboardIcon />
            </button>
          </div>
        )}
      </div>
    </TileFrame>
  );
}

type Videos = ReturnType<typeof useVideo.getState>;
const sends = (state: Videos, userId: string, source: VideoSource) =>
  state.videos.some((video) => video.userId === userId && video.source === source);
const hasCamera = (state: Videos, userId: string, isMe: boolean) =>
  isMe ? state.camera === 'on' : sends(state, userId, 'camera');

interface Tile {
  key: string;
  source: VideoSource;
  member: VoiceMember;
}

/** Everyone in a voice channel with their pictures, fitted into the space there is. */
export function Stage({ channelId, children }: { channelId: string; children: ReactNode }) {
  const [ref, size] = useSize();
  const me = useApp((state) => state.me?.id);
  const members = useVoice((state) => membersIn(state, channelId));
  const inside = useVoice(
    ({ call: current }) => current?.channelId === channelId && current.state !== 'ended',
  );
  const videos = useVideo();

  const shares = (member: VoiceMember) =>
    !inside
      ? member.screen
      : member.userId === me
        ? videos.screen === 'on'
        : sends(videos, member.userId, 'screen');
  const tiles: Tile[] = [
    ...members.filter(shares).map((member) => ({
      key: videoKey(member.userId, 'screen'),
      source: 'screen' as const,
      member,
    })),
    ...members.map((member) => ({
      key: videoKey(member.userId, 'camera'),
      source: 'camera' as const,
      member,
    })),
  ];
  const pictures =
    inside && members.some((member) => hasCamera(videos, member.userId, member.userId === me));
  const focus = inside ? tiles.findIndex((tile) => tile.key === videos.focus) : -1;
  const full = videos.full && focus >= 0;
  const layout = full
    ? { boxes: tiles.map(() => ({ left: 0, top: 0, ...size })), height: size.height }
    : focus >= 0
      ? focused(tiles.length, focus, size)
      : grid(
          tiles.length,
          size,
          pictures || tiles.length > members.length ? undefined : MAX_FACE_WIDTH,
        );

  return (
    <div className="voice-stage">
      <div className="voice-space" ref={ref}>
        {members.length === 0 ? (
          children
        ) : (
          <ul
            className="voice-tiles"
            aria-label="In this channel"
            style={{ height: layout.height }}
            data-focused={focus >= 0 || undefined}
          >
            {size.width > 0 &&
              tiles.map((tile, index) => {
                const box = layout.boxes[index];
                if (!box) return null;
                const Kind = tile.source === 'screen' ? ScreenTile : PersonTile;
                return (
                  <Kind
                    key={tile.key}
                    member={tile.member}
                    channelId={channelId}
                    box={box}
                    large={index === focus}
                    hidden={full && index !== focus}
                    small={focus >= 0 && index !== focus}
                  />
                );
              })}
          </ul>
        )}
      </div>
    </div>
  );
}
