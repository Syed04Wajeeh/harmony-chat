import { expect, test, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DevApi } from './support/dev-api.js';

const baseURL = process.env['E2E_BASE_URL'] ?? 'http://localhost:15173';
// Set to keep a picture of every step for a visual check.
const shotsDir = process.env['BOT_SHOTS_DIR'];

const run = Date.now().toString(36);

async function shoot(page: Page, name: string) {
  if (!shotsDir) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(shotsDir, `${name}.png`) });
}

/** Someone with a server of their own who has never made a bot. */
async function newcomer(page: Page, name: string) {
  const login = `${name}-${run}@example.com`;
  const api = new DevApi(baseURL, login);
  const guild = await api.createGuild(`Home ${name}`);
  await page.context().addCookies([{ name: 'dev_login', value: login, url: baseURL }]);
  return { api, guild };
}

const phones = [false, true];
for (const phone of phones) {
  test(`a first bot and its panel without leaving the app (${phone ? 'phone' : 'desktop'})`, async ({
    page,
  }) => {
    if (phone) await page.setViewportSize({ width: 390, height: 844 });
    const prefix = phone ? 'phone' : 'desktop';
    const { guild } = await newcomer(page, prefix);
    await page.goto('/settings/user/bots');
    await expect(page.getByText('You have no bots yet.')).toBeVisible();
    await shoot(page, `${prefix}-1-bots`);

    await page.getByRole('button', { name: 'New bot' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Bot name').fill('Home server');
    await expect(dialog.getByRole('checkbox', { name: /Show panels/ })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: /Read messages/ })).not.toBeChecked();
    await shoot(page, `${prefix}-2-what`);
    await dialog.getByRole('button', { name: 'Next' }).click();

    await expect(dialog.getByLabel('Server')).toHaveValue(guild.id);
    await expect(dialog.getByLabel('Channel to start in')).toHaveValue('new');
    await shoot(page, `${prefix}-3-where`);
    await dialog.getByRole('button', { name: 'Create bot' }).click();

    await expect(page.getByRole('heading', { name: 'Home server is ready' })).toBeVisible();
    const token = await dialog.getByLabel('Bot key').inputValue();
    expect(token).toMatch(/^hb_\d+_/);
    await shoot(page, `${prefix}-4-key`);
    await dialog.getByRole('button', { name: 'Show a test panel' }).click();
    await expect(dialog.getByText('Done. The test panel is in #home-server.')).toBeVisible();

    // The sample for an assistant must not carry the key; the others are ready to run.
    await dialog.getByText('Make it show your own things').click();
    const sample = dialog.getByLabel('Text to paste');
    await expect(sample).toHaveValue(/PUT .*\/panels\//);
    expect(await sample.inputValue()).not.toContain(token);
    await dialog.getByLabel('How do you want to do it?').selectOption('JavaScript');
    const script = await sample.inputValue();
    expect(script).toContain(token);
    await shoot(page, `${prefix}-5-own`);

    await dialog.getByRole('button', { name: 'Go to #home-server' }).click();
    const hello = page.getByRole('article', { name: 'Hello from Home server' });
    await expect(hello).toContainText('It works. This is a panel.');
    await shoot(page, `${prefix}-6-panel`);

    const file = path.join(await mkdtemp(path.join(tmpdir(), 'harmony-bot-')), 'bot.mjs');
    await writeFile(file, script);
    const bot = spawn(process.execPath, [file], { stdio: 'inherit' });
    try {
      // The sample replaces the test panel instead of leaving it behind.
      await expect(page.getByText('Free memory')).toBeVisible();
      await expect(hello).toHaveCount(0);
      await shoot(page, `${prefix}-7-own-panel`);
    } finally {
      bot.kill();
    }

    await page.goto('/settings/user/bots');
    await expect(page.getByRole('link', { name: /Home server/ })).toContainText(`Home ${prefix}`);
    await page.getByRole('link', { name: /Home server/ }).click();
    await expect(page.getByRole('heading', { name: 'What it may do' })).toBeVisible();
    // Addresses, secrets and logs stay out of the way until asked for.
    await expect(page.getByRole('heading', { name: 'Event deliveries' })).toHaveCount(0);
    await shoot(page, `${prefix}-8-settings`);
    await page.getByRole('button', { name: /^Developer/ }).click();
    await expect(page.getByRole('heading', { name: 'Event deliveries' })).toBeVisible();
    await page.getByRole('heading', { name: 'Commands and buttons' }).scrollIntoViewIfNeeded();
    await shoot(page, `${prefix}-9-developer`);
  });
}

test('a bot made from a dashboard lives there, and is moved between servers from its page', async ({
  page,
}) => {
  const { api, guild } = await newcomer(page, 'mover');
  const second = await api.createGuild('Second home');
  const dashboard = await api.createChannel(guild.id, 'board', { kind: 'dashboard' });
  await page.goto(`/channels/${guild.id}/${dashboard.id}`);
  await page.getByRole('button', { name: 'New bot' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Bot name').fill('Weather');
  await dialog.getByRole('button', { name: 'Create bot' }).click();
  await dialog.getByRole('button', { name: 'Show a test panel' }).click();
  await expect(page.locator('article', { hasText: 'Hello from Weather' })).toBeVisible();
  await dialog.getByRole('link', { name: 'Bot settings' }).click();

  const servers = page.getByRole('list', { name: 'Servers' });
  await expect(servers.getByRole('listitem')).toHaveCount(1);
  await page.getByLabel('Add to a server').selectOption({ label: second.name });
  await expect(servers.getByRole('listitem')).toHaveCount(2);
  await page.getByRole('button', { name: `Remove from ${guild.name}` }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(servers.getByRole('listitem')).toHaveCount(1);
  await page.reload();
  await expect(servers).toContainText('Second home');
  await expect(servers.getByRole('listitem')).toHaveCount(1);
});
