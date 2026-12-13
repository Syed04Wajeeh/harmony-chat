import { useNavigate } from 'react-router';
import { CloseIcon } from '../components/Icons.js';
import { channelPath } from '../lib/paths.js';
import { useApp } from '../store/store.js';
import { useVoice } from '../store/voice.js';
import { canPopOut } from './capture.js';
import { call } from './current.js';
import type { VideoSource } from './engine.js';
import { PopOutIcon } from './icons.js';
import { popOut } from './PopOut.js';
import { useVideo, videoKey } from './video.js';
import { VideoView } from './VideoView.js';

/** What someone was looking at goes on in small while they read and write elsewhere. */
export function MiniPlayer() {
  const navigate = useNavigate();
  const me = useApp((state) => state.me?.id);
  const key = useVideo(({ focus, watching, popped, videos }) => {
    const [userId, source] = focus?.split(' ') ?? [];
    const large = videos.some((v) => v.userId === userId && v.source === source);
    const [first] = watching;
    const wanted =
      focus && large && (source === 'camera' || watching.has(userId ?? ''))
        ? focus
        : first && videoKey(first, 'screen');
    return wanted && wanted !== popped ? wanted : null;
  });
  const [userId = '', source] = (key?.split(' ') ?? []) as [string?, VideoSource?];
  const name = useApp((state) => state.users[userId]?.displayName ?? 'Someone');
  const channel = useApp((state) => state.channels[useVoice.getState().call?.channelId ?? '']);
  if (!key || !source || !channel || userId === me) return null;
  return (
    <div className="voice-mini">
      <VideoView key={key} userId={userId} source={source} />
      <button
        type="button"
        className="voice-tile-open"
        aria-label={`Back to the ${source === 'screen' ? 'screen' : 'camera'} of ${name}`}
        onClick={() => void navigate(channelPath(channel))}
      />
      <div className="voice-video-controls">
        {canPopOut() && 'documentPictureInPicture' in window && (
          <button
            type="button"
            className="voice-video-button"
            aria-label="Open in a small window"
            title="Open in a small window that stays in front"
            onClick={() => void popOut(userId, source, null).catch(() => undefined)}
          >
            <PopOutIcon />
          </button>
        )}
        <button
          type="button"
          className="voice-video-button"
          aria-label={source === 'screen' ? `Stop watching ${name}` : 'Close the picture'}
          title={source === 'screen' ? 'Stop watching' : 'Close'}
          onClick={() =>
            source === 'screen' ? call.video.unwatch(userId) : call.video.focus(null)
          }
        >
          <CloseIcon />
        </button>
      </div>
    </div>
  );
}
