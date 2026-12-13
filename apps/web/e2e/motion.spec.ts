import { expect, test, type Page } from '@playwright/test';
import { DevApi } from './support/dev-api.js';

const baseURL = process.env['E2E_BASE_URL'] ?? 'http://localhost:15173';

async function setUp(page: Page) {
  const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const login = `motion-${run}@example.com`;
  const api = new DevApi(baseURL, login);
  const [guild] = await api.guilds();
  if (!guild) throw new Error('expected the default server');
  const one = await api.createChannel(guild.id, `one-${run}`);
  const two = await api.createChannel(guild.id, `two-${run}`);
  await page.context().addCookies([{ name: 'dev_login', value: login, url: baseURL }]);
  await page.goto(`/channels/${guild.id}/${one.id}`);
  await expect(page.getByRole('textbox', { name: `Message #one-${run}` })).toBeVisible();
  return { run, api, guild, one, two };
}

/** Names of the CSS animations that start from now on. */
const watchAnimations = (page: Page) =>
  page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { seen: string[] }).seen = seen;
    document.addEventListener('animationstart', (event) => seen.push(event.animationName), true);
  });
const seenAnimations = (page: Page) =>
  page.evaluate(() => (window as unknown as { seen: string[] }).seen);

test('dialogs close with an animation and give the page back', async ({ page }) => {
  await setUp(page);
  await watchAnimations(page);
  await page.getByRole('button', { name: 'Create channel' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await seenAnimations(page)).toContain('pop-out');
  await page.getByRole('button', { name: 'Create channel' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('a channel can be typed in as soon as it opens', async ({ page }) => {
  const { run } = await setUp(page);
  await page.getByRole('link', { name: `two-${run}` }).click();
  const box = page.getByRole('textbox', { name: `Message #two-${run}` });
  await box.fill('straight away');
  await box.press('Enter');
  await expect(page.locator('.message-content', { hasText: 'straight away' })).toHaveCount(1);
  expect(
    await box.evaluate((el) =>
      el
        .closest('.composer')
        ?.getAnimations({ subtree: false })
        .map((animation) => animation.playState),
    ),
  ).toEqual([]);
});

test('a menu that opens a dialog leaves the focus in the dialog', async ({ page }) => {
  const { run, api, one } = await setUp(page);
  await api.send(one.id, `remove me ${run}`);
  const message = page.locator('.message', { hasText: `remove me ${run}` });
  await message.hover();
  await message.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete message' }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  // The menu is gone by now; it must not have taken the focus out of the dialog.
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(
    await page.evaluate(() => document.activeElement?.closest('[role=alertdialog]') !== null),
  ).toBe(true);
});

test('a message does not move or regroup when the server confirms it', async ({ page }) => {
  const { run } = await setUp(page);
  const box = page.getByRole('textbox', { name: `Message #one-${run}` });
  await box.fill('first');
  await box.press('Enter');
  await expect(page.locator('.message:not([data-pending])', { hasText: 'first' })).toBeVisible();
  // Every state the new row goes through, the unsent one included.
  await page.evaluate(() => {
    const states: string[] = [];
    (window as unknown as { states: string[] }).states = states;
    new MutationObserver(() => {
      for (const row of document.querySelectorAll<HTMLElement>('.message')) {
        if (!row.textContent?.includes('second')) continue;
        const state = `${row.dataset['pending'] ?? 'sent'} ${row.dataset['grouped'] ?? 'alone'}`;
        if (states.at(-1) !== state) states.push(state);
      }
    }).observe(document.body, { childList: true, subtree: true, attributes: true });
  });
  await box.fill('second');
  await box.press('Enter');
  const states = () => page.evaluate(() => (window as unknown as { states: string[] }).states);
  await expect.poll(states).toEqual(['pending true', 'sent true']);
});

test('Reduce motion stops the movement', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { run } = await setUp(page);
  const longest = async () =>
    page.evaluate(() =>
      Math.max(
        0,
        ...document
          .getAnimations()
          .map((animation) => Number(animation.effect?.getComputedTiming().duration ?? 0)),
      ),
    );
  await page.getByRole('link', { name: `two-${run}` }).click();
  expect(await longest()).toBeLessThan(1);
  await page.getByRole('button', { name: 'Create channel' }).click();
  expect(await longest()).toBeLessThan(1);
});
