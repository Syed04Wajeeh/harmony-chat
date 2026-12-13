import { expect, test, type Page } from '@playwright/test';
import {
  callBar,
  closeAll,
  createWorld,
  FAKE_CAMERA,
  framesDrawn,
  joinVoice,
  loudest,
  openAs,
  room,
  setVideo,
  setVoice,
  shareScreen,
  turnCameraOn,
  videoBytes,
  videoFlow,
  voiceInstalled,
} from './support/voice.js';

test.skip(!voiceInstalled, 'Needs E2E_LIVEKIT_URL (docs/voice.md)');
test.use({ launchOptions: FAKE_CAMERA });
test.beforeEach(async () => {
  await setVoice(true);
  await setVideo({ camera: true, screen: true, maxQuality: '1080' });
});
test.afterEach(closeAll);
test.afterAll(async () => {
  if (voiceInstalled) await setVideo({ camera: true, screen: true, maxQuality: '1080' });
});

/** A picture that nobody is sent still needs a few bytes to look for a better connection. */
const NOTHING = 20_000;

const picture = (page: Page) => page.locator('.voice-tile-place[data-large] video');

async function inLounge(
  browser: Parameters<typeof openAs>[0],
  names: readonly [string, string, ...string[]],
) {
  const { guildId, logins, text, lounge } = await createWorld(names);
  const pages: Page[] = [];
  for (const login of logins) {
    const page = await openAs(browser, login, `/channels/${guildId}/${text.id}`);
    await joinVoice(page);
    pages.push(page);
  }
  return { pages: pages as [Page, Page, ...Page[]], guildId, text, lounge, logins };
}

