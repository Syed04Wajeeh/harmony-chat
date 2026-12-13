import { expect, test, type Browser, type BrowserContextOptions } from '@playwright/test';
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

// The key belongs to the whole instance, so every test says what it needs and the last word is off.
test.afterEach(() => setKey(null));

async function world() {
  const run = Math.random().toString(36).slice(2, 9);
  const alice = `gif-alice-${run}@example.com`;
  const bob = `gif-bob-${run}@example.com`;
  const api = new DevApi(baseURL, alice);
  const guild = await api.createGuild(`Friends ${run}`);
  const channel = (await api.channels()).find(
    (c) => c.guildId === guild.id && c.name === 'general',
  );
  if (!channel) throw new Error('general channel missing');
  await new DevApi(baseURL, bob).acceptInvite((await api.createInvite(guild.id)).code);
  return { alice, bob, api, guild, channel, url: `/channels/${guild.id}/${channel.id}` };
}

async function visit(
  browser: Browser,
  login: string,
  url: string,
  options: BrowserContextOptions = {},
) {
  const context = await browser.newContext({ colorScheme: 'dark', ...options });
  await context.addCookies([{ name: 'dev_login', value: login, url: baseURL }]);
  const klipy = await FakeKlipy.install(context);
  const page = await context.newPage();
  await page.goto(url);
  return { context, page, klipy };
}

