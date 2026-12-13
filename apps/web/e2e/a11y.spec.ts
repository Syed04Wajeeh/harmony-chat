import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN_LOGIN, DevApi } from './support/dev-api.js';

const baseURL = process.env['E2E_BASE_URL'] ?? 'http://localhost:15173';

/** Every violation of WCAG 2 A and AA that can be found by looking at the page. */
async function problems(page: Page, menu = false): Promise<string[]> {
  // Colors are measured as they end up, not half way through a fade.
  await page.waitForTimeout(400);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    // An open menu hides the page behind it and keeps the focus inside, which this rule cannot see.
    .disableRules(menu ? ['aria-hidden-focus'] : [])
    .analyze();
  return violations.flatMap((violation) =>
    violation.nodes.map(
      (node) =>
        `${violation.id}: ${node.target.join(' ')} (${(node.failureSummary ?? '').split('\n').slice(1, 2).join('').trim()})`,
    ),
  );
}

async function world() {
  const admin = new DevApi(baseURL, ADMIN_LOGIN);
  const friend = new DevApi(baseURL, `reader-${Date.now().toString(36)}@example.com`);
  const guild = await admin.createGuild('Checks');
  await friend.acceptInvite((await admin.createInvite(guild.id)).code);
  const channel = (await admin.channels()).find((item) => item.guildId === guild.id);
  if (!channel) throw new Error('missing channel');
  await friend.send(channel.id, 'Hello **there**, see https://example.com and `some code`');
  await admin.send(channel.id, 'And a list:\n- one\n- two\n\n> quoted');
  return { guild, channel };
}

for (const colorScheme of ['dark', 'light'] as const) {
  test(`every screen passes the automatic accessibility checks (${colorScheme})`, async ({
    browser,
    isMobile,
  }) => {
    test.setTimeout(180_000);
    const { guild, channel } = await world();
    const context = await browser.newContext({ colorScheme });
    await context.addCookies([{ name: 'dev_login', value: ADMIN_LOGIN, url: baseURL }]);
    const page = await context.newPage();
    const found: Record<string, string[]> = {};
    const check = async (name: string) => {
      const list = await problems(page, (await page.getByRole('menu').count()) > 0);
      if (list.length > 0) found[name] = list;
    };

    await page.goto(`/channels/${guild.id}/${channel.id}`);
    await expect(page.locator('.message').last()).toBeVisible();
    await check('channel');
    await page.getByRole('button', { name: 'Member list' }).click();
    await check('members');
    if (!isMobile) {
      await page.locator('.message-author').first().click();
      await check('profile card');
      await page.keyboard.press('Escape');
    }
    await page.goto(`/channels/${guild.id}/${channel.id}`);
    await expect(page.locator('.message').last()).toBeVisible();
    for (const opener of ['Emoji', 'Add to message', 'Pinned messages']) {
      const button = page.getByRole('button', { name: opener, exact: true });
      if (!(await button.isVisible())) continue;
      await button.click();
      await check(opener);
      await page.keyboard.press('Escape');
    }
    if (!isMobile) {
      await page.getByRole('button', { name: 'Create channel' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await check('create channel');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /Change status/ }).click();
      await check('status menu');
      await page.keyboard.press('Escape');
    }

    await page.goto('/channels/@me');
    await expect(page.getByRole('tab', { name: 'All members' })).toBeVisible();
    await check('direct messages');

    for (const path of [
      ...[
        'profile',
        'appearance',
        'themes',
        'behavior',
        'bots',
        'advanced',
        'perks',
        'lobby',
        'm/gifs',
        // Without a media server these two pages do not exist.
        ...(process.env['E2E_LIVEKIT_URL'] ? ['voice', 'voice-channels'] : []),
      ].map((section) => `/settings/user/${section}`),
      '/settings/user/themes/new',
      ...['overview', 'roles', 'members', 'emoji', 'modules', 'integrations', 'bots'].map(
        (section) => `/settings/server/${guild.id}/${section}`,
      ),
    ]) {
      await page.goto(path);
      await expect(page.locator('.settings-page-header').first(), path).toBeVisible();
      await check(path.replace(guild.id, ':id'));
    }
    await context.close();
    expect(found).toEqual({});
  });
}

test('everything in a channel can be reached and seen with the keyboard alone', async ({
  browser,
  isMobile,
}) => {
  test.skip(isMobile, 'phones have no Tab key');
  const { guild, channel } = await world();
  const context = await browser.newContext();
  await context.addCookies([{ name: 'dev_login', value: ADMIN_LOGIN, url: baseURL }]);
  const page = await context.newPage();
  await page.goto(`/channels/${guild.id}/${channel.id}`);
  await expect(page.locator('.message').last()).toBeVisible();
  await page.locator('body').click({ position: { x: 1, y: 1 } });

  const stops: string[] = [];
  const unseen: string[] = [];
  for (let press = 0; press < 120; press++) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => {
      const element = document.activeElement;
      if (!(element instanceof HTMLElement) || element === document.body) return null;
      const around = (node: Element | null): boolean => {
        for (let at = node; at && at !== document.body; at = at.parentElement) {
          const style = getComputedStyle(at);
          if (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) return true;
          if (at.matches(':focus-within') && style.boxShadow !== 'none') return true;
        }
        return false;
      };
      const box = element.getBoundingClientRect();
      return {
        name:
          element.getAttribute('aria-label') ??
          element.getAttribute('placeholder') ??
          element.textContent.trim().slice(0, 40),
        seen:
          around(element) &&
          box.width > 0 &&
          box.bottom > 0 &&
          box.top < innerHeight &&
          Number(getComputedStyle(element).opacity) > 0,
      };
    });
    if (!stop) break;
    stops.push(stop.name);
    if (!stop.seen) unseen.push(stop.name);
  }
  expect(stops).toEqual(
    expect.arrayContaining(['Create channel', 'User settings', 'Reply', 'Message #general']),
  );
  expect(unseen).toEqual([]);
  await context.close();
});
