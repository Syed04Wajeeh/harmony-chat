import { createRoot } from 'react-dom/client';
import { useApp } from '../store/store.js';
import { MuteButton } from './controls.js';
import { call } from './current.js';
import type { VideoSource } from './engine.js';
import { useVideo, videoKey } from './video.js';
import { VideoView } from './VideoView.js';

declare global {
  interface Window {
    documentPictureInPicture?: {
      requestWindow: (options: { width: number; height: number }) => Promise<Window>;
    };
  }
}

const SIZE = { width: 560, height: 315 };

function PopOutView({ userId, source }: { userId: string; source: VideoSource }) {
  const name = useApp((state) => state.users[userId]?.displayName ?? 'Someone');
  const mine = useApp((state) => state.me?.id === userId);
  const mirror = useVideo((state) => state.mirror);
  return (
    <main className="voice-popout">
      <VideoView userId={userId} source={source} mirror={mine && source === 'camera' && mirror} />
      <div className="voice-popout-bar">
        <strong>{name}</strong>
        <MuteButton className="voice-video-button" />
      </div>
    </main>
  );
}

/** The small window shows the app's own look, so it needs the app's own styles. */
function dress(target: Document): void {
  for (const node of document.querySelectorAll('link[rel="stylesheet"], style')) {
    target.head.append(node.cloneNode(true));
  }
  for (const { name, value } of document.documentElement.attributes) {
    target.documentElement.setAttribute(name, value);
  }
}

/**
 * Puts a picture into a small window that stays in front of other programs. Must be called from a
 * click. `element` is for browsers that can only do it with a bare video.
 */
export async function popOut(
  userId: string,
  source: VideoSource,
  element: HTMLVideoElement | null,
): Promise<void> {
  const pip = window.documentPictureInPicture;
  if (!pip) {
    await element?.requestPictureInPicture();
    return;
  }
  const small = await pip.requestWindow(SIZE);
  const key = videoKey(userId, source);
  call.video.full(false);
  small.document.title = document.title;
  dress(small.document);
  const root = createRoot(small.document.body);
  root.render(<PopOutView userId={userId} source={source} />);
  useVideo.setState({ popped: key });
  const off = useVideo.subscribe((state) => {
    if (state.popped !== key) small.close();
  });
  small.addEventListener('pagehide', () => {
    off();
    root.unmount();
    if (useVideo.getState().popped === key) useVideo.setState({ popped: null });
  });
}
