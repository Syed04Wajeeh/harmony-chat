import { devices, expect, test } from '@playwright/test';
import {
  callBar,
  closeAll,
  createWorld,
  FAKE_CAMERA,
  framesDrawn,
  joinVoice,
  openAs,
  room,
  setVideo,
  setVoice,
  shareScreen,
  turnCameraOn,
  voiceInstalled,
} from './support/voice.js';

test.skip(!voiceInstalled, 'Needs E2E_LIVEKIT_URL (docs/voice.md)');
test.afterEach(closeAll);
test.use({ launchOptions: FAKE_CAMERA });

const PHONE = { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } };
const LAPTOP = {
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  isMobile: false,
  hasTouch: false,
};

test('a phone watches a shared screen and shows its camera, but cannot share', async ({
  browser,
}) => {
  await setVoice(true);
  await setVideo({ camera: true, screen: true });
  const { guildId, logins, text } = await createWorld(['Ada', 'Grace']);
  const path = `/channels/${guildId}/${text.id}`;
  const grace = await openAs(browser, logins[1] ?? '', path, LAPTOP);
  await joinVoice(grace);
  await shareScreen(grace);

  const ada = await openAs(browser, logins[0] ?? '', 'about:blank', PHONE);
  // Phone browsers have no such function; Chromium on this computer does.
  await ada.addInitScript(() => {
    delete (MediaDevices.prototype as Partial<MediaDevices>).getDisplayMedia;
  });
  await ada.goto(path);
  await ada.getByRole('button', { name: 'Open navigation' }).tap();
  await expect(ada.getByText('Live', { exact: true })).toBeVisible();
  await ada.getByRole('link', { name: 'lounge' }).tap();
  await expect(room(ada).getByRole('button', { name: 'Leave', exact: true })).toBeInViewport();
  await expect(room(ada).getByRole('button', { name: /share your screen/i })).toHaveCount(0);

  await room(ada).getByRole('button', { name: 'Watch Grace' }).tap();
  const picture = room(ada).locator('.voice-tile-place[data-large] video');
  await expect.poll(() => framesDrawn(picture), { timeout: 20_000 }).toBeGreaterThan(5);
  await turnCameraOn(ada);
  await expect(room(grace).locator('.voice-tile-video video').last()).toBeVisible();
  for (const button of await room(ada).getByRole('button').all()) {
    if (!(await button.isVisible())) continue;
    const box = await button.boundingBox();
    const right = (box?.x ?? 0) + (box?.width ?? 0);
    expect(right, (await button.getAttribute('aria-label')) ?? '').toBeLessThanOrEqual(390);
  }
  expect(await ada.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  // The buttons on the picture rest after a moment; a tap brings them back.
  await picture.tap();
  await room(ada).getByRole('button', { name: 'Full screen' }).tap();
  await expect.poll(async () => (await picture.boundingBox())?.width).toBe(390);
  await picture.tap();
  await room(ada).getByRole('button', { name: 'Leave full screen' }).tap();

  await ada.getByRole('button', { name: 'Open navigation' }).tap();
  await ada.getByRole('link', { name: 'general' }).tap();
  const small = callBar(ada).locator('video');
  await expect(small).toBeInViewport();
  await expect.poll(() => framesDrawn(small), { timeout: 20_000 }).toBeGreaterThan(5);
  await callBar(ada).getByRole('button', { name: 'Turn camera off' }).tap();
  await callBar(ada).getByRole('button', { name: 'Stop watching Grace' }).tap();
  await expect(small).toHaveCount(0);
  await expect(callBar(ada).getByRole('button', { name: 'Watch Grace' })).toBeVisible();
});

test('the settings of a phone explain why it cannot share its screen', async ({ browser }) => {
  await setVoice(true);
  const { logins } = await createWorld(['Ada']);
  const ada = await openAs(browser, logins[0] ?? '', 'about:blank', PHONE);
  await ada.addInitScript(() => {
    delete (MediaDevices.prototype as Partial<MediaDevices>).getDisplayMedia;
  });
  await ada.goto('/settings/user/voice');
  await expect(ada.getByText(/cannot share|can't share/i)).toBeVisible();
});