test('a shared screen is offered to everyone and sent only to those who watch', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const {
    pages: [ada, grace, linus],
  } = await inLounge(browser, ['Ada', 'Grace', 'Linus']);
  await shareScreen(ada);

  const watch = room(grace).getByRole('button', { name: 'Watch Ada' });
  await expect(watch).toBeVisible();
  await expect(grace.getByRole('navigation').getByText('Live').first()).toBeVisible();
  await expect(room(ada).getByText('Nobody is watching yet')).toBeVisible();
  await ada.waitForTimeout(3000);
  expect((await videoBytes(grace)).received, 'nobody downloads a share by itself').toBe(0);
  // The media server waits ten seconds for someone who wants it before it calls the upload off.
  await expect
    .poll(async () => (await videoFlow(ada)).sent, {
      message: 'nor is it uploaded for nobody',
      timeout: 25_000,
    })
    .toBeLessThan(NOTHING);

  await watch.click();
  await expect.poll(() => framesDrawn(picture(grace)), { timeout: 20_000 }).toBeGreaterThan(5);
  await expect(room(ada).getByRole('button', { name: '1 watching: Grace' })).toBeVisible();
  expect((await videoFlow(ada)).sent).toBeGreaterThan(NOTHING);
  expect((await videoBytes(linus as Page)).received, 'the third one did not ask').toBe(0);

  await grace.getByRole('link', { name: 'general' }).click();
  await expect(grace.getByRole('textbox', { name: /^Message #/ })).toBeVisible();
  const small = callBar(grace).locator('video');
  await expect.poll(() => framesDrawn(small), { timeout: 20_000 }).toBeGreaterThan(5);
  await callBar(grace).getByRole('button', { name: 'Back to the screen of Ada' }).click();
  await expect.poll(() => framesDrawn(picture(grace)), { timeout: 20_000 }).toBeGreaterThan(5);

  await room(grace).getByRole('button', { name: 'Stop watching Ada' }).click();
  await expect(room(ada).getByText('Nobody is watching yet')).toBeVisible();
  await expect.poll(async () => (await videoFlow(ada)).sent).toBeLessThan(NOTHING);
  expect((await videoFlow(grace)).received).toBeLessThan(NOTHING);

  await watch.click();
  await expect(picture(grace)).toBeVisible();
  await room(ada).getByRole('button', { name: 'Stop sharing your screen' }).click();
  await expect(grace.getByText('Ada stopped sharing.')).toBeVisible();
  await expect(picture(grace)).toHaveCount(0);
  await expect(grace.getByText('Live', { exact: true })).toHaveCount(0);
});

test('someone who is not in the call sees the share and is one click from it', async ({
  browser,
}) => {
  const { guildId, logins, text } = await createWorld(['Ada', 'Grace']);
  const path = `/channels/${guildId}/${text.id}`;
  const ada = await openAs(browser, logins[0] ?? '', path);
  await joinVoice(ada);
  await shareScreen(ada);
  const grace = await openAs(browser, logins[1] ?? '', path);
  const person = grace.getByRole('button', { name: /^Ada: .*sharing/ });
  await expect(person).toContainText('Live');
  await person.click();
  await grace.getByRole('button', { name: 'Watch their screen' }).click();
  await expect(callBar(grace)).toContainText('In a call');
  await expect.poll(() => framesDrawn(picture(grace)), { timeout: 20_000 }).toBeGreaterThan(5);
});

test('cameras: look first, be seen, large, full screen and off', async ({ browser }) => {
  const {
    pages: [ada, grace],
  } = await inLounge(browser, ['Ada', 'Grace']);
  await room(ada).getByRole('button', { name: 'Turn camera on' }).click();
  const dialog = ada.getByRole('dialog', { name: 'Turn on your camera' });
  await expect.poll(() => framesDrawn(dialog.locator('video'))).toBeGreaterThan(5);
  await ada.waitForTimeout(500);
  expect((await videoBytes(ada)).sent, 'the preview stays here').toBe(0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(grace.locator('video')).toHaveCount(0);

  await turnCameraOn(ada);
  const seen = room(grace).locator('video');
  await expect.poll(() => framesDrawn(seen), { timeout: 20_000 }).toBeGreaterThan(5);
  await expect(room(grace).getByRole('button', { name: /^Ada: .*camera on/ })).toBeVisible();

  await room(grace).getByRole('button', { name: 'Show Ada large' }).click();
  await expect(picture(grace)).toBeVisible();
  await room(grace).getByRole('button', { name: 'Full screen' }).click();
  await expect.poll(() => grace.evaluate(() => document.fullscreenElement !== null)).toBe(true);
  const size = await picture(grace).boundingBox();
  const window = grace.viewportSize();
  expect(size?.height).toBe(await grace.evaluate(() => innerHeight));
  expect(size?.width).toBeGreaterThanOrEqual(window?.width ?? 0);
  await room(grace).getByRole('button', { name: 'Leave full screen' }).click();
  await expect(grace.getByRole('navigation').first()).toBeVisible();
  expect(await grace.evaluate(() => document.fullscreenElement)).toBeNull();

  await grace.goto('/settings/user/voice');
  await expect.poll(async () => (await videoFlow(ada)).sent).toBeLessThan(NOTHING);
  await room(ada).getByRole('button', { name: 'Turn camera off' }).click();
  await expect(room(ada).locator('video')).toHaveCount(0);
});

test('a share goes on in a window of its own and comes back', async ({ browser }) => {
  const {
    pages: [ada, grace],
  } = await inLounge(browser, ['Ada', 'Grace']);
  await shareScreen(ada);
  await room(grace).getByRole('button', { name: 'Watch Ada' }).click();
  await expect.poll(() => framesDrawn(picture(grace)), { timeout: 20_000 }).toBeGreaterThan(5);
  const opened = grace.context().waitForEvent('page');
  await room(grace).getByRole('button', { name: 'Open in a small window' }).click();
  const small = await opened;
  await expect
    .poll(() => framesDrawn(small.locator('video')), { timeout: 20_000 })
    .toBeGreaterThan(5);
  await grace.getByRole('link', { name: 'general' }).click();
  expect(await framesDrawn(small.locator('video')), 'while reading elsewhere').toBeGreaterThan(5);
  await expect(callBar(grace).locator('video')).toHaveCount(0);
  await callBar(grace).getByRole('link', { name: 'lounge' }).click();
  await room(grace).getByRole('button', { name: 'Bring it back' }).click();
  await expect.poll(() => framesDrawn(picture(grace)), { timeout: 20_000 }).toBeGreaterThan(5);
  expect(small.isClosed()).toBe(true);
});

test('an admin turns screen sharing off in mid-share; the call and the cameras go on', async ({
  browser,
}) => {
  const {
    pages: [ada, grace],
  } = await inLounge(browser, ['Ada', 'Grace']);
  await turnCameraOn(ada);
  await shareScreen(ada);
  await room(grace).getByRole('button', { name: 'Watch Ada' }).click();
  await expect.poll(() => framesDrawn(picture(grace)), { timeout: 20_000 }).toBeGreaterThan(5);

  const admin = await openAs(browser, 'dev@example.com', '/settings/user/voice-channels');
  await admin.getByRole('switch', { name: 'Screen sharing' }).click();
  await expect(ada.getByText('An admin turned screen sharing off for everyone.')).toBeVisible();
  for (const page of [ada, grace]) {
    await expect(room(page).getByText('Live', { exact: true })).toHaveCount(0);
    await expect(room(page).getByRole('button', { name: /Share your screen/ })).toHaveCount(0);
    await expect(callBar(page)).toContainText('In a call');
  }
  const camera = room(grace).locator('video');
  await expect(camera).toHaveCount(1);
  await expect.poll(() => framesDrawn(camera)).toBeGreaterThan(5);
  await expect.poll(() => loudest(grace), { timeout: 20_000 }).toBeGreaterThan(0.05);

  await admin.getByRole('switch', { name: 'Cameras' }).click();
  await expect(room(grace).locator('video')).toHaveCount(0);
  await expect(room(ada).getByRole('button', { name: /camera/i })).toHaveCount(0);
  await admin.getByRole('switch', { name: 'Screen sharing' }).click();
  await shareScreen(ada);
});

test('a moderator ends a share; the person can start again', async ({ browser }) => {
  const {
    pages: [ada, grace],
  } = await inLounge(browser, ['Ada', 'Grace']);
  await shareScreen(grace);
  await ada
    .getByRole('button', { name: /^Grace: / })
    .first()
    .click();
  await ada.getByRole('button', { name: 'Turn off their shared screen' }).click();
  await expect(grace.getByText('A moderator turned your video off.')).toBeVisible();
  await expect(ada.getByText('Live', { exact: true })).toHaveCount(0);
  await ada.keyboard.press('Escape');
  await shareScreen(grace);
  await expect(room(ada).getByRole('button', { name: 'Watch Grace' })).toBeVisible();
});

test('a share survives a lost connection on either side', async ({ browser }) => {
  test.setTimeout(150_000);
  const {
    pages: [ada, grace],
  } = await inLounge(browser, ['Ada', 'Grace']);
  await shareScreen(ada);
  await room(grace).getByRole('button', { name: 'Watch Ada' }).click();
  await expect.poll(() => framesDrawn(picture(grace)), { timeout: 20_000 }).toBeGreaterThan(5);
  for (const page of [ada, grace]) {
    await page.context().setOffline(true);
    await expect(callBar(page)).toContainText('Reconnecting', { timeout: 30_000 });
    await page.context().setOffline(false);
    await expect(callBar(page)).toContainText('In a call', { timeout: 40_000 });
    await expect(picture(grace)).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => framesDrawn(picture(grace)), { timeout: 20_000 }).toBeGreaterThan(5);
  }
});

test('a blocked or missing camera is explained where the person is looking', async ({
  browser,
}) => {
  const {
    pages: [ada],
  } = await inLounge(browser, ['Ada', 'Grace']);
  const refuse = (name: string) =>
    ada.evaluate((error) => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', error));
    }, name);
  await refuse('NotAllowedError');
  await room(ada).getByRole('button', { name: 'Turn camera on' }).click();
  const dialog = ada.getByRole('dialog', { name: 'Turn on your camera' });
  await expect(dialog.getByRole('alert')).toContainText('blocked');
  await expect(dialog.getByRole('button', { name: 'Turn on' })).toBeDisabled();
  await refuse('NotFoundError');
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(dialog.getByRole('alert')).toContainText(/no camera/i);
});
