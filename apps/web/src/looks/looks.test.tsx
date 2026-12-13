import {
  PLAIN_LOOK,
  PRESET_THEMES,
  ProfileLook,
  composite,
  contrastRatio,
  mix,
  parseColor,
  type Rgba,
} from '@harmony/shared';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Avatar } from '../components/Avatar.js';
import { LOOKS, makeTheme, STEPS, withLook, type Recipe } from '../lib/themeMaker.js';
import { useProfiles } from '../store/profiles.js';
import { useSettings } from '../store/settings.js';
import { appStore } from '../store/store.js';
import { NAME_COLORS, surpriseLook } from './catalog.js';
import { nameProps, readableName } from './names.js';
import { PLATE_COLORS } from './Nameplate.js';

const color = (value: string | undefined): Rgba => {
  const parsed = parseColor(value ?? '');
  if (!parsed) throw new Error(`not a color: ${String(value)}`);
  return parsed;
};
const AWKWARD = [0xffff00, 0x000000, 0xffffff, 0x0000ff, 0x808080];
const picks = [...NAME_COLORS.flatMap((preset) => preset.colors), ...AWKWARD];

describe('name colors', () => {
  it('reach 4.5:1 on the panels and cards of every built-in theme', () => {
    for (const theme of PRESET_THEMES)
      for (const pick of picks)
        for (const token of ['color-bg-panel', 'color-bg-overlay'] as const)
          expect(
            contrastRatio(color(readableName(pick, theme.base)), color(theme.tokens[token])),
            `${pick.toString(16)} on ${theme.name}`,
          ).toBeGreaterThanOrEqual(4.49);
  });

  it('stay above 3:1 on any theme the three-choice maker can make', () => {
    for (const look of LOOKS)
      for (const brightness of [0, STEPS])
        for (const strength of [0, STEPS]) {
          const start: Recipe = {
            look: look.id,
            color: '#4287e0',
            brightness,
            strength,
            corners: 4,
          };
          const theme = makeTheme({ ...withLook(start, look.id), brightness, strength });
          for (const pick of picks)
            expect(
              contrastRatio(
                color(readableName(pick, theme.base)),
                color(theme.tokens['color-bg-panel']),
              ),
              `${pick.toString(16)} on ${look.id} ${String(brightness)}/${String(strength)}`,
            ).toBeGreaterThanOrEqual(3);
        }
  });

  it('come before the role color, which is used when there is none', () => {
    const role = 0x539bf5;
    expect(nameProps(null, role)['data-role']).toBe(true);
    expect(nameProps({ ...PLAIN_LOOK, nameFont: 'pixel' }, role)).toMatchObject({
      'data-role': true,
      'data-name-font': 'pixel',
    });
    const blend = nameProps({ ...PLAIN_LOOK, nameColors: [0xff0000, 0x00ff00] }, role);
    expect(blend['data-role']).toBeUndefined();
    expect(blend['data-name-blend']).toBe(true);
    expect(nameProps(null)).toEqual({ style: undefined });
  });
});

describe('nameplates', () => {
  it('leave the theme’s own text readable where the name ends', () => {
    // As in looks.css: 12% of the first color at the left, 34% of the second at the right.
    const washAt = ([from, to]: readonly [string, string], at: number): Rgba => ({
      ...mix(color(from), color(to), at),
      a: 0.12 + (0.34 - 0.12) * at,
    });
    for (const theme of PRESET_THEMES)
      for (const [id, colors] of Object.entries(PLATE_COLORS)) {
        const under = composite(washAt(colors, 0.6), color(theme.tokens['color-bg-panel']));
        expect(
          contrastRatio(color(theme.tokens['color-text']), under),
          `${id} on ${theme.name}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
  });
});

describe('looks', () => {
  afterEach(() => {
    useProfiles.setState({ summaries: {} });
    useSettings.setState((state) => ({
      settings: {
        ...state.settings,
        appearance: { ...state.settings.appearance, showLooks: true },
      },
    }));
  });

  it('a surprise is always a look the server accepts', () => {
    for (const value of [0, 0.5, 0.999]) {
      const look = surpriseLook(() => value);
      expect(ProfileLook.parse(look)).toEqual(look);
      expect(Object.values(look)).not.toContain(null);
    }
  });

  it('are worn by every avatar big enough, and only your own when others’ are off', () => {
    const user = (id: string) => ({ id, displayName: id, avatarUrl: null });
    const summary = {
      accentColor: null,
      statusEmoji: null,
      statusText: null,
      statusExpiresAt: null,
      hasPerks: false,
      look: { ...PLAIN_LOOK, decoration: 'crown' as const },
    };
    useProfiles.setState({ summaries: { '1': summary, '2': summary } });
    appStore.setState({ me: { id: '1' } as never });
    const drawn = () => {
      const { container, unmount } = render(
        <>
          <Avatar user={user('1')} />
          <Avatar user={user('2')} />
          <Avatar user={user('2')} size={20} />
          <Avatar user={user('2')} look={null} />
        </>,
      );
      const result = [...container.querySelectorAll('.avatar')].map(
        (avatar) => avatar.querySelector('.deco') !== null,
      );
      unmount();
      return result;
    };
    expect(drawn()).toEqual([true, true, false, false]);
    useSettings.setState((state) => ({
      settings: {
        ...state.settings,
        appearance: { ...state.settings.appearance, showLooks: false },
      },
    }));
    expect(drawn()).toEqual([true, false, false, false]);
  });
});
