import type { CSSProperties } from 'react';
import {
  PRESET_THEMES,
  ensureContrast,
  numberToHex,
  parseColor,
  toHex,
  type ProfileLook,
  type Rgba,
  type ThemeBase,
} from '@harmony/shared';
import { roleColorStyle } from '../lib/roleColor.js';

const SURFACES = ['color-bg-panel', 'color-bg-raised', 'color-bg-overlay'] as const;

/** Every surface a name can sit on, over the built-in themes of one base. */
const surfaces = (base: ThemeBase): Rgba[] =>
  PRESET_THEMES.filter((theme) => theme.base === base).flatMap((theme) =>
    SURFACES.flatMap((token) => parseColor(theme.tokens[token] ?? '') ?? []),
  );
const SURFACES_OF: Record<ThemeBase, Rgba[]> = { dark: surfaces('dark'), light: surfaces('light') };

const readable = new Map<string, string>();

/** The color, made lighter or darker until it reads on every theme of the given base. */
export function readableName(color: number, base: ThemeBase): string {
  const key = `${base}${String(color)}`;
  let hex = readable.get(key);
  if (hex === undefined) {
    const parsed = parseColor(numberToHex(color));
    hex = parsed ? toHex(ensureContrast(parsed, SURFACES_OF[base])) : numberToHex(color);
    readable.set(key, hex);
  }
  return hex;
}

const blend = ([from = 0, to = 0]: readonly number[], base: ThemeBase) =>
  `linear-gradient(90deg, ${readableName(from, base)}, ${readableName(to, base)})`;

export interface NameProps {
  style: CSSProperties | undefined;
  'data-role'?: true | undefined;
  'data-name-blend'?: true | undefined;
  'data-name-font'?: string | undefined;
}

/** Attributes for an element holding someone's name: their own color, or else their role's. */
export function nameProps(look: ProfileLook | null, roleColor: number | null = null): NameProps {
  const colors = look?.nameColors;
  const font = { 'data-name-font': look?.nameFont ?? undefined };
  if (!colors) {
    return {
      ...font,
      'data-role': roleColor !== null || undefined,
      style: roleColorStyle(roleColor),
    };
  }
  if (colors.length === 1) {
    const [color = 0] = colors;
    return {
      ...font,
      'data-role': true,
      style: {
        '--role-light': readableName(color, 'light'),
        '--role-dark': readableName(color, 'dark'),
      } as CSSProperties,
    };
  }
  return {
    ...font,
    'data-name-blend': true,
    style: {
      '--name-light': blend(colors, 'light'),
      '--name-dark': blend(colors, 'dark'),
    } as CSSProperties,
  };
}
