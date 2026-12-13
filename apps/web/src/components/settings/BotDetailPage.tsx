import { BOT_NAME_MAX, type Bot, type BotScope } from '@harmony/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { api, ApiError } from '../../api/client.js';
import { useNow } from '../../hooks/useNow.js';
import { attempt, reportError } from '../../store/actions.js';
import { useApp } from '../../store/store.js';
import { useUi } from '../../store/ui.js';
import { BotAbilities } from '../bots/BotAbilities.js';
import { useBotServers } from '../bots/CreateBotDialog.js';
import { GuildIcon } from '../Avatar.js';
import { ChevronDownIcon, TrashIcon } from '../Icons.js';
import { ConfirmDialog } from '../Overlay.js';
import { Skeleton } from '../Skeleton.js';
import { BotDeveloper, sameSet, saveError } from './BotDeveloper.js';
import { botStatus } from './BotsPage.js';
import { SecretsDialog, type Secret } from './SecretsView.js';
import { SettingsCard, SettingsPage } from './SettingsLayout.js';

export function BotDetailPage() {
  const { botId = '' } = useParams();
  const [bot, setBot] = useState<Bot | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api
      .bot(botId, controller.signal)
      .then(setBot)
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) setMissing(true);
        else reportError(error, 'Could not load the bot');
      });
    return () => controller.abort();
  }, [botId]);

  if (missing) return <Navigate replace to="/settings/user/bots" />;
  return (
    <SettingsPage title={bot?.name ?? 'Bot'} back="/settings/user/bots">
      {bot === null ? <Skeleton /> : <BotEditor key={bot.id} bot={bot} onSaved={setBot} />}
    </SettingsPage>
  );
}

