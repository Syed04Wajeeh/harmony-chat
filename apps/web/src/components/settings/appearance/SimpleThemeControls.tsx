import type { ReactNode } from 'react';
import {
  LOOKS,
  MAKER_COLORS,
  STEPS,
  makeTheme,
  surprise,
  withLook,
  type Recipe,
} from '../../../lib/themeMaker.js';
import { toInputHex } from '../../../lib/themeEditor.js';
import { RangeField } from '../controls.js';
import { SettingsCard } from '../SettingsLayout.js';
import { ThemeMiniPreview } from './ThemePreview.js';

const words =
  (...[low, middle, high]: [string, string, string]) =>
  (value: number) =>
    value <= STEPS * 0.3 ? low : value <= STEPS * 0.6 ? middle : high;

const SLIDERS = [
  { key: 'brightness', label: 'Brightness', format: words('Darker', 'Medium', 'Brighter') },
  { key: 'strength', label: 'Color', format: words('Subtle', 'Medium', 'Strong') },
  { key: 'corners', label: 'Corners', format: words('Sharp', 'Soft', 'Round') },
] as const;

/** A theme in three choices. Everything else is worked out, and text always stays readable. */
export function SimpleThemeControls({
  recipe,
  note,
  onChange,
}: {
  recipe: Recipe;
  note?: ReactNode;
  onChange: (recipe: Recipe, control?: string) => void;
}) {
  const picked = recipe.color.toLowerCase();
  const isSwatch = MAKER_COLORS.some((color) => color.hex === picked);
  return (
    <>
      {note}
      <SettingsCard title="1. Pick a look">
        <div className="look-grid" role="group" aria-label="Look">
          {LOOKS.map((look) => {
            const option = look.id === recipe.look ? recipe : withLook(recipe, look.id);
            return (
              <button
                key={look.id}
                type="button"
                className="look"
                aria-pressed={look.id === recipe.look}
                onClick={() => onChange(option)}
              >
                <ThemeMiniPreview theme={makeTheme(option)} />
                <span>{look.name}</span>
              </button>
            );
          })}
        </div>
        <button type="button" className="button" onClick={() => onChange(surprise(recipe))}>
          Surprise me
        </button>
      </SettingsCard>
      <SettingsCard title="2. Pick a color">
        <div className="swatches" role="group" aria-label="Color">
          {MAKER_COLORS.map((color) => (
            <button
              key={color.hex}
              type="button"
              className="swatch"
              style={{ background: color.hex }}
              aria-label={color.name}
              title={color.name}
              aria-pressed={color.hex === picked}
              onClick={() => onChange({ ...recipe, color: color.hex })}
            />
          ))}
          <label className="swatch-any" data-selected={!isSwatch || undefined}>
            <input
              type="color"
              value={toInputHex(recipe.color)}
              onChange={(event) => onChange({ ...recipe, color: event.target.value }, 'color')}
            />
            Any color
          </label>
        </div>
      </SettingsCard>
      <SettingsCard title="3. Adjust it">
        {SLIDERS.map(({ key, label, format }) => (
          <RangeField
            key={key}
            label={label}
            min={0}
            max={STEPS}
            step={1}
            value={recipe[key]}
            format={format}
            onChange={(value) => onChange({ ...recipe, [key]: value }, key)}
          />
        ))}
      </SettingsCard>
    </>
  );
}
