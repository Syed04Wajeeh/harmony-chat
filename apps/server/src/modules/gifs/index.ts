import { fileURLToPath } from 'node:url';
import {
  AddGifFavoriteBody,
  ChannelParams,
  GifAccess,
  GifFavoritesResponse,
  Message,
  RemoveGifFavoriteBody,
  SendGifBody,
  SetGifKeyBody,
} from '@harmony/shared';
import { AppError } from '../../errors.js';
import { defineModule } from '../types.js';
import { GifService } from './service.js';

/**
 * GIFs from KLIPY, off until an instance admin adds a key. KLIPY's rules want searches and files
 * to go straight from each person's browser to KLIPY, so this server never calls it: it hands out
 * the key, stores which GIF a message carries, and keeps favorites.
 */
export const gifs = defineModule({
  id: 'gifs',
  name: 'GIFs',
  description: 'Find GIFs on KLIPY and send them from the message box.',
  optional: true,
  migrationsDir: fileURLToPath(new URL('./migrations', import.meta.url)),

  register(ctx) {
    const service = new GifService(ctx);
    ctx.messages.decorate((ids, db) => service.forMessages(ids, db));

    ctx.routes((app) => {
      const humanOnly = { humanOnly: true } as const;

      app.get('/gifs', { config: humanOnly, schema: { response: { 200: GifAccess } } }, (request) =>
        service.access(request.user.id),
      );

      app.put(
        '/admin/gifs',
        { config: humanOnly, schema: { body: SetGifKeyBody, response: { 200: GifAccess } } },
        async (request) => {
          if (!request.user.isAdmin) throw new AppError(403, 'forbidden', 'Instance admins only');
          await service.setKey(request.user, request.body.appKey);
          return service.access(request.user.id);
        },
      );

      app.post(
        '/channels/:id/gifs',
        {
          config: { ...humanOnly, module: 'gifs', moduleScope: 'channel' },
          schema: { params: ChannelParams, body: SendGifBody, response: { 201: Message } },
        },
        async (request, reply) => {
          const { gif, replyToId } = request.body;
          return reply
            .code(201)
            .send(await service.send(request.user, request.params.id, gif, replyToId));
        },
      );

      app.get(
        '/gifs/favorites',
        { config: humanOnly, schema: { response: { 200: GifFavoritesResponse } } },
        async (request) => ({ favorites: await service.favorites(request.user.id) }),
      );

      app.put(
        '/gifs/favorites',
        { config: humanOnly, schema: { body: AddGifFavoriteBody } },
        async (request, reply) => {
          await service.addFavorite(request.user.id, request.body.gif);
          return reply.code(204).send();
        },
      );

      // The slug is KLIPY's text, so it travels in a body instead of the path.
      app.post(
        '/gifs/favorites/remove',
        { config: humanOnly, schema: { body: RemoveGifFavoriteBody } },
        async (request, reply) => {
          await service.removeFavorite(request.user.id, request.body.slug);
          return reply.code(204).send();
        },
      );
    });
  },
});