function BotEditor({ bot, onSaved }: { bot: Bot; onSaved: (bot: Bot) => void }) {
  const navigate = useNavigate();
  const online = useApp((state) => bot.id in state.presence);
  const now = useNow(30_000);
  const [secrets, setSecrets] = useState<{ title: string; items: Secret[] } | null>(null);
  const [confirm, setConfirm] = useState<'token' | 'delete' | null>(null);
  const [developer, setDeveloper] = useState(false);

  async function newKey() {
    setConfirm(null);
    const token = await attempt(api.rotateBotToken(bot.id), 'Could not make a new key');
    if (!token) return;
    setSecrets({
      title: 'New key',
      items: [{ label: 'Bot key', value: token, hint: 'The old key no longer works.' }],
    });
  }

  async function remove() {
    setConfirm(null);
    const removed = await attempt(
      api.deleteBot(bot.id).then(() => true),
      'Could not delete the bot',
    );
    if (removed) {
      useUi.getState().pushToast(`Deleted ${bot.name}`, 'info');
      void navigate('/settings/user/bots');
    }
  }

  return (
    <>
      <Basics bot={bot} onSaved={onSaved} />
      <Places bot={bot} onSaved={onSaved} />

      <SettingsCard
        title="Key"
        description="The program signs in with it. It is shown once; if it is lost or someone else saw it, make a new one."
      >
        <div className="settings-row">
          <span className="settings-row-text">
            <span className="settings-row-title">{botStatus(bot, online, now)}</span>
          </span>
          <button type="button" className="button" onClick={() => setConfirm('token')}>
            New key
          </button>
        </div>
      </SettingsCard>

      <button
        type="button"
        className="settings-fold"
        aria-expanded={developer}
        onClick={() => setDeveloper(!developer)}
      >
        <span>
          <strong>Developer</strong>
          <small>Addresses Harmony calls, events, commands and the delivery log.</small>
        </span>
        <ChevronDownIcon width={18} height={18} />
      </button>
      {developer && <BotDeveloper bot={bot} onSaved={onSaved} onSecret={setSecrets} />}

      <SettingsCard
        title="Delete bot"
        description="Its key stops working and it leaves every server. Its messages stay."
        danger
      >
        <button
          type="button"
          className="button button-danger-outline"
          onClick={() => setConfirm('delete')}
        >
          Delete bot
        </button>
      </SettingsCard>

      <SecretsDialog
        title={secrets?.title ?? ''}
        secrets={secrets?.items ?? null}
        onClose={() => setSecrets(null)}
      />
      <ConfirmDialog
        open={confirm === 'token'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="Make a new key?"
        description="The current key stops working at once, and the bot with it, until its program has the new one."
        confirmLabel="Make a new key"
        danger
        onConfirm={() => void newKey()}
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={`Delete ${bot.name}?`}
        description="This cannot be undone."
        confirmLabel="Delete bot"
        danger
        onConfirm={() => void remove()}
      />
    </>
  );
}

function Basics({ bot, onSaved }: { bot: Bot; onSaved: (bot: Bot) => void }) {
  const [name, setName] = useState(bot.name);
  const [scopes, setScopes] = useState<BotScope[]>(bot.scopes);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Whether it gets events is decided in the Developer section.
  const events = (list: readonly BotScope[]) => list.filter((scope) => scope !== 'events');
  const dirty = name.trim() !== bot.name || !sameSet(events(scopes), events(bot.scopes));

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const next: BotScope[] = [
        ...events(scopes),
        ...bot.scopes.filter((scope) => scope === 'events'),
      ];
      const updated = await api.updateBot(bot.id, {
        name: name.trim(),
        scopes: next,
        // Only a bot that answers commands may have the address they are sent to.
        ...(!next.includes('commands') && { interactionsUrl: null }),
      });
      onSaved(updated);
      setName(updated.name);
      setScopes(updated.scopes);
      useUi.getState().pushToast('Bot saved', 'info');
    } catch (failure) {
      setError(saveError(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="settings-form" onSubmit={(event) => void save(event)}>
      <SettingsCard title="Name">
        <label className="field">
          <input
            required
            aria-label="Bot name"
            maxLength={BOT_NAME_MAX}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
      </SettingsCard>
      <SettingsCard title="What it may do">
        <BotAbilities value={scopes} onChange={setScopes} />
      </SettingsCard>
      {(dirty || error) && (
        <div className="save-bar">
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="button button-primary" disabled={saving || !dirty || !name.trim()}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      )}
    </form>
  );
}

function Places({ bot, onSaved }: { bot: Bot; onSaved: (bot: Bot) => void }) {
  const guilds = useApp((state) => state.guilds);
  const open = useBotServers().filter((guild) => !bot.guildIds.includes(guild.id));
  const [removing, setRemoving] = useState<string | null>(null);

  async function change(work: Promise<unknown>, guildIds: string[], failure: string) {
    const done = await attempt(
      work.then(() => true),
      failure,
    );
    if (done) onSaved({ ...bot, guildIds });
  }

  return (
    <SettingsCard
      title="Where it lives"
      description="In a server it is a member like any other: it sees the channels that are not private."
    >
      {bot.guildIds.length > 0 && (
        <ul className="settings-list" aria-label="Servers">
          {bot.guildIds.map((id) => {
            const guild = guilds[id];
            return (
              <li key={id} className="settings-row">
                {guild && <GuildIcon guild={guild} size={36} />}
                <span className="settings-row-text">
                  <span className="settings-row-title">
                    {guild?.name ?? 'A server you are not in'}
                  </span>
                </span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove from ${guild?.name ?? 'that server'}`}
                  onClick={() => setRemoving(id)}
                >
                  <TrashIcon />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {open.length > 0 ? (
        <label className="field">
          <select
            aria-label="Add to a server"
            value=""
            onChange={(event) => {
              const id = event.target.value;
              void change(
                api.addGuildBot(id, bot.id),
                [...bot.guildIds, id],
                'Could not add the bot',
              );
            }}
          >
            <option value="" disabled>
              Add to a server…
            </option>
            {open.map((guild) => (
              <option key={guild.id} value={guild.id}>
                {guild.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        bot.guildIds.length === 0 && (
          <p className="empty-note">It is in no server, and there is none you may add it to.</p>
        )
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(next) => !next && setRemoving(null)}
        title={`Remove ${bot.name} from ${guilds[removing ?? '']?.name ?? 'that server'}?`}
        description="It can no longer see or post anything there, and its commands there are removed."
        confirmLabel="Remove"
        danger
        onConfirm={() => {
          const id = removing;
          setRemoving(null);
          if (!id) return;
          void change(
            api.removeGuildBot(id, bot.id),
            bot.guildIds.filter((guildId) => guildId !== id),
            'Could not remove the bot',
          );
        }}
      />
    </SettingsCard>
  );
}
