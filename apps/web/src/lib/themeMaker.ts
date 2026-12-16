import {
  MAX_THEME_SHARE_LENGTH,
  deriveTokens,
  ensureContrast,
  exportTheme,
  fromHsl,
  importTheme,
  parseColor,
  toHex,
  toHsl,
  type ImportResult,
  type Rgba,
  type ThemeBase,
  type ThemeInput,
  type ThemeTokens,
} from '@harmony/shared';
import { autoFixContrast } from './themeEditor.js';

/** The three choices a theme is made from. Sliders go from 0 to `STEPS`. */
export interface Recipe {
  look: LookId;
  /** Any opaque color; it is made readable for the look. */
  color: string;
  brightness: number;
  strength: number;
  corners: number;
}

export const STEPS = 10;

interface Look {
  id: string;
  name: string;
  base: ThemeBase;
  /** Lightness of canvas, panel, raised and overlay at the darkest and brightest slider position. */
  from: readonly [number, number, number, number];
  to: readonly [number, number, number, number];
  /** How colorful the surfaces get at full strength. */
  saturation: number;
  start: Pick<Recipe, 'brightness' | 'strength' | 'corners'>;
}

export const LOOKS = [
  {
    id: 'night',
    name: 'Night',
    base: 'dark',
    from: [0.03, 0.05, 0.08, 0.11],
    to: [0.1, 0.14, 0.18, 0.215],
    saturation: 0.45,
    start: { brightness: 5, strength: 3, corners: 5 },
  },
  {
    id: 'black',
    name: 'Black',
    base: 'dark',
    from: [0, 0.02, 0.05, 0.08],
    to: [0, 0.06, 0.11, 0.15],
    saturation: 0.35,
    start: { brightness: 3, strength: 1, corners: 4 },
  },
  {
    id: 'dusk',
    name: 'Dusk',
    base: 'dark',
    from: [0.08, 0.12, 0.16, 0.19],
    to: [0.16, 0.2, 0.24, 0.27],
    saturation: 0.75,
    start: { brightness: 4, strength: 5, corners: 8 },
  },
  {
    id: 'paper',
    name: 'Paper',
    base: 'light',
    from: [0.86, 0.91, 0.94, 0.95],
    to: [0.96, 0.985, 0.995, 1],
    saturation: 0.6,
    start: { brightness: 7, strength: 4, corners: 5 },
  },
  {
    id: 'daylight',
    name: 'Daylight',
    base: 'light',
    from: [0.89, 0.96, 0.98, 0.99],
    to: [0.965, 1, 1, 1],
    saturation: 0.4,
    start: { brightness: 7, strength: 2, corners: 4 },
  },
  {
    id: 'candy',
    name: 'Candy',
    base: 'light',
    from: [0.82, 0.89, 0.92, 0.94],
    to: [0.93, 0.965, 0.98, 0.99],
    saturation: 1,
    start: { brightness: 6, strength: 7, corners: 9 },
  },
] as const satisfies readonly Look[];

export type LookId = (typeof LOOKS)[number]['id'];

export const MAKER_COLORS: readonly { name: string; hex: string }[] = [
  { name: 'Jade', hex: '#5fb89a' },
  { name: 'Green', hex: '#6fbf5a' },
  { name: 'Teal', hex: '#2aa5b0' },
  { name: 'Sky', hex: '#4fa3f0' },
  { name: 'Blue', hex: '#5b7cf5' },
  { name: 'Violet', hex: '#9b7bf2' },
  { name: 'Pink', hex: '#e06fb0' },
  { name: 'Red', hex: '#e8615f' },
  { name: 'Orange', hex: '#f0884a' },
  { name: 'Gold', hex: '#dfb53a' },
  { name: 'Brown', hex: '#b08968' },
  { name: 'Gray', hex: '#8f9499' },
];

const FALLBACK = '#5fb89a';
const lookOf = (id: LookId): Look => LOOKS.find((look) => look.id === id) ?? LOOKS[0];
const rgba = (value: string): Rgba =>
  parseColor(value) ?? (parseColor(FALLBACK) as unknown as Rgba);
