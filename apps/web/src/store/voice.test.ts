import type { VoiceMember, VoiceRoom } from '@harmony/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client.js';
import { IDLE_CALL, membersIn, refreshVoice, routeVoiceFrame, useVoice } from './voice.js';

const member = (userId: string): VoiceMember => ({
  userId,
  muted: false,
  deafened: false,
  canSpeak: true,
  mutedByModerator: false,
  camera: false,
  screen: false,
  watching: [],
  joinedAt: '2026-12-01T10:00:00.000Z',
});
const room = (channelId: string, rev: number, ...users: string[]): VoiceRoom => ({
  channelId,
  rev,
  members: users.map(member),
});
const inside = (channelId: string) =>
  membersIn(useVoice.getState(), channelId).map((m) => m.userId);

beforeEach(() => {
  useVoice.setState({ ...IDLE_CALL, enabled: false, known: false, rooms: {}, rev: 0 });
});

describe('who is in a voice channel', () => {
  const info = {
    enabled: true,
    maxPerChannel: 10,
    camera: true,
    screen: true,
    maxQuality: '1080' as const,
  };

  it('ignores an update that is older than what is shown', () => {
    const { receiveInfo, receive } = useVoice.getState();
    receiveInfo({ ...info, rev: 5, rooms: [room('1', 5, 'ada')] });
    receive({ type: 'voice.members', ...room('1', 7, 'ada', 'grace') });
    receive({ type: 'voice.members', ...room('1', 6, 'ada') });
    expect(inside('1')).toEqual(['ada', 'grace']);
    receive({ type: 'voice.members', ...room('2', 4, 'linus') });
    expect(inside('2')).toEqual([]);
  });

  it('keeps an update that arrived while the full list was on its way', () => {
    const { receiveInfo, receive } = useVoice.getState();
    receive({ type: 'voice.members', ...room('1', 9, 'grace') });
    receiveInfo({ ...info, rev: 8, rooms: [room('1', 8, 'ada'), room('2', 8, 'linus')] });
    expect(inside('1')).toEqual(['grace']);
    expect(inside('2')).toEqual(['linus']);
    receiveInfo({ ...info, rev: 12, rooms: [] });
    expect(inside('1')).toEqual([]);
  });

  it('forgets everything when voice is switched off', () => {
    const { receiveInfo, receive } = useVoice.getState();
    receiveInfo({ ...info, rev: 5, rooms: [room('1', 5, 'ada')] });
    receive({ ...info, type: 'voice.status', enabled: false });
    expect(useVoice.getState()).toMatchObject({ enabled: false, rooms: {} });
  });
});

it('asks once when several things call for a fresh list, and stays off when refused', async () => {
  vi.useFakeTimers();
  const voice = vi.spyOn(api, 'voice').mockRejectedValue(new Error('offline'));
  routeVoiceFrame({ type: 'hello' } as Parameters<typeof routeVoiceFrame>[0]);
  refreshVoice(100);
  await vi.advanceTimersByTimeAsync(200);
  expect(voice).toHaveBeenCalledTimes(1);
  expect(useVoice.getState().enabled).toBe(false);
  vi.useRealTimers();
});
