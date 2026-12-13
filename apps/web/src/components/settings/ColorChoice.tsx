import type { CSSProperties } from 'react';
import { fromHsl, fromNumber, numberToHex, parseHexNumber, toHex, toHsl } from '@harmony/shared';
import { blendOf } from '../../lib/profileColor.js';
import type { ColorPreset } from '../../looks/catalog.js';
import { SwitchRow } from './controls.js';

const read = (hex: string) => parseHexNumber(hex) ?? 0;

/** A color a sixth of the way round the wheel, so switching the blend on shows one at once. */
function neighbor(color: number): number {
  const [hue, saturation, lightness] = toHsl(fromNumber(color));
  return read(toHex({ ...fromHsl((hue + 60) % 360, saturation, lightness), a: 1 }));
}

/** Ready-made colors and blends, or your own from the color picker; nobody has to know a code. */
export function ColorChoice({
  label,
  presets,
  value,
  blends = false,
  noneLabel,
  onChange,
}: {
  label: string;
  presets: readonly ColorPreset[];
  value: readonly number[] | null;
  /** Whether a second color can be blended in. */
  blends?: boolean;
  noneLabel: string;
  onChange: (colors: number[] | null) => void;
}) {
  const same = (colors: readonly number[]) => value !== null && colors.join() === value.join();
  const [first = presets[0]?.colors[0] ?? 0, second] = value ?? [];
  const custom = value !== null && !presets.some((preset) => same(preset.colors));
  return (
    <div className="look-colors" role="group" aria-label={label}>
      {presets.map((preset) => (
        <button
          key={preset.name}
          type="button"
          className="swatch"
          style={{ '--swatch': blendOf(preset.colors) } as CSSProperties}
          aria-label={preset.name}
          title={preset.name}
          aria-pressed={same(preset.colors)}
          onClick={() => onChange([...preset.colors])}
        />
      ))}
      <label className="swatch-any" data-selected={custom || undefined}>
        <input
          type="color"
          aria-label={`${label}: any color`}
          value={numberToHex(first)}
          onChange={(event) =>
            onChange([read(event.target.value), ...(second === undefined ? [] : [second])])
          }
        />
        Any color
      </label>
      {second !== undefined && (
        <label className="swatch-any">
          <input
            type="color"
            aria-label={`${label}: second color`}
            value={numberToHex(second)}
            onChange={(event) => onChange([first, read(event.target.value)])}
          />
          Second color
        </label>
      )}
      {value !== null && (
        <button type="button" className="button button-ghost" onClick={() => onChange(null)}>
          {noneLabel}
        </button>
      )}
      {blends && value !== null && (
        <SwitchRow
          label="Blend two colors"
          checked={second !== undefined}
          onChange={(on) => onChange(on ? [first, neighbor(first)] : [first])}
        />
      )}
    </div>
  );
}
