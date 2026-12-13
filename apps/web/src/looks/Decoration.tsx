import type { CSSProperties, ReactNode } from 'react';
import type { ProfileLook } from '@harmony/shared';

export type DecorationId = NonNullable<ProfileLook['decoration']>;

/**
 * Artwork is drawn for Harmony, in a 120 x 120 box in which the avatar fills 10..110. Avatars can be
 * round, rounded or square (a theme decides), so nothing relies on the corners being empty or full.
 */
const mirrored = (half: ReactNode) => (
  <>
    {half}
    <g transform="translate(120 0) scale(-1 1)">{half}</g>
  </>
);

const at = (degrees: number, radius: number): [number, number] => [
  60 + radius * Math.cos((degrees * Math.PI) / 180),
  60 + radius * Math.sin((degrees * Math.PI) / 180),
];

const HEART = 'M0 5C-9-1-6-9 0-4C6-9 9-1 0 5Z';
const STAR = 'M0-7L1.8-1.8L7 0L1.8 1.8L0 7L-1.8 1.8L-7 0L-1.8-1.8Z';

function Flower({ x, y, size, color }: { x: number; y: number; size: number; color: string }) {
  return (
    <g transform={`translate(${String(x)} ${String(y)}) scale(${String(size)})`}>
      {[0, 72, 144, 216, 288].map((turn) => (
        <ellipse
          key={turn}
          cy="-5.4"
          rx="4.4"
          ry="5.6"
          fill={color}
          transform={`rotate(${String(turn)})`}
        />
      ))}
      <circle r="3.4" fill="#ffd66b" />
    </g>
  );
}

