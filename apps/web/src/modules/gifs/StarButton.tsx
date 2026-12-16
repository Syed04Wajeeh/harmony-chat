import type { Gif } from '@harmony/shared';
import { StarIcon } from '../../components/Icons.js';
import { useGifs } from './store.js';

/** Adds the GIF to the person's favorites, or takes it out. */
export function StarButton({ gif }: { gif: Gif }) {
  const starred = useGifs(
    (state) => state.favorites?.some((item) => item.slug === gif.slug) ?? false,
  );
  const toggle = useGifs((state) => state.toggleFavorite);
  const label = starred ? 'Remove from favorites' : 'Add to favorites';
  return (
    <button
      type="button"
      className="gif-star"
      aria-pressed={starred}
      aria-label={label}
      title={label}
      onClick={() => void toggle(gif)}
    >
      <StarIcon width={18} height={18} />
    </button>
  );
}
