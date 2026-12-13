import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { AccessToken, TokenVerifier } from 'livekit-server-sdk';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Role, VoiceAdminInfo, VoiceInfo, VoiceMember, VoicePass } from '@harmony/shared';
import { LiveKitMedia, type MediaParticipant, type VoiceMedia } from '../../src/voice/media.js';
import { addBotToGuild, botApi, createBot } from './support/bots.js';
import {
  TestSocket,
  api,
  createChannel,
  createGuild,
  createInfra,
  ensureUser,
  settle,
  type Infra,
  type TestApp,
} from './support/harness.js';

const SECRET = 'voice-test-secret-voice-test-secret-0123456789';
const uid = () => randomUUID().slice(0, 8);

/** A media server in memory. `arrive` is what a browser does with its pass. */
class FakeMedia implements VoiceMedia {
  open = new Map<string, Map<string, MediaParticipant>>();
  down = false;

  private call<T>(work: () => T): Promise<T> {
    return this.down ? Promise.reject(new Error('connection refused')) : Promise.resolve(work());
  }
  openRoom(channelId: string) {
    return this.call(() => {
      if (!this.open.has(channelId)) this.open.set(channelId, new Map());
    });
  }
  closeRoom(channelId: string) {
    return this.call(() => void this.open.delete(channelId));
  }
  rooms() {
    return this.call(() => [...this.open.keys()]);
  }
  participants(channelId: string) {
    return this.call(() => [...(this.open.get(channelId)?.values() ?? [])].map((p) => ({ ...p })));
  }
  remove(channelId: string, userId: string) {
    return this.call(() => void this.open.get(channelId)?.delete(userId));
  }
  setCanSpeak(channelId: string, userId: string, canSpeak: boolean) {
    return this.call(() => {
      const person = this.open.get(channelId)?.get(userId);
      if (person) person.canSpeak = canSpeak;
    });
  }
  pass(request: object) {
    return Promise.resolve(JSON.stringify(request));
  }
  verifyWebhook(body: string, authorization: string | undefined) {
    return authorization === `signed ${body}`
      ? Promise.resolve()
      : Promise.reject(new Error('bad signature'));
  }

  arrive(pass: VoicePass) {
    const person = JSON.parse(pass.token) as Omit<MediaParticipant, 'active'>;
    this.open.get(person.channelId)?.set(person.userId, { ...person, active: true });
  }
  has(channelId: string, userId: string) {
    return this.open.get(channelId)?.has(userId) ?? false;
  }
}

/** The test client has no offline queue, so using it before it is connected fails. */
const connected = async ({ redis }: Infra) => {
  if (redis.status !== 'ready') await once(redis, 'ready');
};

async function until(check: () => boolean | Promise<boolean>, what: string, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await settle(15);
  }
}

