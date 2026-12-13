import { expect, test, type Page } from '@playwright/test';
import { DevApi } from './support/dev-api.js';

const baseURL = process.env['E2E_BASE_URL'] ?? 'http://localhost:15173';

async function open(page: Page, content: string) {
  const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const login = `swipes-${run}@example.com`;
  const api = new DevApi(baseURL, login);
  const [guild] = await api.guilds();
  if (!guild) throw new Error('expected the default server');
  const channel = await api.createChannel(guild.id, `swipes-${run}`);
  await api.send(channel.id, content);
  await page.context().addCookies([{ name: 'dev_login', value: login, url: baseURL }]);
  await page.goto(`/channels/${guild.id}/${channel.id}`);
  await expect(page.locator('.message').last()).toBeVisible();

  const cdp = await page.context().newCDPSession(page);
  return async (points: readonly (readonly [number, number])[]) => {
    for (const [index, [x, y]] of points.entries())
      await cdp.send('Input.dispatchTouchEvent', {
        type: index === 0 ? 'touchStart' : 'touchMove',
        touchPoints: [{ x, y }],
      });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
}

test('a swipe from the middle of the chat opens the drawers', async ({ page }) => {
  const swipe = await open(page, 'hello');
  await swipe([80, 120, 180, 240, 300].map((x) => [x, 300] as const));
  await expect(page.locator('.drawer-left')).toHaveJSProperty('inert', false);
  await page.keyboard.press('Escape');
  await expect(page.locator('.drawer-left')).toHaveJSProperty('inert', true);
  await swipe([300, 260, 200, 140, 80].map((x) => [x, 300] as const));
  await expect(page.locator('.drawer-right')).toHaveJSProperty('inert', false);
});

test('scrolling a wide code block sideways leaves the drawers alone', async ({ page }) => {
  const swipe = await open(page, `\`\`\`\n${'wide '.repeat(60)}\n\`\`\``);
  const box = await page.locator('.message pre').last().boundingBox();
  if (!box) throw new Error('expected the code block');
  const y = box.y + box.height / 2;
  await swipe([100, 140, 200, 260, 320].map((x) => [x, y] as const));
  await expect(page.locator('.drawer-left')).toHaveJSProperty('inert', true);
});

test('a sheet follows the finger and closes when pulled down', async ({ page }) => {
  const swipe = await open(page, 'hello');
  await page.getByRole('button', { name: "'s profile" }).last().tap();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await page.waitForTimeout(400);
  const box = await page.locator('.modal-grabber').boundingBox();
  if (!box) throw new Error('expected the grabber');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  // A nudge springs back.
  await swipe([0, 10, 20, 20, 20].map((dy) => [x, y + dy] as const));
  await expect(sheet).toBeVisible();
  await page.waitForTimeout(300);
  await swipe([0, 40, 80, 120, 160].map((dy) => [x, y + dy] as const));
  await expect(sheet).toHaveCount(0);
});
