/**
 * What someone books in the pantry goes through this queue, like the shopping list: kept on the
 * device, shown at once, sent when the server can be reached. In a kitchen or a cellar without a
 * signal the pantry keeps working.
 *
 * Buying and using add up in any order, so a booking that arrives late is still booked; using
 * more than is there books what is there, and the answer says what was missing. A count
 * (stocktaking) carries the version it was made on: if someone booked the product in between,
 * the server refuses and the count stays here with its error, to be made again or discarded.
 * A question the server asks ("how much is one pack?") also keeps the booking here until it is
 * answered. The stars given at the end of cooking travel the same way, after the cooking itself.
 */
import { ApiError, apiRequest } from './api';
import { add, parseFraction, subtract, toAmount, ZERO, compare } from './fraction';
import { createOutbox, queuedError, sendTimeout, type Queued } from './outbox';
import type { Amount, Booked, Pantry, PantryProduct } from './types';

export interface PutAwayLine {
  item_id: number;
  amount?: Amount;
  unit_id?: number | null;
  location_id?: number | null;
  best_before?: string | null;
  per_unit?: Amount;
  /** What was paid for the line, in hundredths */
  price_cents?: number;
  skip?: boolean;
  never?: boolean;
}

export interface UsedLine {
  product_id: number;
  /** Left out: all of it */
  amount?: Amount;
  /** Left out: the product's stock unit */
  unit_id?: number | null;
  /** The amount counts pieces (an ingredient without a unit) */
  pieces?: boolean;
  per_unit?: Amount;
}

export type PantryAction =
  | {
      kind: 'purchase';
      /** A typed line ("500 g Mehl") ... */
      text?: string;
      /** ... or a product with an amount (no unit: its stock unit) */
      product_id?: number;
      amount?: Amount;
      unit_id?: number | null;
      location_id?: number | null;
      best_before?: string | null;
      per_unit?: Amount;
    }
  | { kind: 'consume'; product_id: number; amount?: Amount; unit_id?: number | null; entry_id?: number; spoiled?: boolean; per_unit?: Amount }
  | { kind: 'entry'; entry_id: number; product_id: number; location_id?: number | null; best_before?: string | null; opened?: boolean }
  | { kind: 'count'; product_id: number; version: number; amount?: Amount; unit_id?: number | null; present?: boolean; location_id?: number | null; per_unit?: Amount }
  | { kind: 'putAway'; lines: PutAwayLine[] }
  | { kind: 'cooked'; recipe_id: number; servings: number; used: UsedLine[]; leftovers?: { servings: number; freeze?: number } | null; plan_entry_id?: number | null; note?: string }
  | { kind: 'undo'; batch: number }
  /** The own rating of a recipe; null takes it back */
  | { kind: 'rate'; recipe_id: number; stars: number | null };

export type QueuedBooking = Queued<PantryAction>;

export const PANTRY_QUEUE_KEY = 'app:pantry-queue';

const outbox = createOutbox<PantryAction>(PANTRY_QUEUE_KEY);

export const allBookings = (): QueuedBooking[] => outbox.all();
export const subscribeBookings = (listener: () => void) => outbox.subscribe(listener);
export function queueBooking(userId: number, groupId: number, action: PantryAction) {
  // A rating that waits is replaced by a newer one of the same recipe
  const replaces =
    action.kind === 'rate'
      ? (waiting: QueuedBooking) => waiting.action.kind === 'rate' && waiting.action.recipe_id === action.recipe_id && !waiting.error
      : undefined;
  return outbox.add(userId, groupId, action, replaces);
}
export const removeBooking = (id: string) => outbox.remove(id);
export const clearBookings = () => outbox.clear();
export const bookingError = (queued: QueuedBooking) => queuedError(queued);

/** Send a refused booking again: with the product's current version, or with the answer to the server's question. */
export function retryBooking(id: string, change: Partial<PantryAction> = {}): void {
  outbox.retry(id, (action) => ({ ...action, ...change }) as PantryAction);
}

/** What the server made of a booking. */
export interface BookingOutcome {
  action: PantryAction;
  booked: Booked | null;
}

function without<T extends object>(value: T, ...keys: string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
}

