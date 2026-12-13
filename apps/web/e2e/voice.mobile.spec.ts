import { devices, expect, test } from '@playwright/test';
import {
  callBar,
  closeAll,
  createWorld,
  FAKE_MICROPHONE,
  loudest,
  occupants,
  openAs,
  setVoice,
  voiceInstalled,
} from './support/voice.js';

test.skip(!voiceInstalled, 'Needs E2E_LIVEKIT_URL (docs/voice.md)');
test.afterEach(closeAll);
test.use({ launchOptions: FAKE_MICROPHONE });

const PHONE = {
  ...devices['Pixel 7'],
  viewport: { width: 390, height: 844 },
};

const LAPTOP = {
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  isMobile: false,
  hasTouch: false,
};

test('joining, talking and leaving on a phone', async ({ browser }) => {
  await setVoice(true);
  const { guildId, logins, text } = await createWorld(['Ada', 'Grace']);
  const ada = await openAs(browser, logins[0] ?? '', `/channels/${guildId}/${text.id}`, PHONE);
  const grace = await openAs(browser, logins[1] ?? '', `/channels/${guildId}/${text.id}`, LAPTOP);
  await grace.getByRole('link', { name: 'lounge' }).click();
  await expect(callBar(grace)).toContainText('In a call');

  await ada.getByRole('button', { name: 'Open navigation' }).tap();
  await expect(occupants(ada, 'lounge')).toHaveText(['Grace']);
  await ada.getByRole('link', { name: 'lounge' }).tap();
  const leave = ada.getByRole('button', { name: 'Leave', exact: true });
  await expect(leave).toBeInViewport();
  await expect(callBar(ada), 'the channel has its own controls').toHaveCount(0);
  await expect.poll(() => loudest(ada), { timeout: 20_000 }).toBeGreaterThan(0.05);
  await expect.poll(() => loudest(grace), { timeout: 20_000 }).toBeGreaterThan(0.05);

  await ada
    .getByRole('main')
    .getByRole('button', { name: /^Grace: / })
    .tap();
  await expect(ada.getByRole('dialog', { name: 'Grace' })).toBeVisible();
  await ada.getByRole('switch', { name: 'Mute for me' }).tap();
  await ada.getByRole('button', { name: 'Close' }).tap();

  await ada.getByRole('button', { name: 'Open navigation' }).tap();
  await ada.getByRole('link', { name: 'general' }).tap();
  await expect(callBar(ada)).toBeInViewport();
  for (const name of ['Mute', 'Deafen', 'Leave call']) {
    const box = await callBar(ada).getByRole('button', { name, exact: true }).boundingBox();
    expect(Math.min(box?.width ?? 0, box?.height ?? 0), name).toBeGreaterThanOrEqual(44);
  }
  await callBar(ada).getByRole('button', { name: 'Mute', exact: true }).tap();
  await expect(grace.getByRole('button', { name: 'Ada: Muted' }).first()).toBeVisible();
  await callBar(ada).getByRole('button', { name: 'Leave call' }).tap();
  await expect(callBar(ada)).toHaveCount(0);
  await expect(occupants(grace, 'lounge')).toHaveText(['Grace']);
});
