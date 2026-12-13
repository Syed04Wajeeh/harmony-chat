import { useEffect, useRef, useState } from 'react';
import { call } from './current.js';
import type { VideoSource } from './engine.js';
import { useVideo } from './video.js';

interface Props {
  userId: string;
  source: VideoSource;
  mirror?: boolean;
}

/** A face may lose its edges to fill the tile, but not half of a phone held upright, or any text. */
const MOST_CROPPED = 1.4;

/** The picture itself. Having it on the page is what makes this device receive it. */
export function VideoView({ userId, source, mirror = false }: Props) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [fill, setFill] = useState(source === 'camera');
  const paused = useVideo((state) =>
    state.videos.some(
      (video) => video.userId === userId && video.source === source && video.paused,
    ),
  );

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const { videoWidth, videoHeight, clientWidth, clientHeight } = element;
      if (videoWidth === 0 || clientHeight === 0 || source === 'screen') return;
      const ratio = videoWidth / videoHeight / (clientWidth / clientHeight);
      setFill(Math.max(ratio, 1 / ratio) <= MOST_CROPPED);
    };
    const onPlaying = () => {
      setPlaying(true);
      measure();
    };
    element.addEventListener('playing', onPlaying);
    element.addEventListener('resize', measure);
    const hide = call.video.show(element, { userId, source });
    return () => {
      hide();
      element.removeEventListener('playing', onPlaying);
      element.removeEventListener('resize', measure);
    };
  }, [userId, source]);

  return (
    <>
      <video
        ref={ref}
        className="voice-video"
        data-mirror={mirror || undefined}
        data-fill={fill || undefined}
        muted
        autoPlay
        playsInline
        disableRemotePlayback
        aria-hidden="true"
      />
      {(!playing || paused) && (
        <span className="voice-video-wait" role="status">
          {paused ? 'Slow connection. The picture comes back by itself.' : 'Loading…'}
        </span>
      )}
    </>
  );
}
