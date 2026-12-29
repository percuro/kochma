import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LAST_PLACE_KEY, placeOf, readLastPlace, writeLastPlace } from './storage';

describe('where the app was used last', () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) });
  });

  it('knows the four places, also from a page below them', () => {
    expect(placeOf('/g/3/shopping')).toBe('shopping');
    expect(placeOf('/g/3/recipes/12/cook')).toBe('recipes');
    expect(placeOf('/g/3/more')).toBeNull();
    expect(placeOf('/profile')).toBeNull();
  });

  it('starts with the plan, and with what is kept only when it is a place', () => {
    expect(readLastPlace()).toBe('plan');
    writeLastPlace('shopping');
    expect(readLastPlace()).toBe('shopping');
    kept.set(LAST_PLACE_KEY, '//elsewhere');
    expect(readLastPlace()).toBe('plan');
  });
});
