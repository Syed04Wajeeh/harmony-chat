import type { Gif } from '@harmony/shared';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { PlayIcon } from '../../components/Icons.js';
import { useOnScreen, useStillGifs } from './hooks.js';
import { StarButton } from './StarButton.js';
import { useGifs, useReadyAccess } from './store.js';

const NEAR_PX = 600;

/** A GIF in the chat. It moves only while it is on screen, and not by itself under Reduce motion. */
export function GifCard({ data: gif }: { data: Gif }) {
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const visible = useOnScreen(box, 0);
  // Far away there is no clip in the page, so a long history does not hold dozens of them open.
  const near = useOnScreen(box, NEAR_PX);
  const still = useStillGifs();
  const [choice, setChoice] = useState<boolean | null>(null);
  const [clipFailed, setClipFailed] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  const wanted = choice ?? !still;
  const playing = wanted && visible;
  const clips = [
    { src: gif.webm, type: 'video/webm' },
    { src: gif.mp4, type: 'video/mp4' },
  ].filter((clip) => clip.src !== null);
  const asClip = clips.length > 0 && !clipFailed;

  const canStar = useReadyAccess() !== null;
  const favoritesLoaded = useGifs((state) => state.favorites !== null);
  const loadFavorites = useGifs((state) => state.loadFavorites);
  useEffect(() => {
    if (canStar && !favoritesLoaded) void loadFavorites();
  }, [canStar, favoritesLoaded, loadFavorites]);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (!playing) {
      el.pause();
      return;
    }
    el.play().catch((error: unknown) => {
      // A phone saving power refuses to start by itself; offer the play button instead.
      if (error instanceof DOMException && error.name === 'NotAllowedError') setChoice(false);
    });
  }, [playing, near, asClip]);

  const moving = gif.image ?? gif.still;
  const source = playing ? moving : (gif.still ?? (wanted ? moving : null));
  const missing = !asClip && (imageFailed || !moving);

  return (
    <div
      ref={box}
      className="gif"
      data-playing={playing || undefined}
      style={{ '--w': gif.width, '--h': gif.height } as CSSProperties}
    >
      {missing ? (
        <p className="gif-missing">This GIF is not available any more.</p>
      ) : (
        <button
          type="button"
          className="gif-toggle"
          aria-label={`${wanted ? 'Pause' : 'Play'} GIF: ${gif.title || 'untitled'}`}
          onClick={() => setChoice(!wanted)}
        >
          {near && asClip && (
            <video
              ref={video}
              muted
              loop
              playsInline
              preload={wanted ? 'auto' : 'none'}
              poster={gif.still ?? undefined}
              aria-hidden="true"
            >
              {clips.map((clip, index) => (
                <source
                  key={clip.type}
                  src={clip.src ?? undefined}
                  type={clip.type}
                  // The browser tries them in order, so only the last failure means there is no clip.
                  onError={index === clips.length - 1 ? () => setClipFailed(true) : undefined}
                />
              ))}
            </video>
          )}
          {near && !asClip && source && (
            <img
              src={source}
              alt=""
              referrerPolicy="no-referrer"
              decoding="async"
              onError={() => setImageFailed(true)}
            />
          )}
          {!wanted && (
            <span className="gif-play">
              <PlayIcon width={26} height={26} />
            </span>
          )}
        </button>
      )}
      {canStar && !missing && <StarButton gif={gif} />}
    </div>
  );
}
