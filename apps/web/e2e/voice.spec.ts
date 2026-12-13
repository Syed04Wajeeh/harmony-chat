import { expect, test } from '@playwright/test';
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

test.afterEach(closeAll);
test.use({ launchOptions: FAKE_MICROPHONE });

/** Below this, nothing but rounding is left of the fake voice. */
const SILENCE = 0.005;

test.describe('with a media server', () => {
  test.skip(!voiceInstalled, 'Needs E2E_LIVEKIT_URL (docs/voice.md)');
  test.beforeEach(() => setVoice(true));

  test('one click joins, two people hear each other, and the call stays while browsing', async ({
    browser,
  }) => {
    const { guildId, logins, text } = await createWorld(['Ada', 'Grace']);
    const ada = await openAs(browser, logins[0] ?? '', `/channels/${guildId}/${text.id}`);
    const grace = await openAs(browser, logins[1] ?? '', `/channels/${guildId}/${text.id}`);

    await ada.getByRole('link', { name: 'lounge' }).click();
    await expect(callBar(ada)).toContainText('In a call');
    await expect(occupants(grace, 'lounge')).toHaveText(['Ada']);
    await expect(ada.getByText('You are the only one here for now.')).toBeVisible();

    await grace.getByRole('link', { name: 'lounge' }).click();
    await expect(occupants(ada, 'lounge')).toHaveText(['Ada', 'Grace']);
    await expect(callBar(grace)).toContainText('In a call');
    await expect.poll(() => loudest(ada), { timeout: 20_000 }).toBeGreaterThan(0.05);
    await expect.poll(() => loudest(grace), { timeout: 20_000 }).toBeGreaterThan(0.05);
    await expect(grace.locator('.voice-tile .voice-ring[data-speaking]').first()).toBeVisible();

    await ada.getByRole('link', { name: 'general' }).click();
    await expect(ada.getByRole('textbox', { name: /^Message #/ })).toBeVisible();
    await callBar(ada).getByRole('button', { name: 'Mute', exact: true }).click();
    await expect(grace.getByRole('button', { name: 'Ada: Muted' }).first()).toBeVisible();
    await expect.poll(() => loudest(grace), { timeout: 20_000 }).toBeLessThan(SILENCE);
    expect(await loudest(ada), 'a muted person still hears').toBeGreaterThan(0.05);

    await callBar(ada).getByRole('button', { name: 'Deafen' }).click();
    await expect(grace.getByRole('button', { name: 'Ada: Deafened' }).first()).toBeVisible();
    expect(await loudest(ada, 1500)).toBeLessThan(SILENCE);
    await callBar(ada).getByRole('button', { name: 'Unmute' }).click();
    await expect(grace.getByRole('button', { name: 'Ada: Muted' })).toHaveCount(0);
    await expect.poll(() => loudest(grace), { timeout: 20_000 }).toBeGreaterThan(0.05);

    await callBar(ada).getByRole('button', { name: 'Leave call' }).click();
    await expect(callBar(ada)).toHaveCount(0);
    await expect(occupants(grace, 'lounge')).toHaveText(['Grace']);
  });

  test('another channel switches the call, another device takes it over', async ({ browser }) => {
    const { guildId, logins, text } = await createWorld(['Ada']);
    const path = `/channels/${guildId}/${text.id}`;
    const laptop = await openAs(browser, logins[0] ?? '', path);
    await laptop.getByRole('link', { name: 'lounge' }).click();
    await expect(occupants(laptop, 'lounge')).toHaveText(['Ada']);

    await laptop.getByRole('link', { name: 'games' }).click();
    await expect(occupants(laptop, 'games')).toHaveText(['Ada']);
    await expect(occupants(laptop, 'lounge')).toHaveCount(0);
    await expect(callBar(laptop).getByRole('link', { name: 'games' })).toBeVisible();

    const phone = await openAs(browser, logins[0] ?? '', path);
    await phone.getByRole('link', { name: 'games' }).click();
    await expect(callBar(phone)).toContainText('In a call');
    await expect(callBar(laptop)).toContainText('You joined from another device');
    await expect(occupants(phone, 'games')).toHaveText(['Ada']);

    await callBar(laptop).getByRole('button', { name: 'Use this device' }).click();
    await expect(callBar(laptop)).toContainText('In a call');
    await expect(callBar(phone)).toContainText('You joined from another device');
    await callBar(phone).getByRole('button', { name: 'Close' }).click();
    await expect(callBar(phone)).toHaveCount(0);
  });

  test('moderators mute, move and take people out; everyone sets their own volume', async ({
    browser,
  }) => {
    const { guildId, logins, text } = await createWorld(['Ada', 'Grace']);
    const path = `/channels/${guildId}/${text.id}`;
    const ada = await openAs(browser, logins[0] ?? '', path);
    const grace = await openAs(browser, logins[1] ?? '', path);
    for (const page of [ada, grace]) {
      await page.getByRole('link', { name: 'lounge' }).click();
      await expect(callBar(page)).toContainText('In a call');
    }
    await expect.poll(() => loudest(ada), { timeout: 20_000 }).toBeGreaterThan(0.05);

    const graceInList = ada.getByRole('button', { name: /^Grace: / }).first();
    await graceInList.click();
    await ada.getByRole('switch', { name: 'Mute for me' }).click();
    expect(await loudest(ada, 1500)).toBeLessThan(SILENCE);
    await ada.getByRole('switch', { name: 'Mute for me' }).click();
    await ada.getByRole('slider', { name: 'Volume' }).fill('40');
    const volumes = () =>
      ada.evaluate(() => [...document.querySelectorAll('audio')].map((audio) => audio.volume));
    expect(await volumes()).toEqual([0.4]);

    await ada.getByRole('switch', { name: 'Mute for everyone' }).click();
    await expect(
      grace.getByRole('group', { name: 'Grace: Muted by a moderator' }).first(),
    ).toBeVisible();
    await expect(callBar(grace).getByRole('button', { name: 'Unmute' })).toBeDisabled();
    await expect.poll(() => loudest(ada), { timeout: 20_000 }).toBeLessThan(SILENCE);
    await ada.getByRole('switch', { name: 'Mute for everyone' }).click();
    await expect(callBar(grace).getByRole('button', { name: 'Mute', exact: true })).toBeEnabled();
    await expect.poll(() => loudest(ada), { timeout: 20_000 }).toBeGreaterThan(0.05);

    await ada.getByLabel('Move to').selectOption({ label: 'games' });
    await expect(occupants(grace, 'games')).toHaveText(['Grace']);
    await expect(grace.getByText('A moderator moved you to games.')).toBeVisible();

    await ada
      .getByRole('button', { name: /^Grace: / })
      .first()
      .click();
    await ada.getByRole('button', { name: 'Take out of the call' }).click();
    await expect(callBar(grace)).toContainText('A moderator took you out of the call.');
    await expect(occupants(ada, 'games')).toHaveCount(0);

    await callBar(grace).getByRole('button', { name: 'Join again' }).click();
    await expect(callBar(grace)).toContainText('In a call');
  });

  test('push to talk sends sound only while the key is held', async ({ browser }) => {
    const { guildId, logins, text } = await createWorld(['Ada', 'Grace']);
    const ada = await openAs(browser, logins[0] ?? '', '/settings/user/voice');
    await ada.getByText('Only while I hold a key').click();
    await ada.getByRole('button', { name: /^Key to hold/ }).click();
    await ada.keyboard.press('F8');
    await expect(ada.getByRole('button', { name: 'Key to hold: F8. Change it' })).toBeVisible();

    await ada.goto(`/channels/${guildId}/${text.id}`);
    const grace = await openAs(browser, logins[1] ?? '', `/channels/${guildId}/${text.id}`);
    for (const page of [ada, grace]) {
      await page.getByRole('link', { name: 'lounge' }).click();
      await expect(callBar(page)).toContainText('In a call');
    }
    await expect(grace.locator('audio')).toHaveCount(1);
    await expect.poll(() => loudest(grace), { timeout: 20_000 }).toBeLessThan(SILENCE);
    await ada.keyboard.down('F8');
    await expect(callBar(ada).getByRole('button', { name: 'The others hear you' })).toBeVisible();
    expect(await loudest(grace)).toBeGreaterThan(0.05);
    await ada.keyboard.up('F8');
    await ada.waitForTimeout(500);
    expect(await loudest(grace)).toBeLessThan(SILENCE);

    const button = await callBar(ada)
      .getByRole('button', { name: /Hold to talk/ })
      .boundingBox();
    if (!button) throw new Error('No button to hold');
    await ada.mouse.move(button.x + 20, button.y + 20);
    await ada.mouse.down();
    expect(await loudest(grace)).toBeGreaterThan(0.05);
    await ada.mouse.up();
  });

  test('a blocked microphone is explained and does not stop anyone from listening', async ({
    browser,
  }) => {
    const { guildId, logins, text } = await createWorld(['Ada', 'Grace']);
    const ada = await openAs(browser, logins[0] ?? '', `/channels/${guildId}/${text.id}`);
    const grace = await openAs(browser, logins[1] ?? '', `/channels/${guildId}/${text.id}`);
    await ada.evaluate(() => {
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      let asked = 0;
      navigator.mediaDevices.getUserMedia = (constraints) =>
        asked++ === 0
          ? Promise.reject(new DOMException('Permission denied', 'NotAllowedError'))
          : real(constraints);
    });
    for (const page of [ada, grace]) {
      await page.getByRole('link', { name: 'lounge' }).click();
      await expect(callBar(page)).toContainText('In a call');
    }
    await expect(callBar(ada)).toContainText('Your microphone is blocked.');
    await expect(grace.getByRole('button', { name: 'Ada: Muted' }).first()).toBeVisible();
    await expect.poll(() => loudest(ada), { timeout: 20_000 }).toBeGreaterThan(0.05);
    await callBar(ada).getByRole('button', { name: 'Try again' }).click();
    await expect.poll(() => loudest(grace), { timeout: 20_000 }).toBeGreaterThan(0.05);
    await expect(callBar(ada)).not.toContainText('blocked');
  });

  test('a lost connection comes back by itself', async ({ browser }) => {
    const { guildId, logins, text } = await createWorld(['Ada', 'Grace']);
    const ada = await openAs(browser, logins[0] ?? '', `/channels/${guildId}/${text.id}`);
    const grace = await openAs(browser, logins[1] ?? '', `/channels/${guildId}/${text.id}`);
    for (const page of [ada, grace]) {
      await page.getByRole('link', { name: 'lounge' }).click();
      await expect(callBar(page)).toContainText('In a call');
    }
    await ada.context().setOffline(true);
    await expect(callBar(ada)).toContainText('Reconnecting', { timeout: 30_000 });
    await ada.context().setOffline(false);
    await expect(callBar(ada)).toContainText('In a call', { timeout: 40_000 });
    await expect.poll(() => loudest(grace), { timeout: 20_000 }).toBeGreaterThan(0.05);
    await expect(occupants(grace, 'lounge')).toHaveCount(2);
  });

  test('the microphone test records, plays back and names the devices', async ({ browser }) => {
    const { logins } = await createWorld(['Ada']);
    const page = await openAs(browser, logins[0] ?? '', '/settings/user/voice');
    await page.getByRole('button', { name: 'Test microphone' }).click();
    await expect(page.getByText(/Speak now/)).toBeVisible();
    await expect(page.locator('.voice-meter [data-lit]').first()).toBeVisible();
    await expect(page.getByText('This is how you sound.')).toBeVisible();
    await expect(page.getByText('Your microphone works.')).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByLabel('Microphone', { exact: true }).getByRole('option'),
    ).not.toHaveCount(1);
  });

  test('an admin turns voice off: calls end and every trace of it disappears at once', async ({
    browser,
  }) => {
    const { guildId, logins, text, lounge } = await createWorld(['Ada']);
    const ada = await openAs(browser, logins[0] ?? '', `/channels/${guildId}/${text.id}`);
    await ada.getByRole('link', { name: 'lounge' }).click();
    await expect(callBar(ada)).toContainText('In a call');

    const admin = await openAs(browser, 'dev@example.com', '/settings/user/voice-channels');
    await expect(admin.getByText(/The voice server is running/)).toBeVisible();
    await admin.getByRole('switch', { name: 'Voice channels' }).click();
    await admin.getByRole('button', { name: 'Turn voice off' }).click();
    await expect(admin.getByText(/Voice is off/)).toBeVisible();

    await expect(ada.getByText('Voice was turned off for everyone.')).toBeVisible();
    await expect(callBar(ada)).toHaveCount(0);
    await expect(ada.getByText('Voice channels')).toHaveCount(0);
    await expect(ada.getByRole('link', { name: 'lounge' })).toHaveCount(0);
    expect(new URL(ada.url()).pathname, 'left the voice channel').not.toContain(lounge.id);

    await admin.getByRole('switch', { name: 'Voice channels' }).click();
    await expect(ada.getByRole('link', { name: 'lounge' })).toBeVisible();
  });
});

test('without voice there is no trace of it and none of its code is loaded', async ({
  browser,
}) => {
  // Where it is installed, switched off has to look the same as not there.
  await setVoice(false);
  try {
    const login = `quiet-${Date.now().toString(36)}@example.com`;
    const page = await openAs(browser, login, 'about:blank');
    const loaded: string[] = [];
    page.on('request', (request) => loaded.push(new URL(request.url()).pathname));
    await page.goto('/');
    await expect(page.getByRole('textbox', { name: /^Message #/ })).toBeVisible();
    await expect(page.getByText(/voice/i)).toHaveCount(0);
    await page.goto('/settings/user/voice');
    await expect(page).toHaveURL(/\/settings\/user\/(?!voice)/);
    await expect(page.getByRole('navigation', { name: /User settings/ })).toBeVisible();
    await expect(page.getByText(/voice/i)).toHaveCount(0);
    expect(loaded.filter((path) => /livekit|\/src\/voice\/ui|voice\.css/.test(path))).toEqual([]);
  } finally {
    await setVoice(true).catch(() => undefined);
  }
});
