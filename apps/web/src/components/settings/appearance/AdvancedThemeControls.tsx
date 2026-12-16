import { isValidTokenValue, type ThemeBase, type ThemeTokens } from '@harmony/shared';
import { useState } from 'react';
import {
  RADIUS_FIELDS,
  TOKEN_GROUPS,
  autoFixContrast,
  checkContrast,
  keepAlpha,
  toInputHex,
  type TokenField,
} from '../../../lib/themeEditor.js';
import { RangeField, Segmented } from '../controls.js';
import { SettingsCard } from '../SettingsLayout.js';

function ColorField({
  field,
  value,
  onChange,
}: {
  field: TokenField;
  value: string | undefined;
  onChange: (value: string) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const invalid = text !== null && !isValidTokenValue(field.token, text.trim());
  return (
    <div className="color-field" data-invalid={invalid || undefined}>
      <input
        type="color"
        aria-label={`${field.label} color picker`}
        value={toInputHex(value)}
        onChange={(event) => {
          setText(null);
          onChange(keepAlpha(value, event.target.value));
        }}
      />
      <span className="color-field-label">
        <span>{field.label}</span>
        {field.hint && <small>{field.hint}</small>}
      </span>
      <input
        type="text"
        className="color-text"
        aria-label={`${field.label} value`}
        aria-invalid={invalid}
        spellCheck={false}
        value={text ?? value ?? ''}
        onChange={(event) => {
          setText(event.target.value);
          if (isValidTokenValue(field.token, event.target.value.trim())) {
            onChange(event.target.value.trim());
          }
        }}
        onBlur={() => setText(null)}
      />
    </div>
  );
}

function ContrastPanel({ tokens, onFix }: { tokens: ThemeTokens; onFix: () => void }) {
  const results = checkContrast(tokens);
  const failing = results.filter((result) => result.level === 'fail');
  return (
    <SettingsCard
      title="Contrast"
      description="WCAG 2.2 ratios for the pairs the interface relies on. AA needs 4.5:1 for text, AAA needs 7:1."
    >
      <ul className="contrast-list">
        {results.map(({ check, ratio, level }) => (
          <li key={check.id} data-level={level} data-contrast={check.id}>
            <span
              className="contrast-sample"
              aria-hidden="true"
              style={{ background: tokens['color-bg-panel'] }}
            >
              <i
                style={{
                  color: tokens[check.foreground],
                  background: tokens[check.backgrounds[0] ?? 'color-bg-panel'],
                }}
              >
                Aa
              </i>
            </span>
            <span className="contrast-label">{check.label}</span>
            <span className="contrast-ratio">{ratio.toFixed(1)}:1</span>
            <span className="contrast-badge" data-level={level}>
              {level === 'fail' ? 'Fail' : level}
            </span>
          </li>
        ))}
      </ul>
      <div className="contrast-summary" role="status">
        {failing.length === 0 ? (
          <p>Every pair reaches AA.</p>
        ) : (
          <p className="contrast-warning">
            {failing.length === 1 ? '1 pair is' : `${String(failing.length)} pairs are`} below AA
            and may be hard to read: {failing.map((r) => r.check.label.toLowerCase()).join(', ')}.
          </p>
        )}
        <button type="button" className="button" disabled={failing.length === 0} onClick={onFix}>
          Auto-fix
        </button>
      </div>
    </SettingsCard>
  );
}

interface ThemeColors {
  base: ThemeBase;
  tokens: ThemeTokens;
}

/** Every color by hand, for people who want that. Nothing here is corrected unless asked. */
export function AdvancedThemeControls({
  theme,
  onChange,
}: {
  theme: ThemeColors;
  onChange: (theme: ThemeColors, control?: string) => void;
}) {
  const setToken = (token: keyof ThemeTokens, value: string) =>
    onChange({ ...theme, tokens: { ...theme.tokens, [token]: value } }, token);
  const radius = (token: 'radius-panel' | 'radius-card' | 'radius-control') =>
    Number.parseFloat(theme.tokens[token] ?? '0');
  return (
    <>
      <SettingsCard
        title="Base"
        description="Sets browser chrome and form controls. The colors below do the rest."
      >
        <Segmented
          legend="Base"
          name="theme-base"
          options={['dark', 'light'] as const}
          labels={{ dark: 'Dark', light: 'Light' }}
          value={theme.base}
          onChange={(base) => onChange({ ...theme, base })}
        />
      </SettingsCard>
      <ContrastPanel
        tokens={theme.tokens}
        onFix={() => onChange({ ...theme, tokens: autoFixContrast(theme.tokens) })}
      />

      {TOKEN_GROUPS.map((group) => (
        <SettingsCard key={group.id} title={group.title}>
          <div className="color-grid">
            {group.fields.map((field) => (
              <ColorField
                key={field.token}
                field={field}
                value={theme.tokens[field.token]}
                onChange={(value) => setToken(field.token, value)}
              />
            ))}
          </div>
        </SettingsCard>
      ))}

      <SettingsCard title="Shape" description="Corner roundness across the interface.">
        {RADIUS_FIELDS.map(({ token, label, max }) => (
          <RangeField
            key={token}
            label={label}
            min={0}
            max={max}
            step={1}
            value={radius(token)}
            format={(value) => `${String(value)}px`}
            onChange={(value) => setToken(token, `${String(value)}px`)}
          />
        ))}
        <RangeField
          label="Avatars"
          min={0}
          max={50}
          step={1}
          value={Number.parseFloat(theme.tokens['avatar-shape'] ?? '30')}
          format={(value) =>
            value >= 50 ? 'Circle' : value === 0 ? 'Square' : `${String(value)}%`
          }
          onChange={(value) => setToken('avatar-shape', `${String(value)}%`)}
        />
      </SettingsCard>
    </>
  );
}
