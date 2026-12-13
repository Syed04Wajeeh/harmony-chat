import { expect, test, type Browser } from '@playwright/test';
import { ADMIN_LOGIN, DevApi } from './support/dev-api.js';
import { makePng } from './support/png.js';

const baseURL = process.env['E2E_BASE_URL'] ?? 'http://localhost:15173';
const shots = process.env['E2E_SHOTS_DIR'];
const unique = (name: string) => `${name}-${Date.now().toString(36)}@example.com`;

async function visit(browser: Browser, login: string, path: string) {
  const context = await browser.newContext();
  await context.addCookies([{ name: 'dev_login', value: login, url: baseURL }]);
  const page = await context.newPage();
  await page.goto(path);
  return { context, page };
}

// Perks are granted here: the e2e server gives nobody any by default.
async function grant(api: DevApi, ...perks: string[]) {
  const admin = new DevApi(baseURL, ADMIN_LOGIN);
  const { id } = await api.me();
  for (const perk of perks) await admin.request('PUT', `/api/admin/users/${id}/perks`, { perk });
  return () =>
    Promise.all(
      perks.map((perk) => admin.request('DELETE', `/api/admin/users/${id}/perks/${perk}`)),
    );
}

/** Two people in one server, the first having said something. */
async function pair() {
  const ada = new DevApi(baseURL, unique('ada'));
  const bob = new DevApi(baseURL, unique('bob'));
  for (const api of [ada, bob]) await grant(api, 'profile_styles');
  const guild = await ada.createGuild('Looks');
  await bob.acceptInvite((await ada.createInvite(guild.id)).code);
  const channel = (await ada.channels()).find((item) => item.guildId === guild.id);
  if (!channel) throw new Error('missing channel');
  await ada.send(channel.id, 'Do I look different?');
  return { ada, bob, path: `/channels/${guild.id}/${channel.id}` };
}

