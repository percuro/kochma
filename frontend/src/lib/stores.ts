/**
 * The shopping list in the order of a shop. The aisles belong to the household; a store walks
 * them in its own order and leaves out those it does not have. Sorted on the device, so changing
 * the store in the shop needs no connection.
 */
import type { Aisle, ShoppingItem, Store } from './types';

export interface AisleGroup {
  key: string;
  title: string | null;
  items: ShoppingItem[];
}

/** The aisles a store has, in the order of its way; those it does not know yet come last. */
export function aislesOf(store: Store, aisles: Aisle[]): { shown: Aisle[]; hidden: Set<number> } {
  const byId = new Map(aisles.map((aisle) => [aisle.id, aisle]));
  const hidden = new Set(store.aisles.filter((item) => item.hidden && byId.has(item.aisle_id)).map((item) => item.aisle_id));
  const placed = store.aisles.flatMap((item) => (byId.has(item.aisle_id) && !item.hidden ? [byId.get(item.aisle_id)!] : []));
  const named = new Set(store.aisles.map((item) => item.aisle_id));
  return { shown: [...placed, ...aisles.filter((aisle) => !named.has(aisle.id))], hidden };
}

/**
 * Open lines by aisle, in the order of the household or of ``store``; lines without an aisle come
 * after them, and last what this store does not sell.
 */
export function byAisle(items: ShoppingItem[], aisles: Aisle[], other: string, store?: Store | null, notHere = ''): AisleGroup[] {
  const { shown, hidden } = store ? aislesOf(store, aisles) : { shown: aisles, hidden: new Set<number>() };
  const groups: AisleGroup[] = [];
  for (const aisle of shown) {
    const own = items.filter((item) => item.aisle_id === aisle.id);
    if (own.length) groups.push({ key: String(aisle.id), title: aisle.name, items: own });
  }
  const known = new Set(aisles.map((aisle) => aisle.id));
  const rest = items.filter((item) => item.aisle_id === null || !known.has(item.aisle_id));
  const elsewhere = items.filter((item) => item.aisle_id !== null && hidden.has(item.aisle_id));
  if (rest.length) groups.push({ key: 'none', title: groups.length || elsewhere.length ? other : null, items: rest });
  if (elsewhere.length) groups.push({ key: 'elsewhere', title: notHere, items: elsewhere });
  return groups;
}

/** The store chosen last, per household on this device. */
const storeKey = (gid: number) => `app:store:${gid}`;

export function readStore(gid: number): number | null {
  try {
    const value = Number(localStorage.getItem(storeKey(gid)));
    return Number.isInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function writeStore(gid: number, id: number | null): void {
  try {
    if (id === null) localStorage.removeItem(storeKey(gid));
    else localStorage.setItem(storeKey(gid), String(id));
  } catch {
    // Not remembered, then
  }
}

/** How often something is bought regularly, in days. */
export const INTERVALS: readonly number[] = [7, 14, 28];

/** The intervals to choose from; a staple from another instance may have one of its own. */
export function intervalsWith(current: number | null | undefined): number[] {
  return current && !INTERVALS.includes(current) ? [...INTERVALS, current].sort((a, b) => a - b) : [...INTERVALS];
}
