import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { CACHE_KEY, isKept, restoreCache } from './offline-cache';

const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('restoreCache', () => {
  it('shows the last known account at once, but loads it again on first use', () => {
    // Saved a moment ago: younger than any staleTime
    const me = { id: 7, username: 'kim', email: null };
    store.set(CACHE_KEY, JSON.stringify({ v: 2, queries: [{ key: ['me'], data: me, updatedAt: Date.now() }] }));
    const client = new QueryClient();
    restoreCache(client);
    expect(client.getQueryData(['me'])).toEqual(me);
    expect(client.getQueryState(['me'])?.isInvalidated).toBe(true);
  });

  it('ignores what it does not keep and other versions', () => {
    const queries = [{ key: ['group', 1, '/audit'], data: [{ id: 5 }], updatedAt: Date.now() }];
    store.set(CACHE_KEY, JSON.stringify({ v: 2, queries }));
    const client = new QueryClient();
    restoreCache(client);
    expect(client.getQueryData(['group', 1, '/audit'])).toBeUndefined();
    store.set(CACHE_KEY, JSON.stringify({ v: 1, queries: [{ key: ['me'], data: {}, updatedAt: 0 }] }));
    restoreCache(client);
    expect(client.getQueryData(['me'])).toBeUndefined();
  });
});

describe('isKept', () => {
  it('keeps the account, the household, its recipes and the shopping list', () => {
    for (const key of [['me'], ['group', 1, ''], ['group', 1, '/recipes'], ['group', 1, '/recipes/12'], ['group', 1, '/shopping'], ['group', 1, '/shopping/cost'], ['group', 1, '/aisles'], ['group', 1, '/stores']]) {
      expect(isKept(key), key.join(' ')).toBe(true);
    }
    for (const key of [['group', 1, '/audit'], ['group', 1, '/products'], ['group', 1, 'parse', ['1 x']], ['group', 1, '/recipes/12/x'], ['meta']]) {
      expect(isKept(key), key.join(' ')).toBe(false);
    }
  });

  it('keeps the meal plan of the weeks that were opened', () => {
    for (const path of ['/plan', '/plan?week=2026-11-30', '/plan/suggestions', '/meal-slots']) {
      expect(isKept(['group', 1, path]), path).toBe(true);
    }
    expect(isKept(['group', 1, '/plan?week=x'])).toBe(false);
  });

  it('keeps the known barcodes, not single lookups', () => {
    expect(isKept(['group', 1, '/barcodes'])).toBe(true);
    expect(isKept(['group', 1, '/barcodes/4006381333931'])).toBe(false);
  });
});
