import { randomUUID } from 'node:crypto';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import {
  GIF_FAVORITES_MAX,
  type Gif,
  type GifAccess,
  type GifFavoritesResponse,
  type ListMessagesResponse,
  type Message,
} from '@harmony/shared';
import type { Database } from '../../src/db/schema.js';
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

const uid = () => randomUUID().slice(0, 8);
const KEY = 'test-key-not-a-real-one';

const gif = (overrides: Partial<Gif> = {}): Gif => ({
  slug: `hello-${uid()}`,
  title: 'Hello',
  width: 498,
  height: 280,
  mp4: 'https://static.klipy.com/ii/a/b/one.mp4',
  webm: 'https://static1.klipy.com/ii/a/b/one.webm',
  image: 'https://static2.klipy.com/ii/a/b/one.webp',
  still: 'https://static.klipy.com/ii/a/b/one.jpg',
  thumb: 'https://static.klipy.com/ii/a/b/small.webp',
  thumbStill: 'https://static.klipy.com/ii/a/b/small.jpg',
  ...overrides,
});

describe('gifs', () => {
  let infra: Infra;
  let target: TestApp;
  const statements: string[] = [];
  let counting: Kysely<Database>;
  const admin = `gif-admin-${uid()}@example.com`;
  const sockets: TestSocket[] = [];

  beforeAll(async () => {
    infra = createInfra();
    counting = new Kysely<Database>({
      dialect: new PostgresDialect({
        pool: new pg.Pool({ connectionString: inject('databaseUrl'), max: 5 }),
      }),
      log: (event) => {
        if (event.level === 'query') statements.push(event.query.sql);
      },
    });
    target = await infra.startApp({ MESSAGE_RATE_MAX: '1000', RATE_LIMIT_MAX: '5000' }, counting);
    await ensureUser(infra.db, admin, { admin: true });
  });
  afterAll(async () => {
    await setKey(null);
    await Promise.all(sockets.map((s) => s.close()));
    await infra.stop();
    await counting.destroy();
  });
  beforeEach(() => setKey(KEY));

  const as = (login: string, at = target) => api(at, login);
  const setKey = (appKey: string | null, login = admin) =>
    as(login)('/api/admin/gifs', { method: 'PUT', body: { appKey } });

  async function world() {
    const owner = `gif-owner-${uid()}@example.com`;
    const alice = `gif-alice-${uid()}@example.com`;
    await ensureUser(infra.db, owner);
    const guildId = await createGuild(infra.db, owner, [alice]);
    const channelId = await createChannel(infra.db, [owner, alice], { guildId, createdBy: owner });
    const send = (login: string, body: object) =>
      as(login)(`/api/channels/${channelId}/gifs`, { method: 'POST', body });
    const history = async (login: string) =>
      ((await as(login)(`/api/channels/${channelId}/messages`)).body as ListMessagesResponse)
        .messages;
    return { owner, alice, guildId, channelId, send, history };
  }

  describe('the key', () => {
    it('is absent until an admin adds one, and then reaches people but not bots', async () => {
      const w = await world();
      await setKey(null);
      const off = await as(w.alice)('/api/gifs');
      expect(off.body).toEqual({ appKey: null, customerId: null });

      expect((await setKey(`  ${KEY}  `)).body).toMatchObject({ appKey: KEY });
      const mine = (await as(w.alice)('/api/gifs')).body as GifAccess;
      expect(mine.appKey).toBe(KEY);

      const { bot, token } = await createBot(target, w.owner);
      await addBotToGuild(target, w.owner, w.guildId, bot.id);
      expect((await botApi(target, token)('/api/gifs')).status).toBe(403);
    });

    it('gives each person a lasting id for KLIPY that says nothing about them', async () => {
      const w = await world();
      const id = async (login: string) =>
        ((await as(login)('/api/gifs')).body as GifAccess).customerId;
      const alice = await id(w.alice);
      expect(alice).toMatch(/^[0-9a-f]{32}$/);
      expect(await id(w.alice)).toBe(alice);
      expect(await id(w.owner)).not.toBe(alice);
      await setKey(null);
      await setKey('another-test-key');
      expect(await id(w.alice)).toBe(alice);
    });

    it('can only be changed by an instance admin, and must look like a key', async () => {
      const w = await world();
      expect((await setKey('someone-elses-key', w.owner)).status).toBe(403);
      for (const bad of ['', 'short', 'has space in it', '../../other/path', 'key?x=1&y=2']) {
        expect((await setKey(bad)).status, bad).toBe(400);
      }
      expect((await as(w.alice)('/api/gifs')).body).toMatchObject({ appKey: KEY });
    });

    it('is announced to connected people without the key itself', async () => {
      const w = await world();
      const socket = await TestSocket.connect(target, w.alice);
      await socket.waitFor('hello');
      sockets.push(socket);
      await setKey(null);
      const [frame] = await socket.waitForModule('gifs.access_changed');
      expect(frame).toEqual({ type: 'gifs.access_changed' });
    });
  });

  describe('sending', () => {
    it('posts a message that carries the GIF, live and in the history', async () => {
      const w = await world();
      const socket = await TestSocket.connect(target, w.owner);
      sockets.push(socket);
      await socket.subscribe(w.channelId);
      const item = gif();
      const res = await w.send(w.alice, { gif: item });
      expect(res.status).toBe(201);
      const message = res.body as Message;
      expect(message.content).toBe('GIF: Hello');
      expect(message.modules).toEqual({ gifs: item });
      const [seen] = await socket.waitFor('message.created');
      expect(seen?.message).toEqual(message);
      expect((await w.history(w.owner)).at(-1)).toEqual(message);
    });

    it('can answer a message', async () => {
      const w = await world();
      const first = (await w.send(w.owner, { gif: gif() })).body as Message;
      const reply = await w.send(w.alice, { gif: gif(), replyToId: first.id });
      expect((reply.body as Message).replyTo).toMatchObject({
        id: first.id,
        contentPreview: 'GIF: Hello',
      });
    });

    it('works in a direct message', async () => {
      const w = await world();
      const ownerId = await ensureUser(infra.db, w.owner);
      const dm = await as(w.alice)('/api/dms', { method: 'POST', body: { userId: ownerId } });
      const res = await as(w.alice)(`/api/channels/${(dm.body as { id: string }).id}/gifs`, {
        method: 'POST',
        body: { gif: gif() },
      });
      expect(res.status).toBe(201);
    });

    it('never lets a title mention someone', async () => {
      const w = await world();
      const ownerId = await ensureUser(infra.db, w.owner);
      const message = (await w.send(w.alice, { gif: gif({ title: `<@${ownerId}> hi` }) }))
        .body as Message;
      expect(message.mentions).toEqual([]);
      expect(message.content).toBe(`GIF: ${ownerId} hi`);
    });

    it('takes files from KLIPY only', async () => {
      const w = await world();
      const refused: Partial<Gif>[] = [
        { mp4: 'https://evil.example/one.mp4' },
        { mp4: 'https://static.klipy.com.evil.example/one.mp4' },
        { mp4: 'https://static.klipy.com@evil.example/one.mp4' },
        { mp4: 'http://static.klipy.com/one.mp4' },
        { mp4: 'https://static.klipy.com:8443/one.mp4' },
        { mp4: 'https://static.klipy.com/one.html' },
        { image: 'https://evil.example/pixel.webp' },
        { image: 'javascript:alert(1)//.webp' },
        { image: 'https://static.klipy.com/one.svg' },
        { still: 'data:image/jpeg;base64,AAAA' },
        { thumb: 'https://10.0.0.1/one.webp' },
        { mp4: null, webm: null, image: null },
        { width: 0 },
        { height: 1_000_000 },
        { slug: '../../admin' },
      ];
      for (const bad of refused) {
        const res = await w.send(w.alice, { gif: gif(bad) });
        expect(res.status, JSON.stringify(bad)).toBe(400);
        const star = await as(w.alice)('/api/gifs/favorites', {
          method: 'PUT',
          body: { gif: gif(bad) },
        });
        expect(star.status, JSON.stringify(bad)).toBe(400);
      }
      expect(await w.history(w.alice)).toEqual([]);
    });

    it('is refused without a key, and leaves nothing behind', async () => {
      const w = await world();
      const before = (await w.send(w.alice, { gif: gif() })).body as Message;
      await setKey(null);
      const res = await w.send(w.alice, { gif: gif() });
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ code: 'gifs_off' });
      // What was sent while GIFs were on stays.
      expect(await w.history(w.alice)).toEqual([before]);
    });

    it('follows the server switch, the attach files permission and membership', async () => {
      const w = await world();
      const stranger = `gif-stranger-${uid()}@example.com`;
      await ensureUser(infra.db, stranger);
      expect((await w.send(stranger, { gif: gif() })).status).toBe(403);

      const aliceId = await ensureUser(infra.db, w.alice);
      await as(w.owner)(`/api/channels/${w.channelId}/overwrites/member/${aliceId}`, {
        method: 'PUT',
        body: { deny: ['attach_files'] },
      });
      expect((await w.send(w.alice, { gif: gif() })).body).toMatchObject({
        code: 'missing_permission',
      });

      await as(w.owner)(`/api/guilds/${w.guildId}/modules/gifs`, {
        method: 'PUT',
        body: { enabled: false },
      });
      expect((await w.send(w.owner, { gif: gif() })).body).toMatchObject({
        code: 'module_disabled',
      });
    });

    it('costs one statement more than text', async () => {
      const w = await world();
      const count = async (send: () => Promise<{ status: number }>) => {
        await send(); // warm the caches
        statements.length = 0;
        expect((await send()).status).toBe(201);
        await settle();
        return [...statements];
      };
      const text = await count(() =>
        as(w.alice)(`/api/channels/${w.channelId}/messages`, {
          method: 'POST',
          body: { content: 'x' },
        }),
      );
      const withGif = await count(() => w.send(w.alice, { gif: gif() }));
      expect(text.length).toBeLessThanOrEqual(6);
      expect(withGif.length).toBe(text.length + 1);
    });
  });

  describe('favorites', () => {
    const list = async (login: string) =>
      ((await as(login)('/api/gifs/favorites')).body as GifFavoritesResponse).favorites;
    const add = (login: string, item: Gif) =>
      as(login)('/api/gifs/favorites', { method: 'PUT', body: { gif: item } });
    const remove = (login: string, slug: string) =>
      as(login)('/api/gifs/favorites/remove', { method: 'POST', body: { slug } });

    it('belong to one person, newest first, and can be taken out again', async () => {
      const w = await world();
      const [one, two] = [gif(), gif({ title: '' })];
      expect((await add(w.alice, one)).status).toBe(204);
      expect((await add(w.alice, two)).status).toBe(204);
      expect((await add(w.alice, one)).status).toBe(204);
      expect(await list(w.alice)).toEqual([two, one]);
      expect(await list(w.owner)).toEqual([]);

      expect((await remove(w.owner, one.slug)).status).toBe(204);
      expect(await list(w.alice)).toHaveLength(2);
      expect((await remove(w.alice, one.slug)).status).toBe(204);
      expect(await list(w.alice)).toEqual([two]);
    });

    it('tell the person’s other devices', async () => {
      const w = await world();
      const socket = await TestSocket.connect(target, w.alice);
      await socket.waitFor('hello');
      sockets.push(socket);
      await add(w.alice, gif());
      await socket.waitForModule('gifs.favorites_changed');
    });

    it('stop at the limit', async () => {
      const w = await world();
      const item = gif();
      await add(w.alice, item);
      const userId = await ensureUser(infra.db, w.alice);
      await infra.db
        .withTables<{ gif_favorites: { user_id: string; slug: string; gif: string } }>()
        .insertInto('gif_favorites')
        .values(
          Array.from({ length: GIF_FAVORITES_MAX - 1 }, (_, i) => ({
            user_id: userId,
            slug: `filler-${String(i)}`,
            gif: JSON.stringify(gif({ slug: `filler-${String(i)}` })),
          })),
        )
        .execute();
      const full = await add(w.alice, gif());
      expect(full.status).toBe(409);
      expect(full.body).toMatchObject({ code: 'favorites_full' });
      // One that is already there is not a new one.
      expect((await add(w.alice, item)).status).toBe(204);
    });
  });
});
