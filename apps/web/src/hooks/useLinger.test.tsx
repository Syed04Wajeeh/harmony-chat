import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useLinger } from './useLinger.js';

const start: { value: string | null } = { value: 'a' };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test('a cleared value stays for the closing animation and then goes', () => {
  const { result, rerender } = renderHook(({ value }) => useLinger(value), { initialProps: start });
  rerender({ value: null });
  expect(result.current).toBe('a');
  act(() => void vi.advanceTimersByTime(300));
  expect(result.current).toBeNull();
});

test('a value set again while closing is kept', () => {
  const { result, rerender } = renderHook(({ value }) => useLinger(value), { initialProps: start });
  rerender({ value: null });
  rerender({ value: 'b' });
  act(() => void vi.advanceTimersByTime(300));
  expect(result.current).toBe('b');
});
