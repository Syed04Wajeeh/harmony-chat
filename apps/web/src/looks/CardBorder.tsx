import type { CSSProperties, ReactNode } from 'react';
import type { ProfileLook } from '@harmony/shared';

export type BorderId = NonNullable<ProfileLook['border']>;

const COLORS: Record<BorderId, string> = {
  gold: '#fbe7a1, #d99a24, #fff3c4, #b97a1c, #fbe7a1',
  neon: '#ff4fd0, #42e8ff, #ff4fd0',
  aurora: '#3ee6a8, #39a7f0, #9c6bf5, #3ee6a8',
  vines: '#4d9a63, #7fc48a, #3f8456, #4d9a63',
  stitched: '#e8b88a',
  frost: '#f3f9ff, #9fcdf2, #f3f9ff, #b9dcf7, #f3f9ff',
  comic: '#ffcf3f, #ff8f3f, #ffcf3f',
  arcade: '#8a45d0, #e0509a, #f2a53f, #8a45d0',
};

/** One corner, drawn for the top left in a 64 x 64 box and turned for the others. */
const CORNERS: Partial<Record<BorderId, ReactNode>> = {
  gold: (
    <>
      <path d="M0 0H40C26 4 17 8 12.5 12.5C8 17 4 26 0 40Z" fill="#f4c542" />
      <path d="M0 0H26C18 3 12 6 9 9C6 12 3 18 0 26Z" fill="#d99a24" />
      <circle cx="11" cy="11" r="4" fill="#e0476b" />
      <circle cx="9.8" cy="9.8" r="1.2" fill="#ffd0dc" />
    </>
  ),
  vines: (
    <>
      <path
        d="M2 60C4 30 12 14 34 8C44 5 52 4 60 2"
        fill="none"
        stroke="#3f8456"
        strokeWidth="2.5"
      />
      {(
        [
          [4, 42, -10],
          [9, 26, 20],
          [20, 14, 50],
          [38, 7, 80],
        ] as const
      ).map(([x, y, turn], index) => (
        <path
          key={x}
          d="M0 0C2-8 9-11 15-10C15-3 9 3 0 0Z"
          transform={`translate(${String(x)} ${String(y)}) rotate(${String(turn)})`}
          fill={index % 2 ? '#6bb77a' : '#4d9a63'}
        />
      ))}
      {[0, 72, 144, 216, 288].map((turn) => (
        <ellipse
          key={turn}
          cy="-4"
          rx="3.2"
          ry="4.2"
          fill="#f48fb1"
          transform={`translate(13 15) rotate(${String(turn)})`}
        />
      ))}
      <circle cx="13" cy="15" r="2.4" fill="#ffd66b" />
    </>
  ),
  frost: (
    <path
      d="M3 3L42 42M11 11V33M11 11H33M21 21V35M21 21H35M30 30V37M30 30H37M3 20V50M20 3H50"
      stroke="#d9eeff"
      strokeWidth="2"
      strokeLinecap="round"
      fill="none"
    />
  ),
  comic: (
    <g fill="#ffcf3f">
      {[0, 1, 2, 3, 4].flatMap((row) =>
        [0, 1, 2, 3, 4]
          .filter((column) => column + row < 5)
          .map((column) => (
            <circle
              key={`${String(row)}-${String(column)}`}
              cx={9 + column * 9}
              cy={9 + row * 9}
              r={3.8 - (row + column) * 0.65}
            />
          )),
      )}
    </g>
  ),
  arcade: (
    <>
      <path d="M0 0H40V8H24V16H16V24H8V40H0Z" fill="#e0509a" />
      <path d="M0 0H24V8H8V24H0Z" fill="#ffe06b" />
      <rect x="28" y="14" width="6" height="6" fill="#42c8e8" />
      <rect x="14" y="30" width="6" height="6" fill="#42c8e8" />
    </>
  ),
};

/** Lies over the edge of a profile card; the card has to be positioned. */
export function CardBorder({ id }: { id: BorderId }) {
  const corner = CORNERS[id];
  return (
    <span
      className="card-border"
      data-border={id}
      aria-hidden="true"
      style={{ '--ring': COLORS[id] } as CSSProperties}
    >
      <span className="card-border-line" />
      {corner &&
        ['tl', 'tr', 'bl', 'br'].map((place) => (
          <svg key={place} viewBox="0 0 64 64" data-corner={place}>
            {corner}
          </svg>
        ))}
    </span>
  );
}