async function send(queued: QueuedBooking): Promise<BookingOutcome> {
  const action = queued.action;
  const post = async (path: string, payload: unknown, method = 'POST') => {
    const { data } = await apiRequest<Booked>(`/v1/groups/${queued.groupId}${path}`, {
      method,
      body: JSON.stringify(payload),
      headers: { 'Idempotency-Key': queued.id },
      signal: sendTimeout(),
    });
    return data;
  };
  try {
    switch (action.kind) {
      case 'purchase':
        return { action, booked: await post('/pantry/purchase', without(action, 'kind')) };
      case 'consume':
        return { action, booked: await post('/pantry/consume', without(action, 'kind')) };
      case 'count':
        return { action, booked: await post('/pantry/count', without(action, 'kind')) };
      case 'putAway':
        return { action, booked: await post('/pantry/put-away', { lines: action.lines }) };
      case 'undo':
        return { action, booked: await post(`/pantry/log/${action.batch}/undo`, {}) };
      case 'entry':
        return { action, booked: await post(`/pantry/entries/${action.entry_id}`, without(action, 'kind', 'entry_id', 'product_id'), 'PATCH') };
      case 'cooked':
        return { action, booked: await post(`/recipes/${action.recipe_id}/cooked`, without(action, 'kind', 'recipe_id')) };
      case 'rate':
        if (action.stars === null) await post(`/recipes/${action.recipe_id}/rating`, {}, 'DELETE');
        else await post(`/recipes/${action.recipe_id}/rating`, { stars: action.stars }, 'PUT');
        return { action, booked: null };
    }
  } catch (error) {
    // The entry is gone already (used up elsewhere): moving or opening it has nothing left to do
    if (error instanceof ApiError && error.status === 404 && error.code === 'entry_not_found' && action.kind === 'entry') {
      return { action, booked: null };
    }
    throw error;
  }
}

export function syncBookings(userId: number, onSent: (groupId: number, outcome: BookingOutcome) => void) {
  return outbox.sync(userId, send, (queued, outcome) => onSent(queued.groupId, outcome));
}

/** The product an action is about, where it names one. */
export function productOf(action: PantryAction): number | null {
  return 'product_id' in action && typeof action.product_id === 'number' ? action.product_id : null;
}

function shifted(product: PantryProduct, change: (total: ReturnType<typeof parseFraction>) => ReturnType<typeof parseFraction>): PantryProduct {
  if (product.presence_only) return { ...product, waiting: true };
  const total = change(parseFraction(product.total) ?? ZERO) ?? ZERO;
  return { ...product, total: toAmount(compare(total, ZERO) < 0 ? ZERO : total), waiting: true };
}

/**
 * The pantry as the person sees it: what the server last said, with what waits here applied.
 * An amount in the stock unit moves the total at once; anything the device cannot work out
 * (a typed line, another unit) marks the product as waiting until the server has answered.
 */
export function applyBookings(pantry: Pantry, waiting: QueuedBooking[]): Pantry {
  let products = pantry.products;
  for (const queued of waiting) {
    if (queued.error) continue;
    const action = queued.action;
    const id = productOf(action);
    if (id === null) continue;
    products = products.map((product) => {
      if (product.product.id !== id) return product;
      const amount = parseFraction('amount' in action ? action.amount : undefined);
      const inStockUnit = !('unit_id' in action) || action.unit_id == null || action.unit_id === product.unit?.id;
      if (action.kind === 'purchase' && amount && inStockUnit) return shifted(product, (total) => total && add(total, amount));
      if (action.kind === 'consume' && !action.entry_id && inStockUnit) {
        if (!amount) return { ...shifted(product, () => ZERO), present: false };
        return shifted(product, (total) => total && subtract(total, amount));
      }
      if (action.kind === 'count' && inStockUnit && !product.presence_only) return shifted(product, () => amount ?? ZERO);
      return { ...product, waiting: true };
    });
  }
  return { ...pantry, products };
}

/** The own stars of a recipe as the person sees them: a rating that still waits wins. */
export function waitingRating(waiting: QueuedBooking[], recipeId: number): number | null | undefined {
  let stars: number | null | undefined;
  for (const queued of waiting) {
    if (!queued.error && queued.action.kind === 'rate' && queued.action.recipe_id === recipeId) stars = queued.action.stars;
  }
  return stars;
}

/** For tests */
export function resetBookingsForTests(): void {
  outbox.reset();
}

/** The answer to the person's last booking per household, to offer "undo" and say what was missing. */
export interface LastBooking {
  groupId: number;
  kind: PantryAction['kind'];
  batch: number;
  short: Booked['short'];
}

let last: LastBooking | null = null;
const lastListeners = new Set<() => void>();

export function setLastBooking(value: LastBooking | null): void {
  last = value;
  lastListeners.forEach((listener) => listener());
}

export const lastBooking = (): LastBooking | null => last;

export function subscribeLastBooking(listener: () => void): () => void {
  lastListeners.add(listener);
  return () => lastListeners.delete(listener);
}
