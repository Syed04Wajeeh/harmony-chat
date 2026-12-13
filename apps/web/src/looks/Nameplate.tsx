import type { CSSProperties, ReactNode } from 'react';
import type { ProfileLook } from '@harmony/shared';

export type NameplateId = NonNullable<ProfileLook['nameplate']>;

/** From the left edge to the right one. The stylesheet thins these so text on them stays readable. */
export const PLATE_COLORS: Record<NameplateId, readonly [string, string]> = {
  hills: ['#4b5fa8', '#7d6bd0'],
  'deep-sea': ['#1f7fb0', '#16a39a'],
  starfield: ['#5a4bb8', '#a052b8'],
  petals: ['#e58ab0', '#f2b3a0'],
  embers: ['#c2452f', '#f0953a'],
  clouds: ['#6db3e8', '#a9c8f2'],
  circuit: ['#1f9a72', '#5fc04a'],
  contours: ['#8a7a3a', '#c99a4a'],
  arcade: ['#8a45d0', '#e0509a'],
  ribbons: ['#e0607a', '#f0a04a'],
};

const PIXEL_HEART = ['0110110', '1111111', '1111111', '0111110', '0011100', '0001000'];

/** Drawn for Harmony in a 240 x 44 strip; the detail sits at the right, away from the name. */
const ART: Record<NameplateId, ReactNode> = {
  hills: (
    <>
      <circle cx="205" cy="13" r="8" fill="#ffeec2" />
      <path d="M110 44C130 24 150 22 168 32C186 18 208 20 240 34V44Z" fill="#6f7fd0" />
      <path d="M130 44C152 32 172 32 190 38C206 30 224 30 240 36V44Z" fill="#3f4a94" />
      <g fill="#ffffff">
        <circle cx="150" cy="10" r="1.2" />
        <circle cx="176" cy="7" r="1" />
        <circle cx="228" cy="9" r="1.2" />
      </g>
    </>
  ),
  'deep-sea': (
    <>
      <path d="M96 34C110 28 122 28 136 34S162 40 176 34S202 28 240 36V44H96Z" fill="#1b8fa8" />
      <path d="M120 40C140 34 152 36 168 40S204 44 240 38V44H120Z" fill="#0f6a8c" />
      <g className="plate-drift">
        <path d="M186 18C192 10 206 10 212 18C206 26 192 26 186 18Z" fill="#ffb45e" />
        <path d="M188 18L179 11V25Z" fill="#f08a3c" />
        <circle cx="206" cy="16.5" r="1.5" fill="#2b2f3a" />
      </g>
      <g fill="none" stroke="#c9f4ff" strokeWidth="1.2">
        <circle cx="222" cy="14" r="2.6" />
        <circle cx="228" cy="7" r="1.8" />
        <circle cx="154" cy="20" r="2" />
      </g>
    </>
  ),
  starfield: (
    <>
      <circle cx="206" cy="22" r="13" fill="#f2a66b" />
      <path d="M194 27A13 13 0 0 0 218 27C210 31 202 31 194 27Z" fill="#c96a5a" />
      <ellipse
        cx="206"
        cy="22"
        rx="24"
        ry="6"
        fill="none"
        stroke="#ffe0b8"
        strokeWidth="2.4"
        transform="rotate(-18 206 22)"
      />
      <g fill="#ffffff" className="plate-twinkle">
        <circle cx="120" cy="12" r="1.2" />
        <circle cx="142" cy="30" r="1.5" />
        <circle cx="160" cy="9" r="1.6" />
        <circle cx="172" cy="35" r="1.1" />
        <circle cx="233" cy="8" r="1.4" />
      </g>
    </>
  ),
  petals: (
    <>
      <path
        d="M240 4C214 6 196 14 176 12M214 8C206 16 200 20 190 22"
        fill="none"
        stroke="#7a4a3c"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      {(
        [
          [186, 12, 1],
          [206, 9, 1.25],
          [226, 7, 1],
          [194, 22, 0.9],
        ] as const
      ).map(([x, y, size]) => (
        <g key={x} transform={`translate(${String(x)} ${String(y)}) scale(${String(size)})`}>
          {[0, 72, 144, 216, 288].map((turn) => (
            <ellipse
              key={turn}
              cy="-3.6"
              rx="2.8"
              ry="3.8"
              fill="#ffd3e0"
              transform={`rotate(${String(turn)})`}
            />
          ))}
          <circle r="1.7" fill="#e0668f" />
        </g>
      ))}
      <g fill="#ffc2d4" className="plate-drift">
        <ellipse cx="150" cy="22" rx="3.6" ry="2" transform="rotate(24 150 22)" />
        <ellipse cx="168" cy="34" rx="3.6" ry="2" transform="rotate(-30 168 34)" />
        <ellipse cx="222" cy="33" rx="3.6" ry="2" transform="rotate(40 222 33)" />
      </g>
    </>
  ),
  embers: (
    <>
      <path
        d="M186 44C176 30 190 24 190 10C200 16 202 24 200 30C206 28 207 22 206 18C216 26 220 36 212 44Z"
        fill="#f0622f"
      />
      <path d="M192 44C188 36 196 32 197 25C203 30 208 37 204 44Z" fill="#ffc94f" />
      <g fill="#ffb04a" className="plate-twinkle">
        <circle cx="172" cy="22" r="1.6" />
        <circle cx="160" cy="34" r="1.2" />
        <circle cx="180" cy="9" r="1.2" />
        <circle cx="222" cy="12" r="1.8" />
        <circle cx="231" cy="27" r="1.3" />
      </g>
    </>
  ),
  clouds: (
    <g fill="#ffffff" className="plate-drift">
      <path d="M170 38C160 38 158 27 167 26C167 16 182 14 185 22C194 17 203 25 198 30C204 32 202 38 196 38Z" />
      <path
        d="M214 20C208 20 207 13 212 12C213 6 222 6 224 11C230 9 235 14 232 17C233 20 231 20 229 20Z"
        opacity="0.85"
      />
      <path
        d="M134 16C129 16 129 10 133 10C134 6 141 6 142 10C147 9 149 16 144 16Z"
        opacity="0.7"
      />
    </g>
  ),
  circuit: (
    <g fill="none" stroke="#8ff0bd" strokeWidth="1.6">
      <path d="M130 34H162L172 24H196M150 10H180L190 18H240M240 34H212L204 26M176 44V38L184 32H200" />
      <g fill="#d6ffe6" stroke="none" className="plate-twinkle">
        <circle cx="130" cy="34" r="2.4" />
        <circle cx="150" cy="10" r="2.4" />
        <circle cx="196" cy="24" r="2.4" />
        <circle cx="200" cy="32" r="2.4" />
      </g>
    </g>
  ),
  contours: (
    <g fill="none" stroke="#f0d28a" strokeWidth="1.3">
      <path d="M206 24C203 18 212 14 217 19C221 24 211 30 206 24Z" />
      <path d="M198 26C193 12 214 5 224 15C232 26 206 38 198 26Z" />
      <path d="M189 29C181 8 214-4 232 10C246 28 202 50 189 29Z" />
      <path d="M178 33C166 6 206-16 240-2M178 33C184 43 196 47 210 47" />
      <path d="M165 37C152 10 176-6 196-14M165 37C168 42 172 45 178 48" opacity="0.75" />
      <path d="M150 40C140 20 152 4 164-4M150 40L155 48" opacity="0.5" />
    </g>
  ),
  arcade: (
    <>
      {PIXEL_HEART.flatMap((row, y) =>
        [...row].map(
          (bit, x) =>
            bit === '1' && (
              <rect
                key={`${String(x)}-${String(y)}`}
                x={196 + x * 4}
                y={10 + y * 4}
                width="4.1"
                height="4.1"
                fill={x < 3 && y < 2 ? '#ffc2dc' : '#ff5c9a'}
              />
            ),
        ),
      )}
      <g fill="#ffe06b" className="plate-twinkle">
        <rect x="170" y="12" width="5" height="5" />
        <rect x="180" y="30" width="4" height="4" />
        <rect x="152" y="24" width="4" height="4" />
        <rect x="230" y="32" width="4" height="4" />
        <rect x="136" y="10" width="3" height="3" />
      </g>
    </>
  ),
  ribbons: (
    <g fill="none" strokeWidth="5" strokeLinecap="round">
      <path d="M120 50C150 14 176 48 200 22S228 2 246 6" stroke="#ff8fa3" />
      <path d="M134 52C164 22 184 52 210 28S234 12 248 14" stroke="#ffc46b" />
      <path d="M150 54C176 32 194 54 220 36S238 24 250 24" stroke="#8fd6c2" />
    </g>
  ),
};

/** Fills its row from behind; the row has to be positioned and keep its own stacking order. */
export function Nameplate({ id }: { id: NameplateId }) {
  const [from, to] = PLATE_COLORS[id];
  return (
    <span
      className="plate"
      data-nameplate={id}
      aria-hidden="true"
      style={{ '--plate-from': from, '--plate-to': to } as CSSProperties}
    >
      <svg viewBox="0 0 240 44" preserveAspectRatio="xMaxYMid slice">
        {ART[id]}
      </svg>
    </span>
  );
}
