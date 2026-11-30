import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  allBookings,
  applyBookings,
  bookingError,
  queueBooking,
  resetBookingsForTests,
  retryBooking,
  syncBookings,
  waitingRating,
  type BookingOutcome,
} from './pantry-outbox';
import type { Pantry, PantryProduct, Unit } from './types';

const g: Unit = { id: 1, name: 'g', plural: null, kind: 'mass', factor: '1' };
const flour: PantryProduct = {
  product: { id: 5, name: 'Mehl' }, tracked: true, presence_only: false, unit: g, total: '1000', present: true, bought: '1000',
  min_amount: null, low: false, location_id: null, shelf_days: null, units: [], version: 3, entries: [],
};
const pantry: Pantry = { locations: [], products: [flour], soon: [] };

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const stored = new Map<string, string>();

beforeEach(() => {
  stored.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  resetBookingsForTests();
  vi.stubGlobal('fetch', vi.fn());
  vi.stubGlobal('window', { dispatchEvent: () => true });
});

describe('the pantry as it is shown', () => {
  it('moves the total by what waits in the stock unit', () => {
    queueBooking(1, 7, { kind: 'consume', product_id: 5, amount: '300' });
    queueBooking(1, 7, { kind: 'purchase', product_id: 5, amount: '500' });
    const [shown] = applyBookings(pantry, allBookings()).products;
    expect([shown.total, shown.waiting]).toEqual(['1200', true]);
  });

  it('never shows less than nothing, and marks what it cannot work out', () => {
    queueBooking(1, 7, { kind: 'consume', product_id: 5, amount: '5000' });
    expect(applyBookings(pantry, allBookings()).products[0].total).toBe('0');
    resetBookingsForTests();
    stored.clear();
    queueBooking(1, 7, { kind: 'consume', product_id: 5, amount: '2', unit_id: 99 });
    const [shown] = applyBookings(pantry, allBookings()).products;
    expect([shown.total, shown.waiting]).toEqual(['1000', true]);
  });
});

describe('sending', () => {
  it('sends each booking with its key, in order', async () => {
    const first = queueBooking(1, 7, { kind: 'purchase', text: '1 kg Mehl', location_id: null });
    queueBooking(1, 7, { kind: 'cooked', recipe_id: 9, servings: 2, used: [{ product_id: 5, amount: '200', unit_id: 1 }] });
    vi.mocked(fetch)
      .mockResolvedValueOnce(answer(200, { batch: 11, short: [], replayed: false, product_id: 5 }))
      .mockResolvedValueOnce(answer(200, { batch: 12, short: [{ product_id: 5, name: 'Mehl', amount: '50', unit: g }] }));
    const outcomes: BookingOutcome[] = [];
    const result = await syncBookings(1, (_gid, outcome) => outcomes.push(outcome));
    expect(result.sent).toBe(2);
    expect(allBookings()).toEqual([]);
    const calls = vi.mocked(fetch).mock.calls;
    expect(String(calls[0][0])).toContain('/v1/groups/7/pantry/purchase');
    expect(JSON.parse(String(calls[0][1]?.body))).toEqual({ text: '1 kg Mehl', location_id: null });
    expect(new Headers(calls[0][1]?.headers).get('Idempotency-Key')).toBe(first.id);
    expect(String(calls[1][0])).toContain('/v1/groups/7/recipes/9/cooked');
    expect(JSON.parse(String(calls[1][1]?.body))).toEqual({ servings: 2, used: [{ product_id: 5, amount: '200', unit_id: 1 }] });
    expect(outcomes[1].booked?.short[0].amount).toBe('50');
  });

  it('keeps a booking the server asked about, and sends it again with the answer', async () => {
    queueBooking(1, 7, { kind: 'purchase', text: '1 Packung Butter' });
    const detail = { code: 'unit_unknown', params: { product: 'Butter', unit: 'Packung', stock_unit: 'g' }, message: '…' };
    vi.mocked(fetch).mockResolvedValueOnce(answer(422, { detail }));
    const result = await syncBookings(1, () => undefined);
    expect(result.failed).toHaveLength(1);
    const [refused] = allBookings();
    expect(bookingError(refused)?.code).toBe('unit_unknown');
    retryBooking(refused.id, { per_unit: '250' });
    vi.mocked(fetch).mockResolvedValueOnce(answer(200, { batch: 3, short: [] }));
    await syncBookings(1, () => undefined);
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body))).toEqual({ text: '1 Packung Butter', per_unit: '250' });
    expect(allBookings()).toEqual([]);
  });

  it('stops at a connection problem and keeps everything', async () => {
    queueBooking(1, 7, { kind: 'consume', product_id: 5, amount: '100' });
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('offline'));
    expect((await syncBookings(1, () => undefined)).sent).toBe(0);
    expect(allBookings()).toHaveLength(1);
    expect(allBookings()[0].error).toBeUndefined();
  });

  it('takes a move of an entry that is gone as done', async () => {
    queueBooking(1, 7, { kind: 'entry', entry_id: 3, product_id: 5, opened: true });
    vi.mocked(fetch).mockResolvedValueOnce(answer(404, { detail: { code: 'entry_not_found', params: {}, message: '…' } }));
    expect((await syncBookings(1, () => undefined)).sent).toBe(1);
    expect(allBookings()).toEqual([]);
  });
});

describe('ratings', () => {
  it('keeps only the newest waiting rating of a recipe and shows it', () => {
    queueBooking(1, 7, { kind: 'rate', recipe_id: 9, stars: 2 });
    queueBooking(1, 7, { kind: 'rate', recipe_id: 4, stars: 5 });
    queueBooking(1, 7, { kind: 'rate', recipe_id: 9, stars: 4 });
    expect(allBookings().map((q) => q.action)).toEqual([
      { kind: 'rate', recipe_id: 4, stars: 5 },
      { kind: 'rate', recipe_id: 9, stars: 4 },
    ]);
    expect(waitingRating(allBookings(), 9)).toBe(4);
    expect(waitingRating(allBookings(), 3)).toBeUndefined();
    queueBooking(1, 7, { kind: 'rate', recipe_id: 9, stars: null });
    expect(waitingRating(allBookings(), 9)).toBeNull();
  });

  it('sends a rating after the cooking, and taking it back as DELETE', async () => {
    queueBooking(1, 7, { kind: 'cooked', recipe_id: 9, servings: 2, used: [] });
    queueBooking(1, 7, { kind: 'rate', recipe_id: 9, stars: 5 });
    vi.mocked(fetch)
      .mockResolvedValueOnce(answer(200, { batch: null, short: [] }))
      .mockResolvedValueOnce(answer(200, { rating: 5, rating_count: 1, my_rating: 5, ratings: [] }));
    await syncBookings(1, () => undefined);
    const calls = vi.mocked(fetch).mock.calls;
    expect(String(calls[1][0])).toContain('/v1/groups/7/recipes/9/rating');
    expect(calls[1][1]?.method).toBe('PUT');
    expect(JSON.parse(String(calls[1][1]?.body))).toEqual({ stars: 5 });

    queueBooking(1, 7, { kind: 'rate', recipe_id: 9, stars: null });
    vi.mocked(fetch).mockResolvedValueOnce(answer(200, { rating: null, rating_count: 0, my_rating: null, ratings: [] }));
    await syncBookings(1, () => undefined);
    expect(vi.mocked(fetch).mock.calls[2][1]?.method).toBe('DELETE');
    expect(allBookings()).toEqual([]);
  });
});
