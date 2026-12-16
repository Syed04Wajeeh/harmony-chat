import { PRESET_THEMES, ThemeInput, contrastRatio, parseColor } from '@harmony/shared';
import { describe, expect, it } from 'vitest';
import { completeTokens } from './appearance.js';
import { checkContrast } from './themeEditor.js';
import {
  LOOKS,
  MAKER_COLORS,
  STEPS,
  makeTheme,
  readRecipe,
  readSharedTheme,
  readThemeHash,
  surprise,
  themeLink,
  withLook,
  type Recipe,
} from './themeMaker.js';

const COLORS = [
  ...MAKER_COLORS.map((color) => color.hex),
  '#000000',
  '#ffffff',
  '#ffff00',
  '#00ff00',
  '#0000ff',
  '#ff0000',
  '#fffefe',
  '#1a0033',
];

function* recipes(steps: readonly number[]): Generator<Recipe> {
  for (const { id: look } of LOOKS)
    for (const color of COLORS)
      for (const brightness of steps)
        for (const strength of steps) yield { look, color, brightness, strength, corners: 5 };
}

describe('makeTheme', () => {
  it('is readable for every look, with any color, at any slider position', () => {
    const problems: string[] = [];
    for (const recipe of recipes([0, 3, 7, STEPS])) {
      const { tokens } = makeTheme(recipe);
      const failing = checkContrast(tokens).filter((result) => result.level === 'fail');
      const accent = parseColor(tokens['color-accent'] ?? '');
      const panel = parseColor(tokens['color-bg-panel'] ?? '');
      const visible = accent && panel ? contrastRatio(accent, panel) : 0;
      if (failing.length > 0 || visible < 3) {
        problems.push(
          `${JSON.stringify(recipe)} ${failing.map((f) => f.check.id).join()} ${visible.toFixed(2)}`,
        );
      }
    }
    expect(problems).toEqual([]);
  });

  it('gives a theme the server accepts', () => {
    for (const recipe of recipes([0, STEPS])) {
      for (const corners of [0, STEPS]) {
        const result = ThemeInput.safeParse({ name: 'x', ...makeTheme({ ...recipe, corners }) });
        expect(result.success).toBe(true);
      }
    }
  });

  it('keeps the surfaces gray when the color is gray', () => {
    const { tokens } = makeTheme({
      look: 'dusk',
      color: '#8f9499',
      brightness: 5,
      strength: 10,
      corners: 5,
    });
    const panel = parseColor(tokens['color-bg-panel'] ?? '');
    expect((panel?.b ?? 0) - (panel?.r ?? 0)).toBeLessThan(10);
  });
});

describe('readRecipe', () => {
  it('recognizes themes made here, so they open with their sliders where they were', () => {
    const missed: string[] = [];
    for (const recipe of recipes([0, 5, STEPS])) {
      const theme = makeTheme(recipe);
      const { recipe: read, exact } = readRecipe(theme);
      if (!exact || read.corners !== recipe.corners) missed.push(JSON.stringify(recipe));
    }
    expect(missed).toEqual([]);
  });

  it('finds the slider positions of a typical theme', () => {
    for (const look of LOOKS) {
      const recipe = withLook(
        { look: look.id, color: '#5b7cf5', brightness: 0, strength: 0, corners: 0 },
        look.id,
      );
      expect(readRecipe(makeTheme(recipe)).recipe).toMatchObject({
        look: recipe.look,
        brightness: recipe.brightness,
        strength: recipe.strength,
        corners: recipe.corners,
      });
    }
  });

  it('says so when a theme was made some other way', () => {
    for (const preset of PRESET_THEMES) {
      const { recipe, exact } = readRecipe({ base: preset.base, tokens: completeTokens(preset) });
      expect(exact).toBe(false);
      expect(LOOKS.find((look) => look.id === recipe.look)?.base).toBe(preset.base);
    }
  });

  it('notices one color changed by hand', () => {
    const theme = makeTheme({
      look: 'night',
      color: '#5b7cf5',
      brightness: 5,
      strength: 5,
      corners: 5,
    });
    const tokens = { ...theme.tokens, 'color-text-link': '#ff00ff' };
    expect(readRecipe({ ...theme, tokens }).exact).toBe(false);
  });
});

describe('surprise', () => {
  it('always changes the look and stays in range', () => {
    let current = withLook(
      { look: 'night', color: '#5fb89a', brightness: 0, strength: 0, corners: 0 },
      'night',
    );
    for (let i = 0; i < 200; i += 1) {
      const next = surprise(current);
      expect(next.look).not.toBe(current.look);
      for (const value of [next.brightness, next.strength, next.corners]) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(STEPS);
      }
      expect(checkContrast(makeTheme(next).tokens).some((r) => r.level === 'fail')).toBe(false);
      current = next;
    }
  });
});

describe('sharing', () => {
  const theme = {
    name: 'Zoë’s théme 🌙',
    ...makeTheme({ look: 'candy', color: '#e06fb0', brightness: 5, strength: 5, corners: 5 }),
  };

  it('round-trips through a link and through text', () => {
    const link = themeLink(theme, 'https://chat.example');
    expect(readSharedTheme(link)).toEqual({ ok: true, theme });
    expect(readSharedTheme(`look at this ${link} `)).toEqual({ ok: true, theme });
    expect(readThemeHash(new URL(link).hash)).toEqual({ ok: true, theme });
  });

  it('refuses anything that is not a theme', () => {
    expect(readThemeHash('')).toBeNull();
    expect(readThemeHash('#theme=%%%')?.ok).toBe(false);
    expect(readThemeHash(`#theme=${'a'.repeat(20_000)}`)?.ok).toBe(false);
    const evil = { v: 1, name: 'x', base: 'dark', tokens: { 'color-text': 'url(//evil.example)' } };
    expect(readThemeHash(`#theme=${btoa(JSON.stringify(evil))}`)?.ok).toBe(false);
    expect(readSharedTheme('hello').ok).toBe(false);
  });
});