/** Rounded to what a hex color can hold, so a stored theme compares equal to a computed one. */
const hsl = (h: number, s: number, l: number): Rgba => rgba(toHex({ ...fromHsl(h, s, l), a: 1 }));

/** Colors this close to gray have a hue nobody picked, so they count as gray. */
function settle(value: string): Rgba {
  const color = { ...rgba(value), a: 1 };
  const spread = Math.max(color.r, color.g, color.b) - Math.min(color.r, color.g, color.b);
  return spread < 12 ? hsl(0, 0, toHsl(color)[2]) : color;
}

type SurfaceSettings = Pick<Recipe, 'brightness' | 'strength'>;

function surfacesOf(look: Look, color: Rgba, { brightness, strength }: SurfaceSettings) {
  const [h, s] = toHsl(color);
  const saturation = Math.min(1, s * 2) * look.saturation * (strength / STEPS);
  const at = (index: 0 | 1 | 2 | 3) =>
    hsl(
      h,
      saturation,
      look.from[index] + (look.to[index] - look.from[index]) * (brightness / STEPS),
    );
  return [at(0), at(1), at(2), at(3)] as const;
}

const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

const RADII = {
  'radius-panel': 32,
  'radius-card': 24,
  'radius-control': 20,
  'radius-tile': 24,
  'radius-inline': 12,
  'radius-sheet': 32,
} as const;

/** A complete theme. Every text color is readable on the surfaces it sits on, whatever was picked. */
export function makeTheme(recipe: Recipe): { base: ThemeBase; tokens: ThemeTokens } {
  const look = lookOf(recipe.look);
  // Start from the color as it will be stored, so reading the theme back gives the same result.
  let picked = settle(recipe.color);
  let surfaces = surfacesOf(look, picked, recipe);
  for (let i = 0; i < 4; i += 1) {
    const visible = settle(toHex(ensureContrast(picked, surfaces, 3.05)));
    if (toHex(visible) === toHex(picked) && i > 0) break;
    picked = visible;
    surfaces = surfacesOf(look, picked, recipe);
  }
  const [canvas, panel, raised, overlay] = surfaces;
  const [h, s] = toHsl(picked);
  const tint = Math.min(0.35, s * 0.4);
  const text = ensureContrast(hsl(h, tint, look.base === 'dark' ? 0.92 : 0.13), surfaces, 8);
  // Mentions have to stand out from the main color.
  const mention = s > 0.2 && hueGap(h, 30) < 35 ? '#5f9df0' : '#f2a65a';
  const colors = deriveTokens(look.base, {
    canvas: toHex(canvas),
    panel: toHex(panel),
    raised: toHex(raised),
    overlay: toHex(overlay),
    text: toHex(text),
    accent: toHex(picked),
    mention,
  });
  const round = recipe.corners / STEPS;
  const radii = Object.fromEntries(
    Object.entries(RADII).map(([token, max]) => [token, `${String(Math.round(max * round))}px`]),
  );
  return {
    base: look.base,
    tokens: {
      // Rounding to hex can lose a hair of contrast, so this aims slightly above the 4.5 it needs.
      ...autoFixContrast(colors, 4.56),
      ...radii,
      'avatar-shape': `${String(Math.round(50 * Math.min(1, round * 1.2)))}%`,
    },
  };
}

const distance = (a: string | undefined, b: string | undefined): number => {
  const [x, y] = [parseColor(a ?? ''), parseColor(b ?? '')];
  if (!x || !y) return a === b ? 0 : 255;
  return Math.max(
    Math.abs(x.r - y.r),
    Math.abs(x.g - y.g),
    Math.abs(x.b - y.b),
    Math.abs(x.a - y.a) * 255,
  );
};

const SURFACE_TOKENS = [
  'color-bg-canvas',
  'color-bg-panel',
  'color-bg-raised',
  'color-bg-overlay',
] as const;

