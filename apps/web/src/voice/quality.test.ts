import { VIDEO_QUALITIES } from '@harmony/shared';
import { expect, it } from 'vitest';
import { allowedQualities, clampQuality, screenEncoding } from './quality.js';

it('never goes above what the admin allows, and keeps a lower choice', () => {
  expect(allowedQualities('1080')).toEqual(['720', '1080']);
  expect(clampQuality('1440', '1080')).toBe('1080');
  expect(clampQuality('720', '1440')).toBe('720');
});

it('keeps letters sharp for text and movement fluid for video', () => {
  for (const quality of VIDEO_QUALITIES) {
    expect(screenEncoding('text', quality)).toMatchObject({
      hint: 'detail',
      prefer: 'maintain-resolution',
      fps: 30,
    });
    expect(screenEncoding('motion', quality).prefer).toBe('maintain-framerate');
  }
  expect(screenEncoding('motion', '1440')).toMatchObject({ height: 1080, fps: 60 });
});
