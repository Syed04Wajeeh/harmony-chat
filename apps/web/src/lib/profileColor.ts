import type { CSSProperties } from 'react';
import {
  contrastRatio,
  fromNumber,
  numberToHex,
  type Profile,
  type ProfileSummary,
} from '@harmony/shared';

const INK = 0x141413;
const PAPER = 0xffffff;

/** Text on a button in the given color: whichever of ink and paper reads better. */
export const textOn = (color: number): string => {
  const against = fromNumber(color);
  return numberToHex(
    contrastRatio(fromNumber(INK), against) >= contrastRatio(fromNumber(PAPER), against)
      ? INK
      : PAPER,
  );
};

/** The accent of a profile card. Profile colors are data: they reach the CSS as custom properties, never as literals in a stylesheet. */
export function profileStyle(
  profile: Pick<ProfileSummary, 'accentColor'> | undefined,
): CSSProperties | undefined {
  const accent = profile?.accentColor;
  if (accent == null) return undefined;
  return {
    '--profile-accent': numberToHex(accent),
    '--profile-accent-text': textOn(accent),
  } as CSSProperties;
}

/** A solid color or a blend, as a CSS background image. */
export const blendOf = ([from = 0, to = from]: readonly number[]): string =>
  `linear-gradient(120deg, ${numberToHex(from)}, ${numberToHex(to)})`;

/** The picture, color or blend at the top of a card; nothing set leaves the accent color. */
export function bannerStyle(
  profile: Pick<Profile, 'bannerUrl' | 'bannerColor' | 'bannerColorEnd'> | undefined,
): CSSProperties | undefined {
  if (profile?.bannerUrl) return { backgroundImage: `url("${profile.bannerUrl}")` };
  const colors = bannerColors(profile);
  return colors ? { backgroundImage: blendOf(colors) } : undefined;
}

export const bannerColors = (
  profile: Pick<Profile, 'bannerColor' | 'bannerColorEnd'> | undefined,
): number[] | null =>
  profile?.bannerColor == null
    ? null
    : [profile.bannerColor, ...(profile.bannerColorEnd == null ? [] : [profile.bannerColorEnd])];