test('a look picked from the galleries shows at once for someone else', async ({ browser }) => {
  const { ada, bob, path } = await pair();
  const viewer = await visit(browser, bob.login, path);
  const message = viewer.page.locator('.message', { hasText: 'Do I look different?' });
  await expect(message).toBeVisible();
  await expect(message.locator('.deco')).toHaveCount(0);

  const { context, page } = await visit(browser, ada.login, '/settings/user/profile');
  const preview = page.getByRole('complementary', { name: 'Preview' });
  await page.getByRole('button', { name: 'Cat ears' }).click();
  await expect(preview.locator('[data-decoration="cat"]').first()).toBeVisible();
  await page.getByRole('tab', { name: 'Name', exact: true }).click();
  await page.getByRole('button', { name: 'Sunset' }).click();
  await page.getByRole('button', { name: 'Handwritten' }).click();
  await page.getByRole('tab', { name: 'Nameplate' }).click();
  await page.getByRole('button', { name: 'Moonlit hills' }).click();
  await page.getByRole('tab', { name: 'Card' }).click();
  await page.getByRole('button', { name: 'Gold' }).click();
  await page.getByRole('button', { name: 'Confetti' }).click();
  await expect(preview.locator('[data-border="gold"]')).toBeVisible();
  await expect(preview.locator('[data-effect="confetti"]')).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/looks-editor.png` });

  await expect(message.locator('[data-decoration="cat"]')).toBeVisible();
  await expect(message.locator('.message-author')).toHaveAttribute('data-name-font', 'handwritten');
  await expect(message.locator('.message-author')).toHaveAttribute('data-name-blend', 'true');
  // Still until someone points at it.
  const twitch = message.locator('.deco-twitch').first();
  await expect(twitch).toHaveCSS('animation-play-state', 'paused');
  await message.hover();
  await expect(twitch).toHaveCSS('animation-play-state', 'running');

  await viewer.page.getByRole('button', { name: 'Member list' }).click();
  await expect(viewer.page.locator('.member-row [data-nameplate="hills"]')).toBeVisible();
  await message.locator('.message-author').click();
  const card = viewer.page.locator('[data-harmony="profile-card"]');
  await expect(card.locator('[data-border="gold"]')).toBeVisible();
  await expect(card.locator('[data-effect="confetti"]')).toBeVisible();
  if (shots) await viewer.page.screenshot({ path: `${shots}/looks-viewer.png` });
  // The effect plays once and is gone.
  await expect(card.locator('.card-effect')).toHaveCount(0);

  // Survives a reload, and comes off in one go.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Cat ears' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Take it all off' }).click();
  await expect(message.locator('.deco')).toHaveCount(0);
  await expect(message.locator('.message-author')).not.toHaveAttribute('data-name-font', /.*/);
  await Promise.all([context.close(), viewer.context.close()]);
});

test('other people’s looks can be turned off, and your own stays', async ({ browser }) => {
  const { ada, bob, path } = await pair();
  for (const api of [ada, bob])
    await api.request('PATCH', '/api/me/profile', {
      look: { decoration: 'crown', nameFont: 'pixel' },
    });
  const { context, page } = await visit(browser, bob.login, path);
  const message = page.locator('.message', { hasText: 'Do I look different?' });
  await expect(message.locator('.deco')).toBeVisible();

  await page.goto('/settings/user/appearance');
  const saved = page.waitForResponse((response) => response.url().endsWith('/api/me/settings'));
  await page.getByRole('switch', { name: 'Show how other people dress up' }).click();
  await saved;
  await page.goto(path);
  await expect(message).toBeVisible();
  await expect(message.locator('.deco')).toHaveCount(0);
  await expect(message.locator('.message-author')).not.toHaveAttribute('data-name-font', /.*/);
  await expect(page.locator('.user-panel .deco')).toBeVisible();
  await context.close();
});

test('Reduce motion leaves the still picture and no effect', async ({ browser }) => {
  const { ada, bob, path } = await pair();
  await ada.request('PATCH', '/api/me/profile', {
    look: { decoration: 'aurora', border: 'aurora', effect: 'snow' },
  });
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  await context.addCookies([{ name: 'dev_login', value: bob.login, url: baseURL }]);
  const page = await context.newPage();
  await page.goto(path);
  await page.locator('.message', { hasText: 'Do I look' }).locator('.message-author').click();
  const card = page.locator('[data-harmony="profile-card"]');
  await expect(card.locator('.deco-ring')).toBeVisible();
  await expect(card.locator('.card-effect svg').first()).toHaveCSS('opacity', '0');
  await expect
    .poll(() =>
      card.evaluate(
        (el) =>
          el
            .getAnimations({ subtree: true })
            .filter((animation) => animation.playState === 'running').length,
      ),
    )
    .toBe(0);
  await context.close();
});

test('a banner can be a blend from the gallery or a cropped picture', async ({ browser }) => {
  const ada = new DevApi(baseURL, unique('ada'));
  await grant(ada, 'profile_banner_image');
  const { context, page } = await visit(browser, ada.login, '/settings/user/profile');
  const banner = page.locator('.profile-editor-preview .profile-banner');
  await page.getByRole('tab', { name: 'Banner' }).click();
  await page.getByRole('button', { name: 'Lagoon' }).click();
  await expect(banner).toHaveCSS('background-image', /^linear-gradient/);

  await page.locator('#look-panel input[type="file"]').setInputFiles({
    name: 'tall.png',
    mimeType: 'image/png',
    buffer: makePng(300, 600, (_x, y) => (y < 300 ? [200, 60, 60] : [60, 90, 200])),
  });
  const dialog = page.getByRole('dialog', { name: 'Crop your banner' });
  await expect(dialog.locator('img')).toBeVisible();
  await dialog.getByRole('application').focus();
  await page.keyboard.press('ArrowDown');
  if (shots) await page.screenshot({ path: `${shots}/looks-banner-crop.png` });
  await dialog.getByRole('button', { name: 'Use this crop' }).click();
  await expect(banner).toHaveCSS('background-image', /^url/);
  const size = await banner.evaluate(async (el) => {
    const image = new Image();
    image.src = getComputedStyle(el).backgroundImage.slice(5, -2);
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  });
  expect(size).toEqual([960, 336]);

  // Picking a color takes the picture off, or the color would be hidden behind it.
  await page.getByRole('button', { name: 'Grape' }).click();
  await expect(banner).toHaveCSS('background-image', /^linear-gradient/);
  await context.close();
});

test('an admin can limit looks: without the perk the galleries are locked and the look is hidden', async ({
  browser,
}) => {
  const { ada, bob, path } = await pair();
  await ada.request('PATCH', '/api/me/profile', { look: { decoration: 'halo' } });
  const viewer = await visit(browser, bob.login, path);
  const worn = viewer.page.locator('.message .deco');
  await expect(worn).toBeVisible();
  const revoke = await grant(ada, 'profile_styles');
  await revoke();
  await expect(worn).toHaveCount(0);

  const { context, page } = await visit(browser, ada.login, '/settings/user/profile');
  await expect(page.getByRole('button', { name: 'Halo' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Surprise me' })).toHaveCount(0);

  // Given back, the look returns: it was kept.
  await grant(ada, 'profile_styles');
  await expect(worn).toBeVisible();
  await Promise.all([context.close(), viewer.context.close()]);
});
