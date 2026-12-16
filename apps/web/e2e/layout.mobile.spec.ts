import { expect, test } from '@playwright/test';
import { DevApi } from './support/dev-api.js';

const baseURL = process.env['E2E_BASE_URL'] ?? 'http://localhost:15173';

test('a long channel name fits the phone header and message box', async ({ browser }) => {
  const login = `phone-layout-${Date.now().toString(36)}@example.com`;
  const api = new DevApi(baseURL, login);
  const guild = await api.createGuild('Layout');
  const channel = await api.createChannel(guild.id, 'plans-for-the-long-weekend-away');
  const context = await browser.newContext();
  await context.addCookies([{ name: 'dev_login', value: login, url: baseURL }]);
  const page = await context.newPage();
  await page.goto(`/channels/${guild.id}/${channel.id}`);

  // The placeholder stays on one line.
  const input = page.getByRole('textbox', { name: /^Message #plans/ });
  await expect(input).toBeVisible();
  expect((await input.boundingBox())?.height).toBeLessThan(50);

  // Files are in the plus menu, next to polls.
  await page.getByRole('button', { name: 'Add to message' }).tap();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'Upload files' }).tap();
  await chooser;

  // The name opens the channel's settings.
  await page.getByRole('button', { name: 'Channel settings' }).tap();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();

  // Channel types are whole rows to tap, with a normal-sized radio button.
  await page.getByRole('button', { name: 'Open navigation' }).tap();
  await page.getByRole('button', { name: 'Create channel' }).tap();
  const dialog = page.getByRole('dialog', { name: 'Create a channel' });
  await dialog.getByText('Dashboard', { exact: true }).tap();
  const radio = dialog.getByRole('radio', { name: /Dashboard/ });
  await expect(radio).toBeChecked();
  const size = await radio.boundingBox();
  expect(size?.width).toBeLessThanOrEqual(24);
  expect(size?.height).toBeLessThanOrEqual(24);
  if (process.env['SHOTS_DIR'])
    await page.screenshot({ path: `${process.env['SHOTS_DIR']}/mobile-create-channel.png` });
  await context.close();
});
