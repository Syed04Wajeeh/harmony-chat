import { PanelView } from '@harmony/shared';
import { expect, it } from 'vitest';
import { START_LANGUAGES, startKind, startSample, testPanel, type BotStart } from './botStart.js';

const start: BotStart = {
  origin: 'https://chat.example.com',
  channelId: '12',
  token: 'hb_1_secret',
  kind: 'panel',
};

it('publishes a test panel the server accepts', () => {
  expect(PanelView.safeParse(testPanel('Home server', new Date())).success).toBe(true);
});

it('puts the key in what people run, never in what they paste into an assistant', () => {
  for (const kind of ['panel', 'message'] as const) {
    for (const language of START_LANGUAGES) {
      const sample = startSample(language, { ...start, kind });
      expect(sample.includes(start.token)).toBe(language !== 'ai');
      expect(sample).toContain('https://chat.example.com/api/channels/12/');
      expect(sample.includes('/panels/')).toBe(kind === 'panel');
    }
  }
});

it('offers only what the bot may do in that channel', () => {
  expect(startKind(['panels.write', 'messages.write'], false)).toBe('panel');
  expect(startKind(['messages.write'], false)).toBe('message');
  expect(startKind(['messages.write'], true)).toBeNull();
  expect(startKind(['messages.read'], false)).toBeNull();
});
