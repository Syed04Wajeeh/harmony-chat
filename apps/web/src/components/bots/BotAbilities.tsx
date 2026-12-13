import type { BotScope } from '@harmony/shared';
import { ABILITIES, ABILITY_INFO } from '../settings/scopes.js';

/** What a bot may do, in plain words. Scopes it does not show are left as they are. */
export function BotAbilities({
  value,
  onChange,
}: {
  value: readonly BotScope[];
  onChange: (scopes: BotScope[]) => void;
}) {
  return (
    <ul className="check-list">
      {ABILITIES.map((scope) => (
        <li key={scope}>
          <label className="check-row">
            <input
              type="checkbox"
              checked={value.includes(scope)}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [...value, scope]
                    : value.filter((current) => current !== scope),
                )
              }
            />
            <span>
              <strong>{ABILITY_INFO[scope].label}</strong>
              <small>{ABILITY_INFO[scope].description}</small>
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}
