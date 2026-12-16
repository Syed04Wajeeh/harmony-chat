import { writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ChannelSummary, VideoQuality, VoiceInfo } from '@harmony/shared';
import {
  expect,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from '@playwright/test';
import { ADMIN_LOGIN, DevApi } from './dev-api.js';

export const baseURL = process.env['E2E_BASE_URL'] ?? 'http://localhost:15173';
export const voiceInstalled = process.env['E2E_LIVEKIT_URL'] !== undefined;

/**
 * Ten seconds of something the noise filter and the speaker detection take for a voice: a hum with
 * overtones that swells four times a second. Chromium's built-in beep is too short for both.
 */
function speechFile(): string {
  const rate = 48_000;
  const samples = Buffer.alloc(rate * 10 * 2);
  for (let i = 0; i < samples.length / 2; i++) {
    const t = i / rate;
    const pitch = 140 + 25 * Math.sin(2 * Math.PI * 0.7 * t);
    const voice = [1, 2, 3, 5, 8].reduce(
      (sum, overtone) => sum + Math.sin(2 * Math.PI * pitch * overtone * t) / overtone,
      0,
    );
    const swell = 0.25 + 0.75 * Math.abs(Math.sin(2 * Math.PI * 2 * t));
    samples.writeInt16LE(Math.round(voice * swell * 0.2 * 32_767), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples.length, 40);
  const file = path.join(os.tmpdir(), 'harmony-e2e-speech.wav');
  writeFileSync(file, Buffer.concat([header, samples]));
  return file;
}

/** Chromium then plays the file into the "microphone" over and over and asks nobody. */
export const FAKE_MICROPHONE = {
  args: [
    `--use-file-for-fake-audio-capture=${speechFile()}`,
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
  ],
};

export const admin = new DevApi(baseURL, ADMIN_LOGIN);

export interface VoiceWorld {
  guildId: string;
  owner: DevApi;
  /** Logins of the owner and the others, in order. */
  logins: string[];
  text: ChannelSummary;
  lounge: ChannelSummary;
  games: ChannelSummary;
}

/** A server of its own with two voice channels and the given people in it, the first as owner. */
export async function createWorld(names: readonly string[]): Promise<VoiceWorld> {
  const stamp = Date.now().toString(36);
  // Development sign-in makes the display name from the login.
  const logins = names.map((name) => `${name.toLowerCase()}@example.com`);
  const people = logins.map((login) => new DevApi(baseURL, login));
  const [owner] = people;
  if (!owner) throw new Error('Someone has to own the server');
  const guild = await owner.createGuild(`Voice ${stamp}`);
  const create = (name: string, kind: 'text' | 'voice') =>
    owner.request<ChannelSummary>('POST', `/api/guilds/${guild.id}/channels`, { name, kind });
  const lounge = await create('lounge', 'voice');
  const games = await create('games', 'voice');
  const text = (await owner.channels()).find(
    (channel) => channel.guildId === guild.id && channel.kind === 'text',
  );
  if (!text) throw new Error('A new server starts with a text channel');
  for (const person of people.slice(1)) {
    const invite = await owner.createInvite(guild.id);
    await person.acceptInvite(invite.code);
  }
  return { guildId: guild.id, owner, logins, text, lounge, games };
}

const open: BrowserContext[] = [];

/** A call goes on as long as its page is open, so every test has to hang up. */
export async function closeAll(): Promise<void> {
  await Promise.all(open.splice(0).map((context) => context.close()));
}

export async function openAs(
  browser: Browser,
  login: string,
  url: string,
  options: BrowserContextOptions = {},
): Promise<Page> {
  const context = await browser.newContext({ baseURL, permissions: ['microphone'], ...options });
  open.push(context);
  await context.addCookies([{ name: 'dev_login', value: login, url: baseURL }]);
  const page = await context.newPage();
  await watchConnections(page);
  await page.goto(url);
  return page;
}

/** The loudest moment of everything this page plays within the time, from 0 to 1. */
export const loudest = (page: Page, ms = 2600): Promise<number> =>
  page.evaluate(async (duration) => {
    const context = new AudioContext();
    const analysers = [...document.querySelectorAll('audio')]
      .filter((element) => !element.muted && element.srcObject instanceof MediaStream)
      .map((element) => {
        const analyser = context.createAnalyser();
        context.createMediaStreamSource(element.srcObject as MediaStream).connect(analyser);
        return analyser;
      });
    let max = 0;
    const until = Date.now() + duration;
    while (Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      for (const analyser of analysers) {
        const samples = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(samples);
        max = Math.max(max, ...samples.map(Math.abs));
      }
    }
    await context.close();
    return max;
  }, ms);

export const occupants = (page: Page, channel: string) =>
  page.getByRole('list', { name: `In ${channel}`, exact: true }).locator('.channel-name');

export const callBar = (page: Page) => page.getByRole('region', { name: 'Voice call' });

export async function setVoice(enabled: boolean): Promise<void> {
  if (voiceInstalled) await admin.request('PATCH', '/api/admin/voice', { enabled });
  await expect
    .poll(async () => (await admin.request<VoiceInfo>('GET', '/api/voice')).enabled)
    .toBe(enabled && voiceInstalled);
}

/**
 * A moving test card as the camera and as the shared window; the browser's own questions and its
 * picker answer themselves.
 */
export const FAKE_CAMERA = {
  args: [
    ...FAKE_MICROPHONE.args.filter((arg) => arg !== '--use-fake-device-for-media-stream'),
    '--use-fake-device-for-media-stream=display-media-type=window,fps=30',
  ],
};

declare global {
  interface Window {
    connections?: RTCPeerConnection[];
  }
}

/** Keeps every connection the page opens, so a test can ask what really goes over the wire. */
export async function watchConnections(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const connections: RTCPeerConnection[] = (window.connections = []);
    window.RTCPeerConnection = class extends RTCPeerConnection {
      constructor(config?: RTCConfiguration) {
        super(config);
        connections.push(this);
      }
    };
  });
}

