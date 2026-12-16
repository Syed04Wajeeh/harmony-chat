import { GIF_MAX_TITLE_LENGTH, Gif, isGifMediaUrl, type GifAccess } from '@harmony/shared';

const API = 'https://api.klipy.com/api/v1';
/** The most KLIPY gives at once: a test key is limited by requests, not by GIFs. */
const PER_PAGE = 50;
const CACHE_MS = 15 * 60_000;
const CACHE_MAX = 60;

export type GifProblem = 'bad_key' | 'limit' | 'offline' | 'trouble';

export class KlipyError extends Error {
  constructor(readonly problem: GifProblem) {
    super(`KLIPY: ${problem}`);
    this.name = 'KlipyError';
  }
}

export interface GifPage {
  gifs: Gif[];
  hasNext: boolean;
}

export interface GifCategory {
  label: string;
  query: string;
  preview: string | null;
}

/** What a request to KLIPY needs: only there once an admin has added a key. */
export type ReadyAccess = GifAccess & { appKey: string };

type Json = Record<string, unknown>;
const object = (value: unknown): Json =>
  typeof value === 'object' && value !== null ? (value as Json) : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

interface Media {
  url: string;
  width: number;
  height: number;
}

/** The first usable file among `sizes` (best first) and, within a size, `formats`. */
function pick(file: Json, sizes: readonly string[], formats: readonly string[]): Media | null {
  for (const size of sizes) {
    for (const format of formats) {
      const entry = object(object(file[size])[format]);
      const url = text(entry['url']);
      const { width, height } = entry;
      const extensions = format === 'jpg' ? ['jpg', 'jpeg'] : [format];
      if (
        typeof width === 'number' &&
        typeof height === 'number' &&
        isGifMediaUrl(url, extensions)
      ) {
        return { url, width, height };
      }
    }
  }
  return null;
}

const SHOWN = ['md', 'hd', 'sm', 'xs'];
const SMALL = ['sm', 'xs', 'md', 'hd'];

/** KLIPY's item as Harmony keeps it, or null when it has nothing that can be shown. */
export function toGif(raw: unknown): Gif | null {
  const item = object(raw);
  const file = object(item['file']);
  const mp4 = pick(file, SHOWN, ['mp4']);
  const webm = pick(file, SHOWN, ['webm']);
  const image = pick(file, SHOWN, ['webp', 'gif']);
  const shape = mp4 ?? webm ?? image;
  if (!shape) return null;
  const parsed = Gif.safeParse({
    slug: text(item['slug']),
    title: text(item['title']).slice(0, GIF_MAX_TITLE_LENGTH),
    width: Math.round(shape.width),
    height: Math.round(shape.height),
    mp4: mp4?.url ?? null,
    webm: webm?.url ?? null,
    image: image?.url ?? null,
    still: pick(file, SHOWN, ['jpg'])?.url ?? null,
    thumb: pick(file, SMALL, ['webp', 'gif'])?.url ?? null,
    thumbStill: pick(file, SMALL, ['jpg'])?.url ?? null,
  });
  return parsed.success ? parsed.data : null;
}

const cache = new Map<string, { at: number; data: unknown }>();
/** A request already counts against the hour, so whoever asks the same thing meanwhile shares it. */
const running = new Map<string, Promise<unknown>>();

export function clearKlipyCache(): void {
  cache.clear();
  running.clear();
}

async function problemOf(res: Response): Promise<GifProblem> {
  const body = JSON.stringify(await res.json().catch(() => null));
  if (res.status === 429 || /rate.?limit|too many|limit (?:exceeded|reached)/i.test(body)) {
    return 'limit';
  }
  // An unknown key is a 404 with "The provided API key is invalid."
  if (res.status === 401 || res.status === 403 || /api key/i.test(body)) return 'bad_key';
  return 'trouble';
}

function get(
  appKey: string,
  path: string,
  params: Record<string, string>,
  fresh = false,
): Promise<unknown> {
  const query = new URLSearchParams(params).toString();
  const url = `${API}/${encodeURIComponent(appKey)}/gifs/${path}${query && `?${query}`}`;
  const hit = cache.get(url);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return Promise.resolve(hit.data);

  const request =
    running.get(url) ??
    load(url).finally(() => {
      running.delete(url);
    });
  running.set(url, request);
  return request;
}

async function load(url: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch {
    throw new KlipyError('offline');
  }
  if (!res.ok) throw new KlipyError(await problemOf(res));
  const body = object(await res.json().catch(() => null));
  if (body['result'] !== true) throw new KlipyError('trouble');
  cache.delete(url);
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(url, { at: Date.now(), data: body['data'] });
  return body['data'];
}

function country(): string | undefined {
  try {
    return new Intl.Locale(navigator.language).region?.toLowerCase();
  } catch {
    return undefined;
  }
}

/** Search results, or what is popular right now when `query` is empty. KLIPY's order is kept. */
export async function findGifs(access: ReadyAccess, query: string, page: number): Promise<GifPage> {
  const locale = country();
  const data = object(
    await get(access.appKey, query ? 'search' : 'trending', {
      ...(query && { q: query }),
      page: String(page),
      per_page: String(PER_PAGE),
      content_filter: 'medium',
      ...(access.customerId && { customer_id: access.customerId }),
      ...(locale && { locale }),
    }),
  );
  return {
    gifs: list(data['data']).flatMap((item) => toGif(item) ?? []),
    hasNext: data['has_next'] === true,
  };
}

export async function gifCategories(access: ReadyAccess): Promise<GifCategory[]> {
  const locale = navigator.language.replace('-', '_');
  const params: Record<string, string> = /^[a-z]{2}_[A-Z]{2}$/.test(locale) ? { locale } : {};
  const data = object(await get(access.appKey, 'categories', params));
  return list(data['categories']).flatMap((raw) => {
    const item = object(raw);
    const query = text(item['query']) || text(item['category']);
    const preview = text(item['preview_url']);
    if (!query) return [];
    return {
      label: text(item['category']) || query,
      query,
      preview: isGifMediaUrl(preview, ['gif', 'webp', 'jpg', 'jpeg']) ? preview : null,
    };
  });
}

/** Asks KLIPY for one GIF. Resolves to what is wrong with the key or the connection, or null. */
export async function checkKey(appKey: string): Promise<GifProblem | null> {
  try {
    await get(appKey, 'trending', { page: '1', per_page: '1' }, true);
    return null;
  } catch (error) {
    return error instanceof KlipyError ? error.problem : 'trouble';
  }
}
