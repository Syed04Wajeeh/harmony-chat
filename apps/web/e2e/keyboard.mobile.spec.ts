import { expect, test, type Page } from '@playwright/test';
import { DevApi } from './support/dev-api.js';

const baseURL = process.env['E2E_BASE_URL'] ?? 'http://localhost:15173';
const FULL = { width: 390, height: 844 };
const WITH_KEYBOARD = 480;

async function openChannel(
  browser: import('@playwright/test').Browser,
  prefix: string,
  options: { userAgent?: string; setup?: (page: Page) => Promise<void> } = {},
) {
  const run = Date.now().toString(36);
  const login = `${prefix}-${run}@example.com`;
  const api = new DevApi(baseURL, login);
  const [guild] = await api.guilds();
  if (!guild) throw new Error('expected the default server');
  const channel = await api.createChannel(guild.id, `${prefix}-${run}`);
  for (let i = 1; i <= 30; i += 1) await api.send(channel.id, `row ${String(i)} of ${run}`);
  const context = await browser.newContext({
    viewport: FULL,
    isMobile: true,
    hasTouch: true,
    ...(options.userAgent && { userAgent: options.userAgent }),
  });
  await context.addCookies([{ name: 'dev_login', value: login, url: baseURL }]);
  const page = await context.newPage();
  await options.setup?.(page);
  await page.goto(`/channels/${guild.id}/${channel.id}`);
  const newest = page.getByText(`row 30 of ${run}`);
  await expect(newest).toBeVisible();
  const heading = page.getByRole('heading', { level: 1, name: `${prefix}-${run}` });
  return { context, page, newest, heading };
}

/** The header has not moved, and the newest message and the composer are above the keyboard. */
async function expectAboveKeyboard(
  { page, newest, heading }: Awaited<ReturnType<typeof openChannel>>,
  headingTop: number,
) {
  await expect(page.locator('html')).toHaveAttribute('data-keyboard', 'open');
  const bottomOf = async (locator: ReturnType<Page['locator']>) => {
    const box = await locator.boundingBox();
    return box ? box.y + box.height : Infinity;
  };
  await expect.poll(() => bottomOf(page.locator('.composer'))).toBeLessThanOrEqual(WITH_KEYBOARD);
  await expect.poll(() => bottomOf(newest)).toBeLessThanOrEqual(WITH_KEYBOARD);
  expect((await heading.boundingBox())?.y).toBeCloseTo(headingTop, 0);
}

// No browser here has a real on-screen keyboard. These reproduce what each system does to the page.

test('Android: the page shrinks and only the composer moves', async ({ browser }) => {
  const view = await openChannel(browser, 'kbd-android', {
    userAgent:
      'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
  });
  await expect(view.page.locator('meta[name="viewport"]')).toHaveAttribute(
    'content',
    /interactive-widget=resizes-content/,
  );
  const top = (await view.heading.boundingBox())?.y ?? -1;
  await view.page.getByRole('textbox', { name: /^Message #/ }).tap();
  await view.page.setViewportSize({ width: FULL.width, height: WITH_KEYBOARD });
  await expectAboveKeyboard(view, top);

  await view.page.setViewportSize(FULL);
  await expect(view.page.locator('html')).toHaveAttribute('data-keyboard', 'closed');
  expect((await view.page.locator('.app').boundingBox())?.height).toBe(FULL.height);
  await view.context.close();
});

test('iPhone: the app fits the part above the keyboard', async ({ browser }) => {
  const view = await openChannel(browser, 'kbd-ios', {
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
    setup: (page) =>
      page.addInitScript(() => {
        const fake = Object.assign(new EventTarget(), {
          height: window.innerHeight,
          width: window.innerWidth,
          offsetTop: 0,
          offsetLeft: 0,
          pageTop: 0,
          pageLeft: 0,
          scale: 1,
        });
        Object.defineProperty(window, 'visualViewport', { value: fake });
      }),
  });
  const keyboard = (height: number) =>
    view.page.evaluate((visible) => {
      Object.assign(window.visualViewport ?? {}, { height: visible });
      window.visualViewport?.dispatchEvent(new Event('resize'));
    }, height);

  const input = view.page.getByRole('textbox', { name: /^Message #/ });
  const top = (await view.heading.boundingBox())?.y ?? -1;
  // Out of Safari's way at the moment of focus, so it does not slide the page, then back at once.
  const atFocus = await input.evaluate((field) => {
    field.focus();
    return field.style.transform;
  });
  expect(atFocus).toBe('translateY(-2000px)');
  await expect.poll(() => input.evaluate((field) => field.style.transform)).toBe('');
  await keyboard(WITH_KEYBOARD);
  await expectAboveKeyboard(view, top);

  await keyboard(FULL.height);
  await expect(view.page.locator('html')).toHaveAttribute('data-keyboard', 'closed');
  expect((await view.page.locator('.app').boundingBox())?.height).toBe(FULL.height);
  await view.context.close();
});