/** Video bytes this page received, and sent, up to now. */
export const videoBytes = (page: Page): Promise<{ received: number; sent: number }> =>
  page.evaluate(async () => {
    const total = { received: 0, sent: 0 };
    for (const connection of window.connections ?? []) {
      if (connection.connectionState === 'closed') continue;
      for (const report of (await connection.getStats()).values() as Iterable<
        Record<string, unknown>
      >) {
        if (report['kind'] !== 'video') continue;
        if (report['type'] === 'inbound-rtp') total.received += Number(report['bytesReceived']);
        if (report['type'] === 'outbound-rtp') total.sent += Number(report['bytesSent']);
      }
    }
    return total;
  });

/** How many video bytes go each way during the next moments. */
export async function videoFlow(page: Page, ms = 2000) {
  const before = await videoBytes(page);
  await page.waitForTimeout(ms);
  const after = await videoBytes(page);
  return { received: after.received - before.received, sent: after.sent - before.sent };
}

/** Pictures really drawn in an element within a moment: 0 for a black or frozen one. */
export const framesDrawn = (video: Locator, ms = 1000): Promise<number> =>
  video.evaluate(async (element: HTMLVideoElement, duration) => {
    const before = element.getVideoPlaybackQuality().totalVideoFrames;
    await new Promise((resolve) => setTimeout(resolve, duration));
    return element.getVideoPlaybackQuality().totalVideoFrames - before;
  }, ms);

export const setVideo = (settings: {
  camera?: boolean;
  screen?: boolean;
  maxQuality?: VideoQuality;
}): Promise<unknown> => admin.request('PATCH', '/api/admin/voice', settings);

/** Joins the channel as everyone does, by clicking it. */
export async function joinVoice(page: Page, channel = 'lounge'): Promise<void> {
  await page.getByRole('link', { name: channel, exact: true }).click();
  await expect(callBar(page)).toContainText('In a call');
}

export const room = (page: Page) => page.getByRole('region', { name: /^Voice channel / });

export async function shareScreen(page: Page): Promise<void> {
  await room(page).getByRole('button', { name: 'Share your screen' }).click();
  await page.getByRole('button', { name: 'Choose what to share' }).click();
  await expect(room(page).getByRole('button', { name: 'Stop sharing your screen' })).toBeVisible();
}

export async function turnCameraOn(page: Page): Promise<void> {
  await room(page).getByRole('button', { name: 'Turn camera on' }).click();
  const dialog = page.getByRole('dialog', { name: 'Turn on your camera' });
  await dialog.getByRole('button', { name: 'Turn on' }).click();
  await expect(room(page).getByRole('button', { name: 'Turn camera off' })).toBeVisible();
}
