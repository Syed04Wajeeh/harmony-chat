import type {
  BORDERS,
  DECORATIONS,
  EFFECTS,
  NAME_FONTS,
  NAMEPLATES,
  ProfileLook,
} from '@harmony/shared';

type Names<T extends readonly string[]> = Record<T[number], string>;

export const DECORATION_NAMES: Names<typeof DECORATIONS> = {
  aurora: 'Northern lights',
  ember: 'Ember ring',
  neon: 'Neon ring',
  prism: 'Rainbow ring',
  orbit: 'In orbit',
  cat: 'Cat ears',
  bunny: 'Bunny ears',
  horns: 'Little horns',
  crown: 'Crown',
  halo: 'Halo',
  flowers: 'Flower crown',
  leaves: 'Laurel',
  headphones: 'Headphones',
  frost: 'Snow cap',
  bubbles: 'Bubbles',
  hearts: 'Hearts',
};

export const NAMEPLATE_NAMES: Names<typeof NAMEPLATES> = {
  hills: 'Moonlit hills',
  'deep-sea': 'Deep sea',
  starfield: 'Ringed planet',
  petals: 'Blossom',
  embers: 'Campfire',
  clouds: 'Clouds',
  circuit: 'Circuit',
  contours: 'Map lines',
  arcade: 'Pixels',
  ribbons: 'Ribbons',
};

export const BORDER_NAMES: Names<typeof BORDERS> = {
  gold: 'Gold',
  neon: 'Neon',
  aurora: 'Northern lights',
  vines: 'Vines',
  stitched: 'Stitched',
  frost: 'Frost',
  comic: 'Comic',
  arcade: 'Pixels',
};

export const EFFECT_NAMES: Names<typeof EFFECTS> = {
  petals: 'Falling petals',
  confetti: 'Confetti',
  snow: 'Snow',
  fireflies: 'Fireflies',
  bubbles: 'Bubbles',
  'shooting-stars': 'Shooting stars',
  hearts: 'Hearts',
  embers: 'Embers',
};

export const FONT_NAMES: Names<typeof NAME_FONTS> = {
  rounded: 'Rounded',
  serif: 'Elegant',
  mono: 'Typed',
  handwritten: 'Handwritten',
  comic: 'Comic',
  retro: 'Retro',
  gothic: 'Gothic',
  future: 'Future',
  pixel: 'Pixel',
};

/** One color, or two for a blend. */
export type Colors = readonly [number] | readonly [number, number];
export interface ColorPreset {
  name: string;
  colors: Colors;
}

export const NAME_COLORS: readonly ColorPreset[] = [
  { name: 'Coral', colors: [0xff7a6b] },
  { name: 'Amber', colors: [0xf2b134] },
  { name: 'Mint', colors: [0x3fcf9b] },
  { name: 'Sky', colors: [0x4db2f0] },
  { name: 'Violet', colors: [0xa07bf5] },
  { name: 'Pink', colors: [0xf272b6] },
  { name: 'Sunset', colors: [0xff8a4c, 0xe8488a] },
  { name: 'Lagoon', colors: [0x36d1b7, 0x3f8cf4] },
  { name: 'Grape', colors: [0xb06cf6, 0x5b6cf9] },
  { name: 'Candy', colors: [0xff77c8, 0x8f8bff] },
  { name: 'Lime', colors: [0xb6dc3a, 0x2fc48d] },
  { name: 'Gold', colors: [0xf8cf57, 0xe0852f] },
];

export const BANNER_COLORS: readonly ColorPreset[] = [
  { name: 'Sunset', colors: [0xff9a5a, 0xc73a7d] },
  { name: 'Lagoon', colors: [0x2bc0a8, 0x2f5fd0] },
  { name: 'Grape', colors: [0x9a5cf0, 0x3a3fa8] },
  { name: 'Candy', colors: [0xff9ecf, 0x8fa5ff] },
  { name: 'Meadow', colors: [0xb9d957, 0x2c8f68] },
  { name: 'Gold', colors: [0xf7d56b, 0xcf7423] },
  { name: 'Night', colors: [0x2b3358, 0x0f1220] },
  { name: 'Rose', colors: [0xf7b7a8, 0xb04a68] },
  { name: 'Slate', colors: [0x57616e] },
  { name: 'Teal', colors: [0x2d8f86] },
  { name: 'Indigo', colors: [0x4f5bd5] },
  { name: 'Brick', colors: [0xb4503f] },
];

export const ACCENT_COLORS: readonly ColorPreset[] = [
  { name: 'Coral', colors: [0xe5674f] },
  { name: 'Amber', colors: [0xd9982b] },
  { name: 'Green', colors: [0x4fa862] },
  { name: 'Teal', colors: [0x2f9c90] },
  { name: 'Blue', colors: [0x4287e0] },
  { name: 'Indigo', colors: [0x6670e0] },
  { name: 'Violet', colors: [0x9563e0] },
  { name: 'Pink', colors: [0xd65a9c] },
];

const pick = <T>(items: readonly T[], random: () => number): T =>
  items[Math.floor(random() * items.length)] as T;

export const idsOf = <T extends string>(names: Record<T, string>): T[] => Object.keys(names) as T[];

/** A whole look at random, for people who would rather react than choose. */
export function surpriseLook(random: () => number = Math.random): ProfileLook {
  return {
    decoration: pick(idsOf(DECORATION_NAMES), random),
    nameplate: pick(idsOf(NAMEPLATE_NAMES), random),
    border: pick(idsOf(BORDER_NAMES), random),
    effect: pick(idsOf(EFFECT_NAMES), random),
    nameFont: pick(idsOf(FONT_NAMES), random),
    nameColors: [...pick(NAME_COLORS, random).colors],
  };
}
