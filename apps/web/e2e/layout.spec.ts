import { expect, test } from '@playwright/test';

const baseURL = process.env['E2E_BASE_URL'] ?? 'http://localhost:15173';

test('the member list starts closed and stays how you leave it', async ({ browser }) => {
  const context = await browser.newContext();
  await context.addCookies([
    { name: 'dev_login', value: `layout-${Date.now().toString(36)}@example.com`, url: baseURL },
  ]);
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: /^Message #/ })).toBeVisible();

  const button = page.getByRole('button', { name: 'Member list' });
  const list = page.getByRole('complementary', { name: 'Members' });
  await expect(list).toBeHidden();
  await expect(button).toContainText(/\d+ online/);

  await button.click();
  await expect(list).toBeVisible();
  await expect(button).not.toContainText('online');
  await page.reload();
  await expect(list).toBeVisible();

  await button.click();
  await expect(list).toBeHidden();
  await page.reload();
  await expect(page.getByRole('textbox', { name: /^Message #/ })).toBeVisible();
  await expect(list).toBeHidden();
  await context.close();
});

test('a profile card opened low on the screen fits in the window', async ({ browser }) => {
  const context = await browser.newContext();
  await context.addCookies([
    { name: 'dev_login', value: `card-${Date.now().toString(36)}@example.com`, url: baseURL },
  ]);
  const page = await context.newPage();
  await page.goto('/');
  const box = page.getByRole('textbox', { name: /^Message #/ });
  await box.fill('hello');
  await box.press('Enter');
  await page
    .getByRole('button', { name: /^card-.*'s profile$/i })
    .last()
    .click();
  const card = page.locator('.popover.profile');
  await expect(card).toBeVisible();
  await page.waitForTimeout(300);
  const bounds = await card.boundingBox();
  expect(bounds?.y ?? -1).toBeGreaterThanOrEqual(0);
  expect((bounds?.y ?? 0) + (bounds?.height ?? 0)).toBeLessThanOrEqual(800);
  await context.close();
});