const ART: Partial<Record<DecorationId, ReactNode>> = {
  cat: mirrored(
    <g className="deco-twitch" style={{ transformOrigin: '34px 26px' }}>
      <path
        d="M16 40C13 22 14 6 18-2C20-5 23-5 26-3C36 3 46 10 52 18C40 20 26 28 16 40Z"
        fill="#4a4358"
      />
      <path d="M22 28C20 18 20 10 22 5C30 9 37 14 42 18C34 20 28 23 22 28Z" fill="#f2a2b6" />
    </g>,
  ),
  bunny: (
    <>
      <g className="deco-twitch" style={{ transformOrigin: '42px 22px' }}>
        <path
          d="M30 26C20 2 22-16 32-17C43-18 50 2 52 20C45 19 37 21 30 26Z"
          fill="#f7f1ec"
          stroke="#d9cbc4"
          strokeWidth="1.5"
        />
        <path d="M35 19C28 2 29-9 33-9C38-9 43 5 45 17C42 17 38 18 35 19Z" fill="#f5b3c3" />
      </g>
      <path
        d="M68 20C70 0 78-17 89-16C104-14 112 2 110 14C109 20 103 20 99 15C95 9 92 8 90 11C88 15 89 20 90 26C83 21 75 19 68 20Z"
        fill="#f7f1ec"
        stroke="#d9cbc4"
        strokeWidth="1.5"
      />
      <path
        d="M75 17C77 4 82-8 88-8C93-7 97-3 98 2C90 0 84 8 83 19C80 18 77 17 75 17Z"
        fill="#f5b3c3"
      />
    </>
  ),
  horns: mirrored(
    <>
      <path d="M24 34C8 26 4 8 12-8C15 6 24 13 42 15C38 22 31 28 24 34Z" fill="#d6384c" />
      <path d="M24 34C14 27 9 14 11 2C16 14 24 20 36 22C32 27 28 31 24 34Z" fill="#a3223a" />
      <path d="M12-8C10 0 11 5 14 9C17 10 18 8 17 5C14 1 12-3 12-8Z" fill="#ff8f8f" />
    </>,
  ),
  crown: (
    <g className="deco-bob">
      <path
        d="M30 20L24-9C24-12 27-13 29-11L43 3L57-15C59-17 61-17 63-15L77 3L91-11C93-13 96-12 96-9L90 20C80 15 40 15 30 20Z"
        fill="#f4c542"
      />
      <path d="M30 20L28 10C42 5 78 5 92 10L90 20C80 15 40 15 30 20Z" fill="#d99a24" />
      <circle cx="60" cy="10" r="4" fill="#e0476b" />
      <circle cx="43" cy="11.5" r="2.8" fill="#4fb3e8" />
      <circle cx="77" cy="11.5" r="2.8" fill="#4fb3e8" />
      <path d="M59-9L47 5L52 4Z" fill="#fff1b0" />
    </g>
  ),
  halo: (
    <g className="deco-bob" fill="none" strokeLinecap="round">
      <ellipse cx="60" cy="1" rx="33" ry="9" stroke="#ffdf7e" strokeWidth="10" opacity="0.3" />
      <ellipse cx="60" cy="1" rx="33" ry="9" stroke="#f5c84b" strokeWidth="5" />
      <path d="M30-2A33 9 0 0 1 70-7" stroke="#fff4c6" strokeWidth="2" />
    </g>
  ),
  flowers: (
    <>
      {[-158, -138, -116, -92, -68, -46, -24].map((turn, index) => {
        const [x, y] = at(turn, 51);
        return (
          <ellipse
            key={turn}
            cx={x}
            cy={y}
            rx="8"
            ry="4"
            fill={index % 2 ? '#4d9a63' : '#6bb77a'}
            transform={`rotate(${String(turn + 50)} ${String(x)} ${String(y)})`}
          />
        );
      })}
      {(
        [
          [-150, 0.95, '#f48fb1'],
          [-128, 1.1, '#fff3e6'],
          [-104, 1.3, '#f7a072'],
          [-76, 1.25, '#f48fb1'],
          [-52, 1.1, '#b79cf0'],
          [-30, 0.95, '#fff3e6'],
        ] as const
      ).map(([turn, size, color]) => {
        const [x, y] = at(turn, 52);
        return <Flower key={turn} x={x} y={y} size={size} color={color} />;
      })}
    </>
  ),
  leaves: mirrored(
    <>
      {[104, 120, 136, 152, 168, 184, 200].map((turn, index) => {
        const [x, y] = at(turn, 53);
        return (
          <g key={turn} transform={`translate(${String(x)} ${String(y)}) rotate(${String(turn)})`}>
            <path d="M-2-2C0 6 6 13 13 14C14 6 8-2-2-2Z" fill={index % 2 ? '#e5b94a' : '#f2cf6c'} />
            <path d="M-2 0C-7 5-9 12-7 18C-1 14 1 7-2 0Z" fill="#c9962f" />
          </g>
        );
      })}
    </>,
  ),
  headphones: (
    <>
      <path
        d="M9 60C7 20 24 3 60 3C96 3 113 20 111 60"
        fill="none"
        stroke="#2f3442"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <path
        d="M16 34C23 14 38 5 60 5"
        fill="none"
        stroke="#6f7a94"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {mirrored(
        <>
          <rect x="-3" y="46" width="19" height="36" rx="9" fill="#2f3442" />
          <rect x="0" y="51" width="6" height="26" rx="3" fill="#58e0c0" className="deco-pulse" />
        </>,
      )}
    </>
  ),
  frost: (
    <>
      <path
        d="M8 42C6 14 26-1 60-1C94-1 114 14 112 42C109 51 103 49 102 40C100 30 94 29 91 35C88 43 82 42 80 32C78 23 71 23 69 29C66 38 58 37 56 27C54 20 47 21 45 28C43 37 36 38 33 31C30 24 24 27 21 37C18 49 11 52 8 42Z"
        fill="#f3f9ff"
      />
      <path
        d="M12 38C12 18 30 4 60 4C80 4 98 11 106 26C94 14 76 10 58 11C36 12 20 20 12 38Z"
        fill="#cfe4f7"
      />
      <g className="deco-float" stroke="#bfe0fb" strokeWidth="2" strokeLinecap="round">
        {[0, 60, 120].map((turn) => (
          <path key={turn} d="M0-7V7" transform={`translate(107 88) rotate(${String(turn)})`} />
        ))}
        {[0, 60, 120].map((turn) => (
          <path key={turn} d="M0-5V5" transform={`translate(10 96) rotate(${String(turn)})`} />
        ))}
      </g>
    </>
  ),
  bubbles: (
    <>
      {(
        [
          [12, 92, 11, 0],
          [28, 110, 7, 1],
          [4, 70, 5, 2],
          [107, 84, 9, 2],
          [95, 104, 12, 0],
          [114, 64, 4, 1],
          [102, 14, 7, 0],
        ] as const
      ).map(([x, y, r, step]) => (
        <g
          key={x}
          className="deco-float"
          style={{ animationDuration: `${String(2.2 + step * 0.5)}s` }}
        >
          <circle
            cx={x}
            cy={y}
            r={r}
            fill="#7fd0f5"
            fillOpacity="0.45"
            stroke="#c9efff"
            strokeWidth="1.6"
          />
          <circle cx={x - r * 0.35} cy={y - r * 0.35} r={r * 0.22} fill="#ffffff" />
        </g>
      ))}
    </>
  ),
  hearts: (
    <>
      {(
        [
          [102, 16, 2.2, '#f2557f', 14],
          [114, 38, 1.2, '#ff9db5', -8],
          [84, 3, 1.2, '#ff9db5', -16],
          [13, 98, 2, '#f2557f', -18],
          [32, 113, 1.2, '#ff9db5', 10],
          [4, 76, 1.1, '#ff9db5', 8],
        ] as const
      ).map(([x, y, size, color, turn]) => (
        <g
          key={x}
          transform={`translate(${String(x)} ${String(y)}) rotate(${String(turn)}) scale(${String(size)})`}
        >
          <path d={HEART} fill={color} className="deco-beat" />
        </g>
      ))}
    </>
  ),
  orbit: (
    <g className="deco-orbit">
      <circle
        cx="60"
        cy="60"
        r="60"
        fill="none"
        stroke="#9fb1ff"
        strokeOpacity="0.65"
        strokeWidth="1.5"
        strokeDasharray="2 7"
        strokeLinecap="round"
      />
      <g transform="translate(17.6 17.6)">
        <circle r="9" fill="#f29f67" />
        <path d="M-8 4A9 9 0 0 0 8 4C3 6-3 6-8 4Z" fill="#cf6f4b" />
        <ellipse
          rx="15"
          ry="4"
          fill="none"
          stroke="#ffe1bd"
          strokeWidth="2"
          transform="rotate(-24)"
        />
      </g>
      <path d={STAR} fill="#ffe48a" transform="translate(112 90)" />
      <path d={STAR} fill="#ffffff" transform="translate(101 16) scale(.7)" />
      <circle cx="34" cy="114" r="4.5" fill="#86d7e8" />
    </g>
  ),
};

/** Rings are drawn in CSS so they follow the avatar's own shape. */
const RINGS: Partial<Record<DecorationId, readonly string[]>> = {
  aurora: ['#3ee6a8', '#39a7f0', '#9c6bf5', '#3ee6a8'],
  ember: ['#ffd15c', '#ff7a2f', '#d92f2f', '#ff7a2f', '#ffd15c'],
  neon: ['#ff4fd0', '#42e8ff', '#ff4fd0'],
  prism: ['#ff5f5f', '#ffc14a', '#57d977', '#4ba8ff', '#b06bff', '#ff5f5f'],
};

export function Decoration({ id }: { id: DecorationId }) {
  const ring = RINGS[id];
  return (
    <span
      className="deco"
      data-decoration={id}
      aria-hidden="true"
      style={ring && ({ '--ring': ring.join(', '), '--ring-glow': ring[0] } as CSSProperties)}
    >
      {ring ? <span className="deco-ring" /> : <svg viewBox="0 0 120 120">{ART[id]}</svg>}
    </span>
  );
}
