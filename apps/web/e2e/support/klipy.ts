import type { BrowserContext, Page } from '@playwright/test';

export const GOOD_KEY = 'e2e-test-key-0000';

const GIFS = [
  { slug: 'happy-dance', title: 'Happy Dance', width: 498, height: 280, hue: 150 },
  { slug: 'cat-typing', title: 'Cat Typing', width: 400, height: 400, hue: 30 },
  { slug: 'slow-clap', title: 'Slow Clap', width: 498, height: 373, hue: 265 },
  { slug: 'mind-blown', title: 'Mind Blown', width: 360, height: 480, hue: 200 },
  { slug: 'good-night', title: 'Good Night', width: 498, height: 210, hue: 330 },
  { slug: 'thumbs-up', title: 'Thumbs Up', width: 320, height: 320, hue: 95 },
  { slug: 'popcorn', title: 'Popcorn', width: 498, height: 332, hue: 45 },
  { slug: 'facepalm', title: 'Facepalm', width: 440, height: 360, hue: 5 },
];
const CATEGORIES = ['smile', 'happy', 'love', 'thank you', 'good morning', 'wow'];

type GifData = (typeof GIFS)[number];

const picture = ({ title, width, height, hue }: GifData, moving: boolean) => `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(width)} ${String(height)}" width="${String(width)}" height="${String(height)}">
    <rect width="100%" height="100%" fill="hsl(${String(hue)} 55% 42%)"/>
    <circle cx="50%" cy="45%" r="${String(height / 4)}" fill="hsl(${String(hue)} 70% 65%)">
      ${moving ? `<animate attributeName="cx" values="30%;70%;30%" dur="1.2s" repeatCount="indefinite"/>` : ''}
    </circle>
    <text x="50%" y="90%" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="34" fill="white">${title}</text>
  </svg>`;

const item = ({ slug, title, width, height }: GifData) => {
  const size = (name: string, scale: number) =>
    Object.fromEntries(
      ['gif', 'webp', 'jpg', 'webm'].map((format) => [
        format,
        {
          url: `https://static.klipy.com/ii/e2e/${name}/${slug}.${format}`,
          width: Math.round(width * scale),
          height: Math.round(height * scale),
          size: 1000,
        },
      ]),
    );
  return {
    id: 1,
    slug,
    title,
    file: { hd: size('hd', 1), md: size('md', 1), sm: size('sm', 0.45), xs: size('xs', 0.2) },
    tags: '',
    type: 'gif',
    blur_preview: '',
  };
};

/** A second of moving shapes: Playwright's Chromium plays VP8 but no H.264, and records it too. */
async function recordClip(context: BrowserContext): Promise<Buffer> {
  const page = await context.newPage();
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 160;
    const draw = canvas.getContext('2d');
    if (!draw) throw new Error('no canvas');
    const recorder = new MediaRecorder(canvas.captureStream(25), { mimeType: 'video/webm' });
    const parts: Blob[] = [];
    recorder.ondataavailable = (event) => parts.push(event.data);
    const stopped = new Promise((resolve) => (recorder.onstop = resolve));
    recorder.start();
    for (let frame = 0; frame < 30; frame++) {
      draw.fillStyle = 'seagreen';
      draw.fillRect(0, 0, 240, 160);
      draw.fillStyle = 'gold';
      draw.fillRect(20 + frame * 5, 50, 60, 60);
      await new Promise((resolve) => setTimeout(resolve, 33));
    }
    recorder.stop();
    await stopped;
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
  });
  await page.close();
  return Buffer.from(base64, 'base64');
}

let clip: Promise<Buffer> | undefined;

/**
 * Stands in for KLIPY in one browser: every request to its hosts is answered here, in the shape of
 * the samples on docs.klipy.com. Anything else on a klipy domain fails, so a test cannot reach it.
 */
export class FakeKlipy {
  /** Requests to the API, without the key: `trending`, `search cat`, `categories`. */
  readonly calls: string[] = [];
  readonly files: string[] = [];
  /** Addresses of pages that were given away; KLIPY should not learn where this server is. */
  readonly referrers: string[] = [];
  mode: 'ok' | 'limit' | 'offline' | 'down' = 'ok';

  private constructor() {}

  static async install(context: BrowserContext): Promise<FakeKlipy> {
    clip ??= recordClip(context);
    const recorded = await clip;
    const fake = new FakeKlipy();

    await context.route(/^https:\/\/([\w-]+\.)*klipy\.(com|co)\//, (route) => route.abort());
    context.on('request', (request) => {
      const referrer = request.headers()['referer'];
      if (referrer && new URL(request.url()).hostname.endsWith('klipy.com')) {
        fake.referrers.push(referrer);
      }
    });
    await context.route('https://api.klipy.com/**', async (route) => {
      const url = new URL(route.request().url());
      const [, , , key, kind, action = ''] = url.pathname.split('/');
      const q = url.searchParams.get('q');
      fake.calls.push(q ? `${action} ${q}` : action);
      const reply = (status: number, json: unknown) =>
        route.fulfill({ status, json, headers: { 'access-control-allow-origin': '*' } });

      if (fake.mode === 'offline') return route.abort('internetdisconnected');
      if (fake.mode === 'limit') return reply(429, { message: 'Too Many Attempts.' });
      if (fake.mode === 'down') return reply(503, { message: 'down' });
      if (key !== GOOD_KEY || kind !== 'gifs') {
        return reply(404, {
          result: false,
          errors: { message: ['The provided API key is invalid.'] },
        });
      }
      if (action === 'categories') {
        return reply(200, {
          result: true,
          data: {
            locale: 'en_US',
            categories: CATEGORIES.map((category, index) => ({
              category,
              query: category,
              preview_url: `https://static.klipy.com/ii/e2e/xs/${GIFS[index]?.slug ?? ''}.gif`,
            })),
          },
        });
      }
      const word = q?.toLowerCase() ?? '';
      const found = CATEGORIES.includes(word)
        ? GIFS.slice(2)
        : GIFS.filter((gif) => gif.title.toLowerCase().includes(word));
      return reply(200, {
        result: true,
        data: { data: found.map(item), current_page: 1, per_page: 50, has_next: false },
      });
    });
    await context.route('https://static.klipy.com/**', (route) => {
      const name = new URL(route.request().url()).pathname.split('/').at(-1) ?? '';
      fake.files.push(name);
      const [slug, format] = name.split('.');
      const gif = GIFS.find((candidate) => candidate.slug === slug);
      if (!gif) return route.fulfill({ status: 404 });
      if (format === 'webm') return route.fulfill({ contentType: 'video/webm', body: recorded });
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: picture(gif, format !== 'jpg'),
      });
    });
    return fake;
  }
}

/** Whether the first clip on the page advances. */
export async function isPlaying(page: Page, selector = '.gif video'): Promise<boolean> {
  return page
    .locator(selector)
    .first()
    .evaluate((video: HTMLVideoElement) => !video.paused);
}