describe('voice channels', () => {
  let infra: Infra;
  let media: FakeMedia;
  let one: TestApp;
  let two: TestApp;
  const sockets: TestSocket[] = [];

  // Long sweep: these tests show that webhooks and permission changes are enough by themselves.
  const env = { VOICE: 'voice', LIVEKIT_API_SECRET: SECRET, VOICE_SWEEP_MS: '600000' };

  beforeAll(async () => {
    infra = createInfra();
    await connected(infra);
    media = new FakeMedia();
    one = await infra.startApp(env, undefined, undefined, media);
    two = await infra.startApp(env, undefined, undefined, media);
  });
  beforeEach(async () => {
    media.down = false;
    media.open.clear();
    await infra.redis.del('harmony:voice:seats');
    await infra.db.deleteFrom('instance_settings').execute();
  });
  afterEach(async () => {
    await Promise.all(sockets.splice(0).map((socket) => socket.close()));
  });
  afterAll(() => infra.stop());

  const webhook = (target = one, body = '{"event":"participant_joined"}') =>
    fetch(`${target.url}/api/voice/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/webhook+json', authorization: `signed ${body}` },
      body,
    });

  async function world() {
    const logins = {
      owner: `owner-${uid()}@example.com`,
      ann: `ann-${uid()}@example.com`,
      ben: `ben-${uid()}@example.com`,
    };
    const guildId = await createGuild(infra.db, logins.owner, [logins.ann, logins.ben]);
    const voice = (name: string) =>
      createChannel(infra.db, [logins.owner], { guildId, kind: 'voice', name });
    const lounge = await voice('lounge');
    const games = await voice('games');
    const ids = {
      owner: await ensureUser(infra.db, logins.owner),
      ann: await ensureUser(infra.db, logins.ann),
      ben: await ensureUser(infra.db, logins.ben),
    };
    type Who = keyof typeof logins;
    const as = (who: Who, on = one) => api(on, logins[who]);
    const ask = (who: Who, channelId: string, session = `session-${who}`, on = one) =>
      as(who, on)(`/api/voice/channels/${channelId}/join`, { method: 'POST', body: { session } });
    const info = async (who: Who = 'owner', on = one) =>
      (await as(who, on)('/api/voice')).body as VoiceInfo;
    const members = async (channelId: string, on = one): Promise<VoiceMember[]> =>
      (await info('owner', on)).rooms.find((room) => room.channelId === channelId)?.members ?? [];
    /** Asks for a pass, uses it, and waits until everyone can see the person. */
    const join = async (who: Who, channelId: string, session = `session-${who}`, on = one) => {
      const res = await ask(who, channelId, session, on);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      media.arrive(res.body as VoicePass);
      expect((await webhook(on)).status).toBe(204);
      await until(async () => (await members(channelId)).some((m) => m.userId === ids[who]), who);
      return res.body as VoicePass;
    };
    const socket = async (who: Who, on = one) => {
      const created = await TestSocket.connect(on, logins[who]);
      sockets.push(created);
      await created.waitFor('hello');
      return created;
    };
    const setEveryone = async (change: (keys: string[]) => string[]) => {
      const list = (await as('owner')(`/api/guilds/${guildId}/roles`)).body as { roles: Role[] };
      const role = list.roles.find((candidate) => candidate.isDefault) as Role;
      const res = await as('owner')(`/api/guilds/${guildId}/roles/${role.id}`, {
        method: 'PATCH',
        body: { permissions: change(role.permissions) },
      });
      expect(res.status).toBe(200);
    };
    const makeModerator = async (who: Who) => {
      const role = (
        await as('owner')(`/api/guilds/${guildId}/roles`, {
          method: 'POST',
          body: { name: 'Host', permissions: ['moderate_voice'] },
        })
      ).body as Role;
      await as('owner')(`/api/guilds/${guildId}/members/${ids[who]}/roles/${role.id}`, {
        method: 'PUT',
      });
    };
    return {
      logins,
      ids,
      guildId,
      lounge,
      games,
      as,
      ask,
      join,
      info,
      members,
      socket,
      setEveryone,
      makeModerator,
    };
  }
  type World = Awaited<ReturnType<typeof world>>;

  it('shows someone once their audio is connected, on every instance, and not before', async () => {
    const w = await world();
    const watcher = await w.socket('ben', two);
    await watcher.subscribe(w.lounge);
    const pass = (await w.ask('ann', w.lounge)).body as VoicePass;
    expect(pass).toMatchObject({ channelId: w.lounge, canSpeak: true });
    expect(await w.members(w.lounge)).toEqual([]);

    media.arrive(pass);
    await webhook();
    const [frame] = await watcher.waitFor('voice.members');
    expect(frame).toMatchObject({
      channelId: w.lounge,
      members: [{ userId: w.ids.ann, muted: false, canSpeak: true }],
    });
    expect((await w.members(w.lounge, two)).map((m) => m.userId)).toEqual([w.ids.ann]);
  });

  it('takes people out when they leave, and when their connection is lost', async () => {
    const w = await world();
    await w.join('ann', w.lounge);
    await w.join('ben', w.lounge);
    const left = await w.as('ann')('/api/voice/me?session=session-ann', { method: 'DELETE' });
    expect(left.status).toBe(204);
    expect((await w.members(w.lounge)).map((m) => m.userId)).toEqual([w.ids.ben]);
    expect(media.has(w.lounge, w.ids.ann)).toBe(false);

    media.open.get(w.lounge)?.delete(w.ids.ben);
    await webhook(two);
    await until(async () => (await w.members(w.lounge)).length === 0, 'ben to be gone');
  });

  it('shows who muted and deafened themselves, only from the device in the call', async () => {
    const w = await world();
    await w.join('ann', w.lounge);
    const set = (session: string) =>
      w.as('ann')('/api/voice/me', {
        method: 'PATCH',
        body: { session, muted: true, deafened: true },
      });
    await set('another-device');
    expect((await w.members(w.lounge))[0]).toMatchObject({ muted: false, deafened: false });
    await set('session-ann');
    expect((await w.members(w.lounge))[0]).toMatchObject({ muted: true, deafened: true });
  });

  it('keeps people without access out', async () => {
    const w = await world();
    const outsider = api(one, `out-${uid()}@example.com`);
    const join = { method: 'POST', body: { session: 'session-out' } };
    expect((await outsider(`/api/voice/channels/${w.lounge}/join`, join)).status).toBe(403);

    const text = await createChannel(infra.db, [w.logins.owner], { guildId: w.guildId });
    expect((await w.ask('ann', text)).status).toBe(403);

    await w.setEveryone((keys) => keys.filter((key) => key !== 'connect_voice'));
    expect((await w.ask('ann', w.lounge)).body).toMatchObject({ code: 'missing_permission' });
    expect((await w.ask('owner', w.lounge)).status).toBe(200);
  });

  it('gives listeners a pass that cannot speak, and lets them speak when that changes', async () => {
    const w = await world();
    await w.setEveryone((keys) => keys.filter((key) => key !== 'speak_voice'));
    const pass = await w.join('ann', w.lounge);
    expect(pass.canSpeak).toBe(false);
    expect((await w.members(w.lounge))[0]).toMatchObject({
      canSpeak: false,
      mutedByModerator: false,
    });
    await w.setEveryone((keys) => [...keys, 'speak_voice']);
    await until(
      () => media.open.get(w.lounge)?.get(w.ids.ann)?.canSpeak === true,
      'the media server to allow speaking',
    );
    await until(async () => (await w.members(w.lounge))[0]?.canSpeak === true, 'the list');
  });

  describe('ends the call when', () => {
    const cases: {
      name: string;
      reason: string;
      act: (w: World) => Promise<{ status: number } | undefined>;
    }[] = [
      {
        name: 'the connect permission is taken away',
        reason: 'no_access',
        act: async (w) => {
          await w.setEveryone((keys) => keys.filter((key) => key !== 'connect_voice'));
          return undefined;
        },
      },
      {
        name: 'the channel is hidden from them',
        reason: 'no_access',
        act: (w) =>
          w.as('owner')(`/api/channels/${w.lounge}/overwrites/member/${w.ids.ann}`, {
            method: 'PUT',
            body: { allow: [], deny: ['view_channel'] },
          }),
      },
      {
        name: 'they are kicked',
        reason: 'no_access',
        act: (w) =>
          w.as('owner')(`/api/guilds/${w.guildId}/members/${w.ids.ann}`, { method: 'DELETE' }),
      },
      {
        name: 'they leave the server',
        reason: 'no_access',
        act: (w) => w.as('ann')(`/api/guilds/${w.guildId}/leave`, { method: 'POST' }),
      },
      {
        name: 'the channel is archived',
        reason: 'channel_closed',
        act: (w) =>
          w.as('owner')(`/api/channels/${w.lounge}`, {
            method: 'PATCH',
            body: { archived: true },
          }),
      },
      {
        name: 'the server is deleted',
        reason: 'channel_closed',
        act: (w) => w.as('owner')(`/api/guilds/${w.guildId}`, { method: 'DELETE' }),
      },
      {
        name: 'a moderator disconnects them',
        reason: 'removed',
        act: (w) =>
          w.as('owner')(`/api/voice/channels/${w.lounge}/members/${w.ids.ann}`, {
            method: 'DELETE',
          }),
      },
    ];
    it.each(cases)('$name', async ({ act, reason }) => {
      const w = await world();
      await w.join('ann', w.lounge);
      const device = await w.socket('ann', two);
      const result = await act(w);
      if (result) expect(result.status).toBeLessThan(300);
      await until(() => !media.has(w.lounge, w.ids.ann), 'the connection to be cut');
      const [ended] = await device.waitFor('voice.ended');
      expect(ended).toMatchObject({ channelId: w.lounge, session: 'session-ann', reason });
      await until(async () => (await infra.redis.hlen('harmony:voice:seats')) === 0, 'the seat');
    });
  });

  it('removes someone who comes back with an old pass after losing access', async () => {
    const w = await world();
    const pass = await w.join('ann', w.lounge);
    await w.join('ben', w.lounge);
    await w.as('owner')(`/api/guilds/${w.guildId}/members/${w.ids.ann}`, { method: 'DELETE' });
    await until(() => !media.has(w.lounge, w.ids.ann), 'ann to be removed');
    media.arrive(pass);
    await webhook();
    await until(() => !media.has(w.lounge, w.ids.ann), 'ann to be removed again');
    expect((await w.members(w.lounge)).map((m) => m.userId)).toEqual([w.ids.ben]);
  });

  it('counts people who are still connecting against both limits', async () => {
    const w = await world();
    const admin = `admin-${uid()}@example.com`;
    await ensureUser(infra.db, admin, { admin: true });
    const limits = (body: object) => api(one, admin)('/api/admin/voice', { method: 'PATCH', body });
    expect((await limits({ maxPerChannel: 2 })).status).toBe(200);
    const results = await Promise.all([
      w.ask('owner', w.lounge, 'session-1', one),
      w.ask('ann', w.lounge, 'session-2', two),
      w.ask('ben', w.lounge, 'session-3', one),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 409]);
    expect(results.find((r) => r.status === 409)?.body).toMatchObject({
      code: 'voice_channel_full',
    });

    await infra.redis.del('harmony:voice:seats');
    await limits({ maxPerChannel: 10, maxTotal: 2 });
    await w.join('owner', w.lounge);
    await w.join('ann', w.games);
    expect((await w.ask('ben', w.games)).body).toMatchObject({ code: 'voice_full' });
    // Someone already in a call can still switch.
    expect((await w.ask('ann', w.lounge)).status).toBe(200);
    expect((await limits({ maxPerChannel: 1 })).status).toBe(400);
  });

  it('switches channels cleanly: one place at a time, and no goodbye to the same device', async () => {
    const w = await world();
    const device = await w.socket('ann');
    await w.join('ann', w.lounge);
    await w.join('ann', w.games);
    expect(media.has(w.lounge, w.ids.ann)).toBe(false);
    expect(await w.members(w.lounge)).toEqual([]);
    expect((await w.members(w.games)).map((m) => m.userId)).toEqual([w.ids.ann]);
    await settle();
    expect(device.of('voice.ended')).toEqual([]);
  });

  it('moves the call to the newest device and tells the old one', async () => {
    const w = await world();
    const device = await w.socket('ann', two);
    await w.join('ann', w.lounge, 'session-laptop');
    await w.join('ann', w.lounge, 'session-phone', two);
    const [ended] = await device.waitFor('voice.ended');
    expect(ended).toMatchObject({ session: 'session-laptop', reason: 'taken_over' });
    expect(await w.members(w.lounge)).toHaveLength(1);
    // The old device closing its tab must not end the new call.
    await w.as('ann')('/api/voice/me?session=session-laptop', { method: 'DELETE' });
    expect(await w.members(w.lounge)).toHaveLength(1);
  });

  it('lets moderators mute, move and disconnect people who rank below them', async () => {
    const w = await world();
    const path = (who: 'owner' | 'ann') => `/api/voice/channels/${w.lounge}/members/${w.ids[who]}`;
    const patch = (body: object) => ({ method: 'PATCH', body });
    await w.join('ann', w.lounge);
    await w.join('owner', w.lounge);

    expect((await w.as('ben')(path('ann'), patch({ muted: true }))).body).toMatchObject({
      code: 'missing_permission',
    });
    await w.makeModerator('ben');
    expect((await w.as('ben')(path('owner'), patch({ muted: true }))).body).toMatchObject({
      code: 'role_hierarchy',
    });

    const canSpeak = () => media.open.get(w.lounge)?.get(w.ids.ann)?.canSpeak;
    expect((await w.as('ben')(path('ann'), patch({ muted: true }))).status).toBe(204);
    expect(canSpeak()).toBe(false);
    expect((await w.members(w.lounge)).find((m) => m.userId === w.ids.ann)).toMatchObject({
      canSpeak: false,
      mutedByModerator: true,
    });
    // Leaving and coming back does not lift it.
    await w.as('ann')('/api/voice/me?session=session-ann', { method: 'DELETE' });
    expect((await w.join('ann', w.lounge)).canSpeak).toBe(false);
    await w.as('ben')(path('ann'), patch({ muted: false }));
    expect(canSpeak()).toBe(true);

    const device = await w.socket('ann');
    expect((await w.as('ben')(path('ann'), patch({ channelId: w.games }))).status).toBe(204);
    const [move] = await device.waitFor('voice.move');
    expect(move).toMatchObject({ session: 'session-ann', channelId: w.games });
    // An app that ignores the request loses its place after a few seconds.
    await until(() => !media.has(w.lounge, w.ids.ann), 'the move to be enforced', 8000);

    expect((await w.as('ben')(path('ann'), { method: 'DELETE' })).body).toMatchObject({
      code: 'not_in_voice',
    });
  });

  it('refuses to move someone to another server or into a channel closed to them', async () => {
    const w = await world();
    const other = await world();
    await w.join('ann', w.lounge);
    const move = (channelId: string) =>
      w.as('owner')(`/api/voice/channels/${w.lounge}/members/${w.ids.ann}`, {
        method: 'PATCH',
        body: { channelId },
      });
    expect((await move(other.lounge)).status).toBe(400);
    await w.as('owner')(`/api/channels/${w.games}/overwrites/member/${w.ids.ann}`, {
      method: 'PUT',
      body: { allow: [], deny: ['connect_voice'] },
    });
    expect((await move(w.games)).body).toMatchObject({ code: 'missing_permission' });
  });

  it('only shows calls in channels the person can see', async () => {
    const w = await world();
    const secret = await createChannel(infra.db, [w.logins.owner], {
      guildId: w.guildId,
      kind: 'voice',
      private: true,
      name: 'secret',
    });
    await w.join('owner', secret);
    expect((await w.info('owner')).rooms).toHaveLength(1);
    expect((await w.info('ann')).rooms).toEqual([]);
  });

  it('rebuilds who is where after Redis loses everything', async () => {
    const w = await world();
    await w.join('ann', w.lounge);
    await infra.redis.del('harmony:voice:seats', 'harmony:voice:rev');
    expect(await w.members(w.lounge)).toEqual([]);
    await webhook();
    await until(async () => (await w.members(w.lounge)).length === 1, 'ann to be found again');
  });

  it('sweeps: finds lost people without a webhook, and clears up after a dead media server', async () => {
    const w = await world();
    await w.join('ann', w.lounge);
    await w.join('ben', w.lounge);
    const third = await infra.startApp(
      { ...env, VOICE_SWEEP_MS: '100' },
      undefined,
      undefined,
      media,
    );
    media.open.get(w.lounge)?.delete(w.ids.ann);
    await until(async () => (await w.members(w.lounge)).length === 1, 'ann to be swept');
    media.down = true;
    await until(async () => (await w.members(w.lounge)).length === 0, 'the list to be cleared');
    expect((await w.ask('ann', w.lounge)).body).toMatchObject({ code: 'voice_unreachable' });
    await third.app.close();
  });

  it('rejects webhooks that are not signed', async () => {
    const res = await fetch(`${one.url}/api/voice/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/webhook+json', authorization: 'signed other' },
      body: '{}',
    });
    expect(res.status).toBe(401);
  });

  it('is closed to bots, and takes no messages in voice channels', async () => {
    const w = await world();
    const bot = await createBot(one, w.logins.owner, { scopes: ['messages.write'] });
    await addBotToGuild(one, w.logins.owner, w.guildId, bot.bot.id);
    expect((await botApi(one, bot.token)('/api/voice')).body).toMatchObject({ code: 'human_only' });
    const sent = await w.as('ann')(`/api/channels/${w.lounge}/messages`, {
      method: 'POST',
      body: { content: 'hi' },
    });
    expect(sent.body).toMatchObject({ code: 'voice_channel' });
  });

  it('ends every call at once when an admin switches voice off, until it is back on', async () => {
    const w = await world();
    const admin = `admin-${uid()}@example.com`;
    await ensureUser(infra.db, admin, { admin: true });
    const asAdmin = api(two, admin);
    await w.join('ann', w.lounge);
    await w.join('ben', w.games);
    const device = await w.socket('ann');

    expect((await w.as('owner')('/api/admin/voice')).status).toBe(403);
    const off = await asAdmin('/api/admin/voice', { method: 'PATCH', body: { enabled: false } });
    expect(off.body as VoiceAdminInfo).toMatchObject({
      installed: true,
      reachable: true,
      connected: 0,
      settings: { enabled: false },
    });
    expect(media.open.size).toBe(0);
    expect(await device.waitFor('voice.status')).toMatchObject([{ enabled: false }]);
    expect((await device.waitFor('voice.ended'))[0]).toMatchObject({ reason: 'voice_off' });
    expect(await w.info()).toEqual({ enabled: false, maxPerChannel: 0, rooms: [], rev: 0 });
    expect((await w.ask('ann', w.lounge)).body).toMatchObject({ code: 'voice_off' });

    await asAdmin('/api/admin/voice', { method: 'PATCH', body: { enabled: true } });
    await w.join('ann', w.lounge);
  });

  describe('not installed', () => {
    let off: TestApp;
    beforeAll(async () => {
      off = await infra.startApp();
    });

    it('answers that there is no voice, and refuses everything else', async () => {
      const w = await world();
      const admin = `admin-${uid()}@example.com`;
      await ensureUser(infra.db, admin, { admin: true });
      expect(await w.info('ann', off)).toEqual({
        enabled: false,
        maxPerChannel: 0,
        rooms: [],
        rev: 0,
      });
      const session = 'session-ann';
      const member = `/api/voice/channels/${w.lounge}/members/${w.ids.ben}`;
      const calls: [string, string, unknown?][] = [
        ['POST', `/api/voice/channels/${w.lounge}/join`, { session }],
        ['PATCH', '/api/voice/me', { session, muted: true, deafened: false }],
        ['DELETE', `/api/voice/me?session=${session}`],
        ['PATCH', member, { muted: true }],
        ['DELETE', member],
      ];
      for (const [method, path, body] of calls) {
        const res = await w.as('owner', off)(path, { method, body });
        expect(res.status, `${method} ${path}`).toBe(404);
        expect(res.body).toMatchObject({ code: 'voice_off' });
      }
      expect((await webhook(off)).status).toBe(404);
      const asAdmin = api(off, admin);
      expect((await asAdmin('/api/admin/voice')).body).toMatchObject({ installed: false });
      expect(
        (await asAdmin('/api/admin/voice', { method: 'PATCH', body: { enabled: true } })).status,
      ).toBe(404);
    });

    it('does not let anyone make a voice channel', async () => {
      const w = await world();
      const make = (on: TestApp) =>
        w.as('owner', on)(`/api/guilds/${w.guildId}/channels`, {
          method: 'POST',
          body: { name: `v-${uid()}`, kind: 'voice' },
        });
      expect((await make(off)).body).toMatchObject({ code: 'voice_off' });
      expect((await make(one)).body).toMatchObject({ kind: 'voice' });
    });
  });
});

