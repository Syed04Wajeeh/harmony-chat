import { describe, expect, it } from 'vitest';
import { PLAIN_LOOK, readLook } from '@harmony/shared';

describe('readLook', () => {
  it('is null when nothing is worn', () => {
    expect(readLook(undefined)).toBeNull();
    expect(readLook(null)).toBeNull();
    expect(readLook({})).toBeNull();
    expect(readLook(PLAIN_LOOK)).toBeNull();
  });

  it('fills in what is missing and drops what is not in the catalog', () => {
    expect(readLook({ decoration: 'crown', border: 'retired', nameColors: [1, 2, 3] })).toEqual({
      ...PLAIN_LOOK,
      decoration: 'crown',
    });
    expect(readLook({ decoration: 'retired' })).toBeNull();
  });
});