test('without a key there is no trace of GIFs', async ({ browser }) => {
  await setKey(null);
  const w = await world();
  const { context, page, klipy } = await visit(browser, w.alice, w.url);
  await expect(page.getByRole('textbox', { name: 'Message #general' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Insert emoji' })).toBeVisible();
  await expect(page.getByRole('button', { name: /GIF/ })).toHaveCount(0);

  await page.goto(`/settings/server/${w.guild.id}/modules`);
  await expect(page.getByRole('switch', { name: 'Polls enabled' })).toBeVisible();
  await expect(page.getByText('GIF')).toHaveCount(0);
  await page.goto('/settings/user/profile');
  await expect(page.getByRole('link', { name: 'Profile' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'GIFs' })).toHaveCount(0);
  expect(klipy.calls).toEqual([]);
  await context.close();
});

test('an admin adds a key and everyone gets the button', async ({ browser }) => {
  await setKey(null);
  const w = await world();
  const member = await visit(browser, w.bob, w.url);
  await expect(member.page.getByRole('button', { name: 'Insert emoji' })).toBeVisible();

  const { context, page, klipy } = await visit(browser, ADMIN_LOGIN, '/settings/user/profile');
  await page.getByRole('link', { name: 'GIFs' }).click();
  await expect(page.getByRole('heading', { name: 'Add a GIF key' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the KLIPY keys page' })).toHaveAttribute(
    'href',
    'https://partner.klipy.com/api-keys',
  );
  await page.screenshot(shot('desktop-dark-key-empty.png'));

  const field = page.getByRole('textbox', { name: 'GIF key' });
  await field.fill('oops');
  await page.getByRole('button', { name: 'Check key' }).click();
  await expect(page.getByText('That does not look like a key.')).toBeVisible();
  await field.fill('a-wrong-test-key');
  await page.getByRole('button', { name: 'Turn on GIFs' }).click();
  await expect(page.getByText('KLIPY does not know this key.')).toBeVisible();
  await page.screenshot(shot('desktop-dark-key-wrong.png'));
  await expect(member.page.getByRole('button', { name: 'Send a GIF' })).toHaveCount(0);

  await field.fill(GOOD_KEY);
  await page.getByRole('button', { name: 'Check key' }).click();
  await expect(page.getByText('The key works.')).toBeVisible();
  await page.getByRole('button', { name: 'Turn on GIFs' }).click();
  await expect(page.getByRole('heading', { name: 'GIFs are on' })).toBeVisible();
  // Nobody has to reload.
  await expect(member.page.getByRole('button', { name: 'Send a GIF' })).toBeVisible();

  await page.getByRole('button', { name: 'Check key' }).click();
  await expect(page.getByText('The key works.')).toBeVisible();
  await page.screenshot(shot('desktop-dark-key-on.png'));
  await page.emulateMedia({ colorScheme: 'light' });
  await page.screenshot(shot('desktop-light-key-on.png'));
  expect(klipy.calls.length).toBe(4);

  await page.getByRole('button', { name: 'Turn off GIFs' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Turn off' }).click();
  await expect(page.getByRole('heading', { name: 'Add a GIF key' })).toBeVisible();
  await expect(member.page.getByRole('button', { name: 'Send a GIF' })).toHaveCount(0);
  await Promise.all([context.close(), member.context.close()]);
});

test('find a GIF, send it, and the other person sees it play', async ({ browser }) => {
  await setKey(GOOD_KEY);
  const w = await world();
  await w.api.send(w.channel.id, 'Did the backup finish?');
  const alice = await visit(browser, w.alice, w.url);
  const bob = await visit(browser, w.bob, w.url);
  const { page, klipy } = alice;

  await page.getByRole('button', { name: 'Send a GIF' }).click();
  const picker = page.getByRole('dialog', { name: 'Send a GIF' });
  await expect(picker.getByRole('button', { name: 'Send GIF: Happy Dance' })).toBeVisible();
  const search = picker.getByRole('searchbox', { name: 'Search KLIPY' });
  await expect(search).toBeFocused();
  await expect(search).toHaveAttribute('placeholder', 'Search KLIPY');
  await page.waitForTimeout(300);
  await page.screenshot(shot('desktop-dark-picker.png'));
  await page.emulateMedia({ colorScheme: 'light' });
  await page.screenshot(shot('desktop-light-picker.png'));
  await page.emulateMedia({ colorScheme: 'dark' });

  // Typing a word costs one request, and looking again costs none.
  await search.pressSequentially('cat', { delay: 60 });
  await expect(picker.getByRole('button', { name: /^Send GIF/ })).toHaveCount(1);
  expect(klipy.calls).toEqual(['trending', 'search cat']);
  await search.fill('');
  await expect(picker.getByRole('button', { name: 'Send GIF: Happy Dance' })).toBeVisible();
  await search.fill('cat');
  await expect(picker.getByRole('button', { name: /^Send GIF/ })).toHaveCount(1);
  expect(klipy.calls).toEqual(['trending', 'search cat']);

  await picker.getByRole('button', { name: 'Send GIF: Cat Typing' }).click();
  await expect(picker).toHaveCount(0);
  for (const each of [alice.page, bob.page]) {
    const card = each.locator('.gif');
    await expect(card).toHaveCount(1);
    await expect.poll(() => isPlaying(each)).toBe(true);
    // The text that stands for the GIF elsewhere is not shown next to it.
    await expect(each.locator('li.message').last()).not.toContainText('GIF: Cat Typing');
    const box = await card.boundingBox();
    expect(Math.round(box?.width ?? 0)).toBe(300);
    expect(Math.round(box?.height ?? 0)).toBe(300);
  }
  expect([...alice.klipy.referrers, ...bob.klipy.referrers]).toEqual([]);
  // Own GIFs cannot be edited, and the reply shows what was answered.
  const sent = page.locator('li.message').last();
  await sent.hover();
  await expect(sent.getByRole('button', { name: 'Reply' })).toBeVisible();
  await expect(sent.getByRole('button', { name: 'Edit message' })).toHaveCount(0);
  await page.screenshot(shot('desktop-dark-chat.png'));
  await page.emulateMedia({ colorScheme: 'light' });
  await page.screenshot(shot('desktop-light-chat.png'));

  const received = bob.page.locator('li.message').last();
  await received.hover();
  await received.getByRole('button', { name: 'Reply' }).click();
  await bob.page.getByRole('button', { name: 'Send a GIF' }).click();
  await bob.page.getByRole('button', { name: 'Send GIF: Slow Clap' }).click();
  await expect(bob.page.locator('.gif')).toHaveCount(2);
  await expect(bob.page.locator('.reply-quote')).toContainText('GIF: Cat Typing');
  await expect(bob.page.getByText('Replying to')).toHaveCount(0);
  await Promise.all([alice.context.close(), bob.context.close()]);
});

test('a GIF keeps its place while it loads and rests off screen', async ({ browser }) => {
  await setKey(GOOD_KEY);
  const w = await world();
  const sender = await visit(browser, w.alice, w.url);
  await sender.page.getByRole('button', { name: 'Send a GIF' }).click();
  await sender.page.getByRole('button', { name: 'Send GIF: Happy Dance' }).click();
  await expect(sender.page.locator('.gif')).toHaveCount(1);
  for (let i = 0; i < 30; i++) await w.api.send(w.channel.id, `line ${String(i)}\n\n\nend`);
  await expect(sender.page.getByText('line 29')).toBeVisible();

  // Far above the screen: the clip is not even in the page.
  await expect(sender.page.locator('.gif video')).toHaveCount(0);
  await sender.page.locator('.gif').scrollIntoViewIfNeeded();
  await expect.poll(() => isPlaying(sender.page)).toBe(true);
  // Just above it: paused.
  await sender.page.locator('.message-scroller').evaluate((el) => {
    const gif = el.querySelector('.gif');
    el.scrollTop +=
      (gif?.getBoundingClientRect().bottom ?? 0) - el.getBoundingClientRect().top + 60;
  });
  await expect.poll(() => isPlaying(sender.page)).toBe(false);
  await sender.context.close();

  // A slow file does not move anything: the box has its size before the file is there.
  const context = await browser.newContext();
  await context.addCookies([{ name: 'dev_login', value: w.bob, url: baseURL }]);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await context.route('https://static.klipy.com/**', async (route) => {
    await held;
    await route.abort();
  });
  const page = await context.newPage();
  await page.goto(w.url);
  await page.locator('.gif').scrollIntoViewIfNeeded();
  const before = await page.locator('.gif').boundingBox();
  expect(Math.round(before?.width ?? 0)).toBe(360);
  release();
  await expect(page.getByText('This GIF is not available any more.')).toBeVisible();
  expect(await page.locator('.gif').boundingBox()).toEqual(before);
  await context.close();
});

test('favorites are kept for the person, from the chat and from the picker', async ({
  browser,
}) => {
  await setKey(GOOD_KEY);
  const w = await world();
  const { context, page } = await visit(browser, w.alice, w.url);
  await page.getByRole('button', { name: 'Send a GIF' }).click();
  const picker = page.getByRole('dialog', { name: 'Send a GIF' });
  await picker.getByRole('button', { name: 'Favorites', exact: true }).click();
  await expect(picker.getByText('No favorites yet')).toBeVisible();
  await page.screenshot(shot('desktop-dark-favorites-empty.png'));

  await picker.getByRole('button', { name: 'Trending' }).click();
  const tile = picker.locator('.gif-tile', {
    has: page.getByRole('button', { name: 'Send GIF: Popcorn' }),
  });
  await tile.hover();
  await tile.getByRole('button', { name: 'Add to favorites' }).click();
  await picker.getByRole('button', { name: 'Send GIF: Good Night' }).click();

  const card = page.locator('.gif');
  await card.hover();
  await card.getByRole('button', { name: 'Add to favorites' }).click();
  await expect(card.getByRole('button', { name: 'Remove from favorites' })).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Send a GIF' }).click();
  await picker.getByRole('button', { name: 'Favorites', exact: true }).click();
  await expect(picker.getByRole('button', { name: /^Send GIF/ })).toHaveCount(2);
  await page.screenshot(shot('desktop-dark-favorites.png'));
  await picker
    .locator('.gif-tile')
    .filter({ has: page.getByRole('button', { name: 'Send GIF: Popcorn' }) })
    .getByRole('button', { name: 'Remove from favorites' })
    .click();
  await expect(picker.getByRole('button', { name: /^Send GIF/ })).toHaveCount(1);
  await context.close();
});

test('categories lead to GIFs', async ({ browser }) => {
  await setKey(GOOD_KEY);
  const w = await world();
  const { context, page } = await visit(browser, w.alice, w.url);
  await page.getByRole('button', { name: 'Send a GIF' }).click();
  const picker = page.getByRole('dialog', { name: 'Send a GIF' });
  await picker.getByRole('button', { name: 'Categories' }).click();
  await expect(picker.getByRole('button', { name: 'good morning' })).toBeVisible();
  await page.waitForTimeout(200);
  await page.screenshot(shot('desktop-dark-categories.png'));
  await picker.getByRole('button', { name: 'good morning' }).click();
  await expect(picker.getByRole('searchbox')).toHaveValue('good morning');
  await expect(picker.getByRole('button', { name: /^Send GIF/ })).toHaveCount(6);
  await context.close();
});

test('what goes wrong is said in plain words', async ({ browser }) => {
  await setKey(GOOD_KEY);
  const w = await world();
  const { context, page, klipy } = await visit(browser, w.alice, w.url);
  await page.getByRole('button', { name: 'Send a GIF' }).click();
  const picker = page.getByRole('dialog', { name: 'Send a GIF' });
  const search = picker.getByRole('searchbox');
  await search.fill('zzzz');
  await expect(picker.getByText('No GIFs found for “zzzz”')).toBeVisible();
  await page.screenshot(shot('desktop-dark-nothing-found.png'));

  klipy.mode = 'limit';
  await search.fill('dance');
  await expect(picker.getByText('Time for a short break')).toBeVisible();
  await page.screenshot(shot('desktop-dark-limit.png'));
  klipy.mode = 'ok';
  await picker.getByRole('button', { name: 'Try again' }).click();
  await expect(picker.getByRole('button', { name: 'Send GIF: Happy Dance' })).toBeVisible();

  klipy.mode = 'offline';
  await search.fill('clap');
  await expect(picker.getByText('Cannot reach the GIF service')).toBeVisible();
  klipy.mode = 'down';
  await search.fill('blown');
  await expect(picker.getByText('The GIF service is having trouble')).toBeVisible();

  klipy.mode = 'ok';
  await setKey('revoked-test-key');
  await search.fill('night');
  await expect(picker.getByText('Ask the person who runs this Harmony')).toBeVisible();
  await context.close();
});

test('Reduce motion shows stills with a play button', async ({ browser }) => {
  await setKey(GOOD_KEY);
  const w = await world();
  const { context, page, klipy } = await visit(browser, w.alice, w.url, {
    reducedMotion: 'reduce',
  });
  await page.getByRole('button', { name: 'Send a GIF' }).click();
  await page.getByRole('button', { name: 'Send GIF: Happy Dance' }).click();
  const card = page.locator('.gif');
  await expect(card.getByRole('button', { name: 'Play GIF: Happy Dance' })).toBeVisible();
  expect(await isPlaying(page)).toBe(false);
  expect(klipy.files.filter((name) => !name.endsWith('.jpg'))).toEqual([]);
  await page.mouse.move(0, 0);
  await page.screenshot(shot('desktop-dark-reduced-motion.png'));
  await card.getByRole('button', { name: 'Play GIF: Happy Dance' }).click();
  await expect.poll(() => isPlaying(page)).toBe(true);
  await card.getByRole('button', { name: 'Pause GIF: Happy Dance' }).click();
  await expect.poll(() => isPlaying(page)).toBe(false);
  await context.close();
});

test('a server can switch GIFs off, and what was sent stays readable', async ({ browser }) => {
  await setKey(GOOD_KEY);
  const w = await world();
  const { context, page } = await visit(browser, w.alice, w.url);
  await page.getByRole('button', { name: 'Send a GIF' }).click();
  await page.getByRole('button', { name: 'Send GIF: Happy Dance' }).click();
  await expect(page.locator('.gif')).toHaveCount(1);
  await page.goto(`/settings/server/${w.guild.id}/modules`);
  await page.getByRole('switch', { name: 'GIFs enabled' }).click();
  await expect(page.getByRole('switch', { name: 'GIFs enabled' })).not.toBeChecked();
  await page.goto(w.url);
  await expect(page.getByText('GIF: Happy Dance')).toBeVisible();
  await expect(page.locator('.gif')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send a GIF' })).toHaveCount(0);
  await context.close();
});