describe('voice with a real LiveKit', () => {
  let infra: Infra;
  let livekit: StartedTestContainer;
  let target: TestApp;
  let url: string;
  let channelId: string;
  const login = `real-${uid()}@example.com`;

  beforeAll(async () => {
    livekit = await new GenericContainer('livekit/livekit-server:v1.14.0')
      .withEnvironment({
        LIVEKIT_CONFIG: [
          'port: 7880',
          'rtc: {udp_port: 7882, tcp_port: 0, use_external_ip: false, node_ip: 127.0.0.1}',
          'room: {auto_create: false}',
          `keys: {harmony: ${SECRET}}`,
        ].join('\n'),
      })
      .withExposedPorts(7880)
      .withWaitStrategy(Wait.forHttp('/', 7880))
      .start();
    url = `http://${livekit.getHost()}:${livekit.getMappedPort(7880)}`;
    infra = createInfra();
    await connected(infra);
    await infra.redis.del('harmony:voice:seats');
    await infra.db.deleteFrom('instance_settings').execute();
    target = await infra.startApp({ VOICE: 'voice', LIVEKIT_API_SECRET: SECRET, LIVEKIT_URL: url });
    channelId = await createChannel(infra.db, [login], { kind: 'voice', name: 'real' });
  });
  afterAll(async () => {
    await infra.stop();
    await livekit.stop();
  });

  const validate = async (token: string) =>
    (await fetch(`${url}/rtc/validate?access_token=${token}`)).status;

  it('issues short passes for one room and the microphone only, which LiveKit accepts', async () => {
    const res = await api(target, login)(`/api/voice/channels/${channelId}/join`, {
      method: 'POST',
      body: { session: 'session-real' },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const { token } = res.body as VoicePass;
    const claims = await new TokenVerifier('harmony', SECRET).verify(token);
    expect(claims.video).toMatchObject({
      roomJoin: true,
      room: `voice-${channelId}`,
      canPublishSources: ['microphone'],
      canPublishData: false,
    });
    expect(claims.video?.roomAdmin).toBeUndefined();
    const { exp } = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as {
      exp: number;
    };
    expect(exp - Date.now() / 1000).toBeLessThanOrEqual(61);
    expect(await validate(token)).toBe(200);

    const forged = new AccessToken('harmony', 'x'.repeat(40), { identity: '1' });
    forged.addGrant({ roomJoin: true, room: `voice-${channelId}` });
    expect(await validate(await forged.toJwt())).toBe(401);
  });

  it('opens and closes rooms, and treats a missing one as already done', async () => {
    const media = new LiveKitMedia(url, 'harmony', SECRET);
    await media.openRoom(channelId);
    await media.openRoom(channelId);
    expect(await media.rooms()).toContain(channelId);
    expect(await media.participants(channelId)).toEqual([]);
    await media.remove(channelId, '1');
    await media.setCanSpeak(channelId, '1', false);
    await media.closeRoom(channelId);
    await media.closeRoom(channelId);
    await media.remove(channelId, '1');
    expect(await media.participants(channelId)).toEqual([]);
  });

  it('checks the signature of webhooks: the key, and the body', async () => {
    const body = JSON.stringify({ event: 'room_started', id: 'EV_1', createdAt: '1' });
    const post = async (secret: string, signed: string) => {
      const token = new AccessToken('harmony', secret);
      token.sha256 = createHash('sha256').update(signed).digest('base64');
      const res = await fetch(`${target.url}/api/voice/webhook`, {
        method: 'POST',
        headers: {
          'content-type': 'application/webhook+json',
          authorization: await token.toJwt(),
        },
        body,
      });
      return res.status;
    };
    expect(await post(SECRET, body)).toBe(204);
    expect(await post('y'.repeat(40), body)).toBe(401);
    expect(await post(SECRET, `${body} `)).toBe(401);
  });
});
