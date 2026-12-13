import { BOT_NAME_MAX, type BotScope, type ChannelSummary } from '@harmony/shared';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../../api/client.js';
import { startKind } from '../../lib/botStart.js';
import { channelPath } from '../../lib/paths.js';
import { attempt, loadPermissions } from '../../store/actions.js';
import { guildChannels, sortGuilds } from '../../store/selectors.js';
import { appStore, useApp } from '../../store/store.js';
import { Modal } from '../Overlay.js';
import { RevealOnce } from '../RevealOnce.js';
import { BotAbilities } from './BotAbilities.js';
import { BotStartGuide } from './BotStartGuide.js';

const NEW = 'new';
const NOWHERE = '';

interface Created {
  id: string;
  token: string;
  channel: ChannelSummary | null;
}

/** The servers the signed-in user may add a bot to. */
export function useBotServers() {
  const guilds = useApp((state) => state.guilds);
  const permissions = useApp((state) => state.guildPermissions);
  useEffect(() => {
    for (const id of Object.keys(guilds)) {
      if (!appStore.getState().guildPermissions[id]) void loadPermissions(id);
    }
  }, [guilds]);
  return useMemo(
    () =>
      sortGuilds(Object.values(guilds)).filter(({ id }) => {
        const mine = permissions[id];
        return mine && (mine.administrator || mine.permissions.includes('manage_guild'));
      }),
    [guilds, permissions],
  );
}

const dashboardName = (bot: string) =>
  bot
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'dashboard';

/**
 * Makes a bot in three short steps: who it is and what it may do, where it lives, and its key.
 * Opened from a server or a channel, the place is already chosen. Nothing is created before the
 * last step, and a step that fails takes the bot back.
 */
