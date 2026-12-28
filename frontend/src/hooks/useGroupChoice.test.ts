import { describe, expect, it } from 'vitest';
import type { Me } from '../lib/types';
import { chosenGroup } from './useGroupChoice';

const groups = [{ id: 4, name: 'Wohnung' }, { id: 7, name: 'Hütte' }] as Me['groups'];

describe('the household a key is for', () => {
  it('is the one picked, or the first', () => {
    expect(chosenGroup(groups, 7)).toBe(7);
    expect(chosenGroup(groups, null)).toBe(4);
  });

  it('is never one the person is not in', () => {
    expect(chosenGroup(groups, 9)).toBe(4);
    expect(chosenGroup([], 7)).toBe(0);
  });
});