/**
 * Works out which choices come closest to a theme, so no extra data has to be stored with it.
 * `exact` says the theme was made from them; otherwise changing one replaces colors set by hand.
 */
export function readRecipe(theme: { base: ThemeBase; tokens: ThemeTokens }): {
  recipe: Recipe;
  exact: boolean;
} {
  const color = toHex({ ...rgba(theme.tokens['color-accent'] ?? ''), a: 1 });
  const settled = settle(color);
  const target = SURFACE_TOKENS.map((token) => rgba(theme.tokens[token] ?? ''));
  const corners = Math.round(
    (Number.parseFloat(theme.tokens['radius-panel'] ?? '16') / RADII['radius-panel']) * STEPS,
  );
  let best: Recipe = { look: theme.base === 'dark' ? 'night' : 'paper', color, ...LOOKS[0].start };
  let bestScore = Infinity;
  for (const look of LOOKS) {
    if (look.base !== theme.base) continue;
    for (let brightness = 0; brightness <= STEPS; brightness += 1) {
      for (let strength = 0; strength <= STEPS; strength += 1) {
        const score = surfacesOf(look, settled, { brightness, strength }).reduce(
          (sum, value, i) => {
            const goal = target[i] ?? value;
            return (
              sum +
              Math.abs(value.r - goal.r) +
              Math.abs(value.g - goal.g) +
              Math.abs(value.b - goal.b)
            );
          },
          0,
        );
        if (score < bestScore) {
          bestScore = score;
          best = { look: look.id, color, brightness, strength, corners };
        }
      }
    }
  }
  const made = makeTheme(best).tokens;
  const tokens = Object.keys(made) as (keyof ThemeTokens)[];
  const exact = tokens.every((token) => distance(made[token], theme.tokens[token]) <= 2);
  return { recipe: best, exact };
}

/** A look with its own starting positions; the color stays. */
export const withLook = (recipe: Recipe, id: LookId): Recipe => ({
  ...recipe,
  ...lookOf(id).start,
  look: id,
});

/** A new combination that differs from the current one in both look and color. */
export function surprise(current: Recipe, random: () => number = Math.random): Recipe {
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
  const around = (value: number) =>
    Math.min(STEPS, Math.max(1, value + Math.floor(random() * 5) - 2));
  const { id, start } = pick(LOOKS.filter((look) => look.id !== current.look));
  const [hue] = toHsl(rgba(current.color));
  const color = hsl(
    (hue + 40 + random() * 280) % 360,
    0.5 + random() * 0.35,
    0.55 + random() * 0.12,
  );
  return {
    look: id,
    color: toHex(color),
    brightness: around(start.brightness),
    strength: around(start.strength),
    corners: around(start.corners),
  };
}

const LINK_PREFIX = '#theme=';

/** The theme travels after `#`, which browsers never send to a server. */
export function themeLink(theme: ThemeInput, origin: string): string {
  const bytes = new TextEncoder().encode(exportTheme(theme));
  const code = btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
  return `${origin}/settings/user/themes/new${LINK_PREFIX}${code}`;
}

/** The theme in an address's `#` part, or null when there is none. Checked like any import. */
export function readThemeHash(hash: string): ImportResult | null {
  if (!hash.startsWith(LINK_PREFIX)) return null;
  const code = hash.slice(LINK_PREFIX.length);
  if (code.length > MAX_THEME_SHARE_LENGTH * 2)
    return { ok: false, error: 'That link is too long' };
  try {
    const binary = atob(code.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return importTheme(new TextDecoder().decode(bytes));
  } catch {
    return { ok: false, error: 'That theme link is incomplete' };
  }
}

/** Accepts a theme link or the theme text, whichever was pasted. */
export function readSharedTheme(text: string): ImportResult {
  const at = text.indexOf(LINK_PREFIX);
  return (at === -1 ? null : readThemeHash(text.slice(at).trim())) ?? importTheme(text);
}