export function CreateBotDialog({
  open,
  onOpenChange,
  guildId,
  channel: here,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  guildId?: string;
  channel?: ChannelSummary;
  onCreated?: () => void;
}) {
  const navigate = useNavigate();
  const servers = useBotServers();
  const channels = useApp((state) => state.channels);
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<BotScope[]>(['panels.write', 'messages.write']);
  const [placing, setPlacing] = useState(false);
  const [server, setServer] = useState<string | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);

  const serverId = here?.guildId ?? guildId ?? server ?? servers[0]?.id ?? NOWHERE;
  const permissions = useApp((state) => state.guildPermissions[serverId]);
  const mayCreate =
    permissions !== undefined &&
    (permissions.administrator || permissions.permissions.includes('manage_channels'));
  const panels = scopes.includes('panels.write');
  const speaks = panels || scopes.includes('messages.write');
  const options = guildChannels(Object.values(channels), serverId).filter(
    (channel) => panels || channel.kind !== 'dashboard',
  );
  const dashboards = options.filter((channel) => channel.kind === 'dashboard');
  const texts = options.filter((channel) => channel.kind !== 'dashboard');
  const preferred =
    (panels ? (dashboards[0]?.id ?? (mayCreate ? NEW : undefined)) : undefined) ??
    texts.find((channel) => channel.name === 'general')?.id ??
    texts[0]?.id ??
    NOWHERE;
  const target = place !== null && (place === NEW || channels[place]) ? place : preferred;

  async function make(): Promise<Created> {
    const { bot, token } = await api.createBot({ name: name.trim(), scopes });
    try {
      if (!serverId) return { id: bot.id, token, channel: null };
      await api.addGuildBot(serverId, bot.id);
      if (!speaks) return { id: bot.id, token, channel: null };
      let channel = here ?? channels[target] ?? null;
      if (!here && target === NEW) {
        channel = await api.createChannel(serverId, {
          name: dashboardName(name),
          isPrivate: false,
          kind: 'dashboard',
        });
        appStore.getState().upsertChannel(channel);
      } else if (channel?.isPrivate) await api.addChannelMember(channel.id, bot.id);
      return { id: bot.id, token, channel };
    } catch (error) {
      await api.deleteBot(bot.id).catch(() => undefined);
      throw error;
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!here && !placing) return setPlacing(true);
    setBusy(true);
    const result = await attempt(make(), 'Could not create the bot');
    setBusy(false);
    if (!result) return;
    setCreated(result);
    onCreated?.();
  }

  function close() {
    onOpenChange(false);
    setName('');
    setScopes(['panels.write', 'messages.write']);
    setPlacing(false);
    setServer(null);
    setPlace(null);
    setCreated(null);
  }

  const kind = created?.channel && startKind(scopes, created.channel.kind === 'dashboard');
  const title = created ? `${name.trim()} is ready` : placing ? 'Where does it live?' : 'New bot';
  return (
    <Modal
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      title={title}
      {...(!created &&
        !placing && {
          description:
            'A bot is an account for a program: yours, one you found, or one an AI writes for you.',
        })}
    >
      {created ? (
        <div className="form">
          <div className="field">
            <span>Its key</span>
            <RevealOnce
              label="Bot key"
              value={created.token}
              hint="The program signs in with it, so treat it like a password."
            />
          </div>
          {created.channel && kind && (
            <BotStartGuide
              token={created.token}
              botName={name.trim()}
              channel={created.channel}
              kind={kind}
            />
          )}
          <div className="modal-actions">
            <Link
              to={`/settings/user/bots/${created.id}`}
              className="button button-ghost"
              onClick={close}
            >
              Bot settings
            </Link>
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                const to = !here && created.channel;
                close();
                if (to) void navigate(channelPath(to));
              }}
            >
              {created.channel && !here ? `Go to #${created.channel.name ?? ''}` : 'Done'}
            </button>
          </div>
        </div>
      ) : (
        <form className="form" onSubmit={(event) => void submit(event)}>
          {placing ? (
            <>
              {!guildId && (
                <label className="field">
                  <span>Server</span>
                  <select
                    autoFocus
                    aria-label="Server"
                    value={serverId}
                    onChange={(event) => {
                      setServer(event.target.value);
                      setPlace(null);
                    }}
                  >
                    {servers.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                    <option value={NOWHERE}>Nowhere yet</option>
                  </select>
                </label>
              )}
              {serverId && speaks && (
                <label className="field">
                  <span>Channel to start in</span>
                  <select
                    aria-label="Channel to start in"
                    value={target}
                    onChange={(event) => setPlace(event.target.value)}
                  >
                    {panels && mayCreate && (
                      <option value={NEW}>New dashboard: #{dashboardName(name)}</option>
                    )}
                    {dashboards.length > 0 && (
                      <optgroup label="Dashboards">
                        {dashboards.map((channel) => (
                          <option key={channel.id} value={channel.id}>
                            #{channel.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {texts.length > 0 && (
                      <optgroup label="Text channels">
                        {texts.map((channel) => (
                          <option key={channel.id} value={channel.id}>
                            #{channel.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>
              )}
              <p className="field-hint">
                {serverId
                  ? 'Like any member, it can use every channel in the server that is not private.'
                  : servers.length === 0
                    ? 'You need a server where you may add bots. You can make the bot now and ask someone who runs a server to let you add it.'
                    : 'You can add it to a server later, from its settings.'}
              </p>
            </>
          ) : (
            <>
              <label className="field">
                <span>Name</span>
                <input
                  autoFocus
                  required
                  aria-label="Bot name"
                  maxLength={BOT_NAME_MAX}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Home server"
                />
              </label>
              <fieldset className="check-fieldset">
                <legend>What may it do?</legend>
                <BotAbilities value={scopes} onChange={setScopes} />
              </fieldset>
            </>
          )}
          <div className="modal-actions">
            <button
              type="button"
              className="button"
              onClick={() => (placing ? setPlacing(false) : close())}
            >
              {placing ? 'Back' : 'Cancel'}
            </button>
            <button
              className="button button-primary"
              disabled={busy || !name.trim() || scopes.length === 0}
            >
              {here || placing ? 'Create bot' : 'Next'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
