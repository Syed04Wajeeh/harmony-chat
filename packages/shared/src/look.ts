import { z } from 'zod';

/**
 * What people can put on their profile. The ids are stored, so they are never renamed or reused;
 * the artwork for each is in the web client (apps/web/src/looks).
 */
export const DECORATIONS = [
  'aurora',
  'ember',
  'neon',
  'prism',
  'orbit',
  'cat',
  'bunny',
  'horns',
  'crown',
  'halo',
  'flowers',
  'leaves',
  'headphones',
  'frost',
  'bubbles',
  'hearts',
] as const;
export const NAMEPLATES = [
  'hills',
  'deep-sea',
  'starfield',
  'petals',
  'embers',
  'clouds',
  'circuit',
  'contours',
  'arcade',
  'ribbons',
] as const;
export const BORDERS = [
  'gold',
  'neon',
  'aurora',
  'vines',
  'stitched',
  'frost',
  'comic',
  'arcade',
] as const;
export const EFFECTS = [
  'petals',
  'confetti',
  'snow',
  'fireflies',
  'bubbles',
  'shooting-stars',
  'hearts',
  'embers',
] as const;
export const NAME_FONTS = [
  'rounded',
  'serif',
  'mono',
  'handwritten',
  'comic',
  'retro',
  'gothic',
  'future',
  'pixel',
] as const;

const Color = z.number().int().min(0).max(0xffffff);

const lookShape = {
  decoration: z.enum(DECORATIONS).nullable(),
  nameplate: z.enum(NAMEPLATES).nullable(),
  border: z.enum(BORDERS).nullable(),
  effect: z.enum(EFFECTS).nullable(),
  nameFont: z.enum(NAME_FONTS).nullable(),
  /** One color, or two for a gradient. */
  nameColors: z.array(Color).min(1).max(2).nullable(),
};

export const ProfileLook = z.object(lookShape);
export type ProfileLook = z.infer<typeof ProfileLook>;
export type LookKey = keyof ProfileLook;

export const ProfileLookPatch = ProfileLook.partial();
export type ProfileLookPatch = z.infer<typeof ProfileLookPatch>;

export const PLAIN_LOOK: ProfileLook = {
  decoration: null,
  nameplate: null,
  border: null,
  effect: null,
  nameFont: null,
  nameColors: null,
};

/** A stored look, with anything missing or no longer known left plain; null when nothing is worn. */
export function readLook(raw: unknown): ProfileLook | null {
  const input = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const look: Record<string, unknown> = { ...PLAIN_LOOK };
  for (const [key, field] of Object.entries(lookShape)) {
    const parsed = field.safeParse(input[key]);
    if (parsed.success) look[key] = parsed.data;
  }
  return Object.values(look).some((value) => value !== null) ? (look as ProfileLook) : null;
}
