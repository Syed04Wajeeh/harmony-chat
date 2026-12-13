import {
  GifAccess,
  GifFavoritesResponse,
  Message,
  type Gif,
  type SendGifBody,
  type SetGifKeyBody,
} from '@harmony/shared';
import { useMemo } from 'react';
import { create } from 'zustand';
import { request } from '../../api/client.js';
import { attempt } from '../../store/actions.js';
import type { ReadyAccess } from './klipy.js';

export const gifsApi = {
  access: () => request('/api/gifs', { schema: GifAccess }),
  setKey: (body: SetGifKeyBody) =>
    request('/api/admin/gifs', { method: 'PUT', body, schema: GifAccess }),
  send: (channelId: string, body: SendGifBody) =>
    request(`/api/channels/${channelId}/gifs`, { method: 'POST', body, schema: Message }),
  favorites: async () =>
    (await request('/api/gifs/favorites', { schema: GifFavoritesResponse })).favorites,
  addFavorite: (gif: Gif) => request('/api/gifs/favorites', { method: 'PUT', body: { gif } }),
  removeFavorite: (slug: string) =>
    request('/api/gifs/favorites/remove', { method: 'POST', body: { slug } }),
};

interface GifsState {
  /** Null until the server answered; `appKey` is null while no admin has added a key. */
  access: GifAccess | null;
  /** The last `loadAccess` got no answer, for the page that has to say so. */
  unavailable: boolean;
  favorites: readonly Gif[] | null;
  loadAccess: () => Promise<void>;
  loadFavorites: () => Promise<void>;
  toggleFavorite: (gif: Gif) => Promise<void>;
}

/**
 * One request at a time, and one more afterwards if asked meanwhile: the answer under way may
 * predate the change that led to the second call.
 */
function latest(load: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null;
  let again = false;
  const run = async () => {
    do {
      again = false;
      await load();
    } while (again);
    running = null;
  };
  return () => {
    if (running) again = true;
    else running = run();
    return running ?? Promise.resolve();
  };
}

export const useGifs = create<GifsState>()((set, get) => ({
  access: null,
  unavailable: false,
  favorites: null,
  // Failures stay quiet: without an answer the feature is simply not there.
  loadAccess: latest(() =>
    gifsApi.access().then(
      (access) => set({ access, unavailable: false }),
      () => set({ unavailable: true }),
    ),
  ),
  loadFavorites: latest(() =>
    gifsApi.favorites().then(
      (favorites) => set({ favorites }),
      () => undefined,
    ),
  ),
  toggleFavorite: async (gif) => {
    const before = get().favorites ?? [];
    const starred = before.some((item) => item.slug === gif.slug);
    set({
      favorites: starred ? before.filter((item) => item.slug !== gif.slug) : [gif, ...before],
    });
    const work = starred ? gifsApi.removeFavorite(gif.slug) : gifsApi.addFavorite(gif);
    const done = await attempt(
      work.then(() => true),
      'Could not change your favorites',
    );
    if (!done) await get().loadFavorites();
  },
}));

/** The key and customer id, or null while GIFs are off. */
export function useReadyAccess(): ReadyAccess | null {
  const appKey = useGifs((state) => state.access?.appKey ?? null);
  const customerId = useGifs((state) => state.access?.customerId ?? null);
  return useMemo(() => (appKey ? { appKey, customerId } : null), [appKey, customerId]);
}
