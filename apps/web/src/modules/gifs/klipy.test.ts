import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { intoColumns } from './columns.js';
import { checkKey, clearKlipyCache, findGifs, gifCategories, toGif } from './klipy.js';

const HOST = 'https://static.klipy.com/ii/935d/14/af';
const file = (name: string, width: number) => ({
  gif: { url: `${HOST}/${name}.gif`, width, height: width, size: 4_000_000 },
  webp: { url: `${HOST}/${name}.webp`, width, height: width, size: 280_000 },
  jpg: { url: `${HOST}/${name}.jpg`, width, height: width, size: 19_000 },
  mp4: { url: `${HOST}/${name}.mp4`, width, height: width, size: 119_000 },
  webm: { url: `${HOST}/${name}.webm`, width, height: width, size: 80_000 },
});
/** The shape of the sample response on docs.klipy.com. */
const item = (slug = 'hello-hi-662', extra: object = {}) => ({
  id: 8041071659142944,
  slug,
  title: 'Hello',
  file: { hd: file('hd', 498), md: file('md', 498), sm: file('sm', 220), xs: file('xs', 90) },
  tags: '',
  type: 'gif',
  blur_preview: 'data:image/jpeg;base64,/9j/',
  ...extra,
});

const access = { appKey: 'test-key', customerId: 'c1' };
const fetchMock = vi.fn<typeof fetch>();
const answer = (body: unknown, status = 200) =>
  fetchMock.mockImplementationOnce(() => Promise.resolve(Response.json(body, { status })));
const calledUrl = (index = 0) => new URL(fetchMock.mock.calls[index]?.[0] as string);

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  fetchMock.mockReset();
  clearKlipyCache();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('toGif', () => {
  it('keeps the clips, a still and small versions, with the addresses unchanged', () => {
    expect(toGif(item())).toEqual({
      slug: 'hello-hi-662',
      title: 'Hello',
      width: 498,
      height: 498,
      mp4: `${HOST}/md.mp4`,
      webm: `${HOST}/md.webm`,
      image: `${HOST}/md.webp`,
      still: `${HOST}/md.jpg`,
      thumb: `${HOST}/sm.webp`,
      thumbStill: `${HOST}/sm.jpg`,
    });
  });

  it('makes do with what an item has', () => {
    const only = { md: { gif: { url: `${HOST}/a.gif`, width: 200, height: 100 } } };
    expect(toGif(item('a', { file: only }))).toMatchObject({
      width: 200,
      height: 100,
      mp4: null,
      webm: null,
      image: `${HOST}/a.gif`,
      thumb: `${HOST}/a.gif`,
      still: null,
    });
  });

  it('drops items it cannot show and files from elsewhere', () => {
    expect(toGif(null)).toBeNull();
    expect(toGif({ type: 'ad', content: '<b>ad</b>' })).toBeNull();
    const elsewhere = { md: { mp4: { url: 'https://evil.example/a.mp4', width: 1, height: 1 } } };
    expect(toGif(item('a', { file: elsewhere }))).toBeNull();
  });
});

describe('findGifs', () => {
  it('asks for trending, or searches, with the person’s id and no login', async () => {
    answer({ result: true, data: { data: [item()], current_page: 1, has_next: true } });
    const page = await findGifs(access, '', 1);
    expect(page).toMatchObject({ hasNext: true, gifs: [{ slug: 'hello-hi-662' }] });
    expect(calledUrl().pathname).toBe('/api/v1/test-key/gifs/trending');
    expect(calledUrl().searchParams.get('customer_id')).toBe('c1');

    answer({ result: true, data: { data: [], has_next: false } });
    await findGifs(access, 'cats & dogs', 2);
    expect(calledUrl(1).pathname).toBe('/api/v1/test-key/gifs/search');
    expect(calledUrl(1).searchParams.get('q')).toBe('cats & dogs');
    expect(calledUrl(1).searchParams.get('page')).toBe('2');
  });

  it('remembers answers for a while, but not failures', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    answer({ result: false }, 500);
    await expect(findGifs(access, 'cat', 1)).rejects.toMatchObject({ problem: 'trouble' });
    answer({ result: true, data: { data: [item()] } });
    await Promise.all([findGifs(access, 'cat', 1), findGifs(access, 'cat', 1)]);
    await findGifs(access, 'cat', 1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    vi.setSystemTime(Date.now() + 16 * 60_000);
    answer({ result: true, data: { data: [] } });
    await findGifs(access, 'cat', 1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('problems', () => {
  it('are told apart', async () => {
    // Word for word what KLIPY answers to an unknown key.
    answer({ result: false, errors: { message: ['The provided API key is invalid.'] } }, 404);
    expect(await checkKey('wrong-key')).toBe('bad_key');
    answer({ message: 'Too Many Attempts.' }, 429);
    expect(await checkKey('busy-key')).toBe('limit');
    answer('oops', 502);
    expect(await checkKey('some-key')).toBe('trouble');
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await checkKey('some-key')).toBe('offline');
    answer({ result: true, data: { data: [item()] } });
    expect(await checkKey('good-key')).toBeNull();
  });
});

describe('gifCategories', () => {
  it('reads labels, queries and previews', async () => {
    answer({
      result: true,
      data: {
        locale: 'en_US',
        categories: [
          { category: 'smile', query: 'smile', preview_url: `${HOST}/s.gif` },
          { category: 'aww', query: 'aww', preview_url: 'https://evil.example/s.gif' },
          {},
        ],
      },
    });
    expect(await gifCategories(access)).toEqual([
      { label: 'smile', query: 'smile', preview: `${HOST}/s.gif` },
      { label: 'aww', query: 'aww', preview: null },
    ]);
  });
});

describe('intoColumns', () => {
  it('puts the next GIF under the shorter column', () => {
    const gifs = [2, 1, 1, 1].flatMap((ratio, index) => {
      const gif = toGif(item(String(index)));
      return gif ? { ...gif, width: 100, height: 100 * ratio } : [];
    });
    expect(intoColumns(gifs).map((column) => column.map((gif) => gif.slug))).toEqual([
      ['0', '3'],
      ['1', '2'],
    ]);
  });
});
