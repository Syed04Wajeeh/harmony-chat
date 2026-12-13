import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type { ProfileLook } from '@harmony/shared';

export type EffectId = NonNullable<ProfileLook['effect']>;

interface Recipe {
  count: number;
  motion: 'fall' | 'rise' | 'glow' | 'streak';
  /** Smallest and largest size in pixels. */
  size: readonly [number, number];
  /** Shortest and longest flight in seconds. */
  flight: readonly [number, number];
  colors: readonly string[];
  shape: (color: string) => ReactNode;
}

const dot = (color: string) => <circle cx="10" cy="10" r="10" fill={color} />;

const RECIPES: Record<EffectId, Recipe> = {
  petals: {
    count: 16,
    motion: 'fall',
    size: [9, 15],
    flight: [2.6, 4.2],
    colors: ['#ffc2d4', '#f7a1bd', '#ffe0e8'],
    shape: (color) => <path d="M10 0C18 5 18 14 10 20C2 14 2 5 10 0Z" fill={color} />,
  },
  confetti: {
    count: 34,
    motion: 'fall',
    size: [6, 10],
    flight: [1.8, 3],
    colors: ['#ff5f7a', '#ffc94f', '#4bc98a', '#4ba8ff', '#b06bff'],
    shape: (color) => <rect x="3" width="14" height="20" rx="2" fill={color} />,
  },
  snow: {
    count: 30,
    motion: 'fall',
    size: [4, 9],
    flight: [3, 4.6],
    colors: ['#a9cdf0', '#dceeff', '#c3dcf5'],
    shape: dot,
  },
  fireflies: {
    count: 18,
    motion: 'glow',
    size: [8, 16],
    flight: [2, 3.6],
    colors: ['#f2d544', '#c8e04a', '#ffbf3f'],
    shape: (color) => (
      <>
        <circle cx="10" cy="10" r="10" fill={color} opacity="0.3" />
        <circle cx="10" cy="10" r="4.5" fill={color} />
      </>
    ),
  },
  bubbles: {
    count: 18,
    motion: 'rise',
    size: [8, 22],
    flight: [2.6, 4.2],
    colors: ['#7fd0f5', '#8fe3dc', '#a9c4ff'],
    shape: (color) => (
      <>
        <circle
          cx="10"
          cy="10"
          r="9"
          fill={color}
          fillOpacity="0.35"
          stroke={color}
          strokeWidth="1.4"
        />
        <circle cx="6.5" cy="6.5" r="2" fill="#ffffff" />
      </>
    ),
  },
  'shooting-stars': {
    count: 9,
    motion: 'streak',
    size: [60, 110],
    flight: [0.9, 1.5],
    colors: ['#ffd76a', '#8fb8ff', '#ff9fdf'],
    shape: (color) => (
      <>
        <path d="M0 10L18 9.5V10.5Z" fill={color} opacity="0.7" />
        <circle cx="18.2" cy="10" r="0.9" fill={color} />
      </>
    ),
  },
  hearts: {
    count: 16,
    motion: 'rise',
    size: [10, 20],
    flight: [2.4, 4],
    colors: ['#f2557f', '#ff9db5', '#ff7a9c'],
    shape: (color) => <path d="M10 18C-5 8 1-2 10 5C19-2 25 8 10 18Z" fill={color} />,
  },
  embers: {
    count: 28,
    motion: 'rise',
    size: [3, 7],
    flight: [1.8, 3.4],
    colors: ['#ffb04a', '#ff7a2f', '#f2c14a'],
    shape: dot,
  },
};

/** Seconds after opening in which the particles set off. */
const SPREAD = 1.6;

/** The same scatter every time, so a person's effect looks like theirs. */
function scatter(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

const between = ([low, high]: readonly [number, number], at: number) => low + (high - low) * at;

/** Plays once over a profile card, behind its text, and then leaves the page. `still` is a picture of it. */
export function CardEffect({ id, still = false }: { id: EffectId; still?: boolean }) {
  const recipe = RECIPES[id];
  const [playing, setPlaying] = useState(true);
  useEffect(() => {
    if (still) return;
    const timer = setTimeout(() => setPlaying(false), (SPREAD + recipe.flight[1]) * 1000);
    return () => clearTimeout(timer);
  }, [recipe, still]);
  if (!playing) return null;

  return (
    <span className="card-effect" data-effect={id} data-flight={recipe.motion} aria-hidden="true">
      {Array.from({ length: recipe.count }, (_, index) => {
        const random = scatter(index + 1);
        const size = between(recipe.size, random());
        return (
          <svg
            key={index}
            viewBox="0 0 20 20"
            style={
              {
                width: size,
                height: size,
                left: `${String(random() * 96)}%`,
                '--start': `${String(random() * 80)}%`,
                '--sway': `${String(Math.round(random() * 80 - 40))}px`,
                '--turn': `${String(Math.round(random() * 720 - 360))}deg`,
                '--flight': `${String(between(recipe.flight, random()))}s`,
                '--wait': `${String(random() * SPREAD)}s`,
              } as CSSProperties
            }
          >
            {recipe.shape(recipe.colors[index % recipe.colors.length] ?? '')}
          </svg>
        );
      })}
    </span>
  );
}
