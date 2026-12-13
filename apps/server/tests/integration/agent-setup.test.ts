import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AgentSetupCode, RedeemedAgentSetup } from '@harmony/shared';
import {
  api,
  createChannel,
  createGuild,
  createInfra,
  ensureUser,
  type Infra,
  type TestApp,
} from './support/harness.js';
import { addBotToGuild, botApi, createBot } from './support/bots.js';

const uid = () => randomUUID().slice(0, 8);

describe('setup codes for Connect Claude Code', () => {
  let infra: Infra;
  let target: TestApp;

  beforeAll(async () => {
    infra = createInfra();
    target = await infra.startApp();
  });
  afterAll(() => infra.stop());

  /** What the connect script sends: no Tailscale identity, no bot token, no Origin. */
  const redeem = async (code: string) => {
    const res = await fetch(`${target.url}/api/agent-setup/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    return { status: res.status, body: await res.json() };
  };

  async function world() {
    const owner = `owner-${uid()}@example.com`;
    const alice = `alice-${uid()}@example.com`;
    await ensureUser(infra.db, owner);
    const guildId = await createGuild(infra.db, owner, [alice]);
    const dashboardId = await createChannel(infra.db, [owner, alice], {
      guildId,
      createdBy: owner,
      kind: 'dashboard',
    });
    const made = await createBot(target, owner, {
      name: 'Claude on laptop',
      scopes: ['channels.read', 'panels.write', 'commands'],
    });
    await addBotToGuild(target, owner, guildId, made.bot.id);
    const path = `/api/bots/${made.bot.id}/agent-setup`;
    const choices = { channelId: dashboardId, approvals: true, showText: false };
    const create = (login: string, body: unknown = choices) =>
      api(target, login)(path, { method: 'POST', body });
    const waiting = async (login: string) => (await api(target, login)(path)).body;
    return { owner, alice, guildId, dashboardId, made, choices, create, waiting, path };
  }

  it('trades a code for a new token once, and ends the old token', async () => {
    const w = await world();
    const created = await w.create(w.owner);
    expect(created.status).toBe(201);
    const { code, expiresAt } = created.body as AgentSetupCode;
    expect(Date.parse(expiresAt)).toBeGreaterThan(Date.now());
    expect(await w.waiting(w.owner)).toEqual({ waiting: true });

    const first = await redeem(code);
    expect(first.status).toBe(200);
    const { token, ...rest } = first.body as RedeemedAgentSetup;
    expect(rest).toEqual({ ...w.choices, name: 'Claude on laptop' });
    expect((await botApi(target, token)('/api/me')).status).toBe(200);
    expect((await botApi(target, w.made.token)('/api/me')).status).toBe(401);
    expect(await w.waiting(w.owner)).toEqual({ waiting: false });

    const second = await redeem(code);
    expect(second.status).toBe(410);
    expect(second.body).toMatchObject({ code: 'setup_code_used' });
    expect((await botApi(target, token)('/api/me')).status).toBe(200);
  });

  it('lets only one of several computers use a code at the same moment', async () => {
    const w = await world();
    const { code } = (await w.create(w.owner)).body as AgentSetupCode;
    const all = await Promise.all(Array.from({ length: 5 }, () => redeem(code)));
    expect(all.map((res) => res.status).sort()).toEqual([200, 410, 410, 410, 410]);
  });

  it('forgets the earlier code when a new one is made', async () => {
    const w = await world();
    const old = (await w.create(w.owner)).body as AgentSetupCode;
    const fresh = (await w.create(w.owner)).body as AgentSetupCode;
    expect((await redeem(old.code)).status).toBe(410);
    expect((await redeem(fresh.code)).status).toBe(200);
  });

  it('belongs to the owner of the bot, and only for a dashboard channel both can see', async () => {
    const w = await world();
    expect((await w.create(w.alice)).status).toBe(404);
    expect((await api(target, w.alice)(w.path)).status).toBe(404);
    expect((await botApi(target, w.made.token)(w.path, { method: 'POST' })).status).toBe(403);

    const text = await createChannel(infra.db, [w.owner], {
      guildId: w.guildId,
      createdBy: w.owner,
    });
    const notDashboard = await w.create(w.owner, { ...w.choices, channelId: text });
    expect(notDashboard.status).toBe(400);
    expect(notDashboard.body).toMatchObject({ code: 'not_a_dashboard' });

    const stranger = await world();
    const elsewhere = await w.create(w.owner, { ...w.choices, channelId: stranger.dashboardId });
    expect(elsewhere.status).toBeGreaterThanOrEqual(403);
  });

  it('stores no code and no token in Redis', async () => {
    const w = await world();
    const { code } = (await w.create(w.owner)).body as AgentSetupCode;
    const keys = await infra.redis.keys('harmony:agent-setup:*');
    const values = await Promise.all(keys.map((key) => infra.redis.get(key)));
    expect(keys.length).toBeGreaterThan(0);
    expect(JSON.stringify([keys, values])).not.toContain(code);
    expect(JSON.stringify(values)).not.toContain(w.made.token);
  });
});
