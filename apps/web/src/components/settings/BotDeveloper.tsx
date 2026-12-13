import { EVENT_TYPES, type Bot, type EventType } from '@harmony/shared';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../../api/client.js';
import { describeError } from '../../lib/errors.js';
import { attempt } from '../../store/actions.js';
import { useUi } from '../../store/ui.js';
import { ConfirmDialog } from '../Overlay.js';
import { BotCommands } from './BotCommands.js';
import { DeliveryLog } from './DeliveryLog.js';
import { EVENT_INFO } from './scopes.js';
import type { Secret } from './SecretsView.js';
import { SettingsCard } from './SettingsLayout.js';

export const sameSet = <T,>(a: readonly T[], b: readonly T[]) =>
  a.length === b.length && a.every((item) => b.includes(item));

export const saveError = (failure: unknown) =>
  failure instanceof ApiError
    ? describeError(failure.code, failure.message)
    : 'Could not save the bot';

/** Everything about a bot that only matters to someone writing its program. */
export function BotDeveloper({
  bot,
  onSaved,
  onSecret,
}: {
  bot: Bot;
  onSaved: (bot: Bot) => void;
  onSecret: (secret: { title: string; items: Secret[] }) => void;
}) {
  const [confirming, setConfirming] = useState(false);

  async function newSecret() {
    setConfirming(false);
    const value = await attempt(api.rotateSigningSecret(bot.id), 'Could not make a new secret');
    if (!value) return;
    onSecret({
      title: 'New signing secret',
      items: [{ label: 'Signing secret', value, hint: 'It signs every request from now on.' }],
    });
  }

  return (
    <div className="settings-developer">
      <Delivery bot={bot} onSaved={onSaved} />

      <SettingsCard title="Identifiers">
        <dl className="kv-list">
          <div>
            <dt>Bot ID</dt>
            <dd>{bot.id}</dd>
          </div>
          <div>
            <dt>Harmony address</dt>
            <dd>{window.location.origin}</dd>
          </div>
        </dl>
        <div className="settings-row">
          <span className="settings-row-text">
            <span className="settings-row-title">Signing secret</span>
            <span className="settings-row-meta">
              Proves that a request to one of the addresses above came from Harmony.
            </span>
          </span>
          <button type="button" className="button" onClick={() => setConfirming(true)}>
            New secret
          </button>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Registered commands"
        description="Slash commands this bot has registered."
      >
        <BotCommands botId={bot.id} />
      </SettingsCard>

      <SettingsCard
        title="Event deliveries"
        description="Every event sent to the events URL, with its retry state. Records are kept for 7 days."
      >
        <DeliveryLog botId={bot.id} />
      </SettingsCard>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Make a new signing secret?"
        description="Requests are signed with it straight away. Until the bot checks with the new one, it will reject what Harmony sends."
        confirmLabel="Make a new secret"
        danger
        onConfirm={() => void newSecret()}
      />
    </div>
  );
}

function UrlField({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="url"
        inputMode="url"
        autoCapitalize="none"
        autoCorrect="off"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function Delivery({ bot, onSaved }: { bot: Bot; onSaved: (bot: Bot) => void }) {
  const commands = bot.scopes.includes('commands');
  const [interactionsUrl, setInteractionsUrl] = useState(bot.interactionsUrl ?? '');
  const [events, setEvents] = useState(bot.scopes.includes('events'));
  const [eventsUrl, setEventsUrl] = useState(bot.eventsUrl ?? '');
  const [types, setTypes] = useState<EventType[]>(bot.eventTypes);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const body = {
    scopes: [
      ...bot.scopes.filter((scope) => scope !== 'events'),
      ...(events ? (['events'] as const) : []),
    ],
    interactionsUrl: (commands && interactionsUrl.trim()) || null,
    eventsUrl: (events && eventsUrl.trim()) || null,
    eventTypes: events ? types : [],
  };
  const dirty =
    body.interactionsUrl !== bot.interactionsUrl ||
    body.eventsUrl !== bot.eventsUrl ||
    !sameSet(body.scopes, bot.scopes) ||
    !sameSet(body.eventTypes, bot.eventTypes);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const updated = await api.updateBot(bot.id, body);
      onSaved(updated);
      setInteractionsUrl(updated.interactionsUrl ?? '');
      setEventsUrl(updated.eventsUrl ?? '');
      setTypes(updated.eventTypes);
      useUi.getState().pushToast('Bot saved', 'info');
    } catch (failure) {
      setError(saveError(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="settings-form" onSubmit={(event) => void save(event)}>
      <SettingsCard
        title="Commands and buttons"
        description="By default the bot keeps a connection open and gets them there. Give an address to have Harmony call it with signed requests instead."
      >
        {commands ? (
          <>
            <UrlField
              label="Interactions URL"
              placeholder="https://bot.example.com/interactions"
              value={interactionsUrl}
              onChange={setInteractionsUrl}
            />
            <p className="field-hint" data-testid="interactions-mode">
              {interactionsUrl.trim()
                ? 'Delivery: HTTP. Harmony calls this URL.'
                : 'Delivery: gateway. They arrive on the WebSocket connection; no URL is needed.'}
            </p>
          </>
        ) : (
          <p className="field-hint">
            Turn on &quot;Answer commands and buttons&quot; and save to use this.
          </p>
        )}
      </SettingsCard>

      <SettingsCard
        title="Events"
        description="Tell the bot when something happens, without it having to ask."
      >
        <label className="switch-row">
          <span>
            <strong>Send events</strong>
            <small>Events about messages and reactions also need &quot;Read messages&quot;.</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={events}
            onChange={(event) => setEvents(event.target.checked)}
          />
        </label>
        {events && (
          <>
            <UrlField
              label="Events URL"
              placeholder="https://bot.example.com/events"
              value={eventsUrl}
              onChange={setEventsUrl}
            />
            <p className="field-hint" data-testid="events-mode">
              {eventsUrl.trim()
                ? 'Delivery: HTTP. Harmony calls this URL, signed, at least once.'
                : "Delivery: gateway. Numbered frames on the bot's WebSocket connection, which it acknowledges and resumes after a disconnect."}
            </p>
            <fieldset className="check-fieldset">
              <legend>Which ones</legend>
              <ul className="check-list">
                {EVENT_TYPES.map((type) => (
                  <li key={type}>
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={types.includes(type)}
                        onChange={(event) =>
                          setTypes(
                            event.target.checked
                              ? [...types, type]
                              : types.filter((current) => current !== type),
                          )
                        }
                      />
                      <span>
                        {EVENT_INFO[type]}
                        <small>
                          <code>{type}</code>
                        </small>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          </>
        )}
      </SettingsCard>
      {(dirty || error) && (
        <div className="save-bar">
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="button button-primary" disabled={saving || !dirty}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      )}
    </form>
  );
}
