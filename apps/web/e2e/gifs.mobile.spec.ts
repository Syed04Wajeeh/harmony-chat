import { expect, test } from '@playwright/test';
import path from 'node:path';
import { ADMIN_LOGIN, DevApi } from './support/dev-api.js';
import { FakeKlipy, GOOD_KEY, isPlaying } from './support/klipy.js';

const baseURL = process.env['E2E_BASE_URL'] ?? 'http://localhost:15173';
const shotsDir = process.env['GIFS_SHOTS_DIR'];
const shot = (name: string) => ({
  animations: 'disabled' as const,
  ...(shotsDir && { path: path.join(shotsDir, name) }),
});

const admin = new DevApi(baseURL, ADMIN_LOGIN);
const setKey = (appKey: string | null) => admin.request('PUT', '/api/admin/gifs', { appKey });
test.afterEach(() => setKey(null));

const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

test('find and send a GIF on a phone', async ({ browser }) => {
  await setKey(GOOD_KEY);
  const run = Date.now().toString(36);
  const login = `gif-phone-${run}@example.com`;
  const api = new DevApi(baseURL, login);
  const guild = await api.createGuild(`Friends ${run}`);
  const channel = (await api.channels()).find(
    (c) => c.guildId === guild.id && c.name === 'general',
  );
  if (!channel) throw new Error('general channel missing');
  await api.send(channel.id, 'Did the backup finish?');

  const context = await browser.newContext({ ...phone, colorScheme: 'dark' });
  await context.addCookies([{ name: 'dev_login', value: login, url: baseURL }]);
  await FakeKlipy.install(context);
  const page = await context.newPage();
  await page.goto(`/channels/${guild.id}/${channel.id}`);
  const box = page.getByRole('textbox', { name: 'Message #general' });
  await expect(page.getByRole('button', { name: 'Send a GIF' })).toBeVisible();
  // Room for words stays next to the buttons.
  expect((await box.boundingBox())?.width ?? 0).toBeGreaterThan(120);
  // Once there are words, the GIF button makes way for them.
  await box.fill('Yes');
  await expect(page.getByRole('button', { name: 'Send a GIF' })).toHaveCount(0);
  await box.fill('');

  await page.getByRole('button', { name: 'Send a GIF' }).tap();
  const sheet = page.getByRole('dialog', { name: 'Send a GIF' });
  await expect(sheet.getByRole('button', { name: 'Send GIF: Happy Dance' })).toBeVisible();
  // The keyboard stays away until someone wants to search.
  await expect(sheet.getByRole('searchbox')).not.toBeFocused();
  await page.waitForTimeout(400);
  await page.screenshot(shot('phone-dark-picker.png'));
  await page.emulateMedia({ colorScheme: 'light' });
  await page.screenshot(shot('phone-light-picker.png'));
  await page.emulateMedia({ colorScheme: 'dark' });

  await sheet.getByRole('button', { name: 'Categories' }).tap();
  await expect(sheet.getByRole('button', { name: 'good morning' })).toBeVisible();
  await page.waitForTimeout(200);
  await page.screenshot(shot('phone-dark-categories.png'));

  await sheet.getByRole('searchbox').fill('cat');
  // A star is there without hovering.
  await sheet.getByRole('button', { name: 'Add to favorites' }).tap();
  await expect(sheet.getByRole('button', { name: 'Remove from favorites' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Send GIF: Cat Typing' }).tap();
  await expect(sheet).toHaveCount(0);
  const card = page.locator('.gif');
  await expect(card).toBeVisible();
  await expect.poll(() => isPlaying(page)).toBe(true);
  await page.screenshot(shot('phone-dark-chat.png'));
  await page.emulateMedia({ colorScheme: 'light' });
  await page.screenshot(shot('phone-light-chat.png'));

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await context.close();
});

test('the key page fits a phone', async ({ browser }) => {
  await setKey(null);
  const context = await browser.newContext({ ...phone, colorScheme: 'dark' });
  await context.addCookies([{ name: 'dev_login', value: ADMIN_LOGIN, url: baseURL }]);
  await FakeKlipy.install(context);
  const page = await context.newPage();
  await page.goto('/settings/user/m/gifs');
  await expect(page.getByRole('heading', { name: 'Add a GIF key' })).toBeVisible();
  await page.screenshot(shot('phone-dark-key-empty.png'));
  await page.getByRole('textbox', { name: 'GIF key' }).fill(GOOD_KEY);
  await page.getByRole('button', { name: 'Turn on GIFs' }).tap();
  await expect(page.getByRole('heading', { name: 'GIFs are on' })).toBeVisible();
  await page.emulateMedia({ colorScheme: 'light' });
  await page.screenshot(shot('phone-light-key-on.png'));
  await context.close();
});
