import { describe, expect, it } from 'vitest';
import { aislesOf, byAisle } from './stores';
import type { Aisle, ShoppingItem, Store } from './types';

const aisles: Aisle[] = [
  { id: 1, name: 'Obst', position: 0 },
  { id: 2, name: 'Kühlregal', position: 1 },
  { id: 3, name: 'Drogerie', position: 2 },
];
const line = (id: number, name: string, aisle: number | null): ShoppingItem => ({
  id,
  product: { id, name, singular: null, plural: null },
  aisle_id: aisle,
  amount: null,
  unit: null,
  note: null,
  recipe: null,
  checked: false,
  version: 1,
  stocked: false,
  tracked: null,
});
const items = [line(1, 'Äpfel', 1), line(2, 'Milch', 2), line(3, 'Seife', 3), line(4, 'Kerzen', null)];
const titles = (groups: ReturnType<typeof byAisle>) => groups.map((group) => [group.title, group.items.map((item) => item.product.name)]);

describe('byAisle', () => {
  it('follows the order of the household without a store', () => {
    expect(titles(byAisle(items, aisles, 'Sonstiges'))).toEqual([
      ['Obst', ['Äpfel']],
      ['Kühlregal', ['Milch']],
      ['Drogerie', ['Seife']],
      ['Sonstiges', ['Kerzen']],
    ]);
  });

  it('follows the way through a store and sets apart what it does not sell', () => {
    const market: Store = { id: 9, name: 'Markt', aisles: [{ aisle_id: 2, hidden: false }, { aisle_id: 3, hidden: true }, { aisle_id: 1, hidden: false }] };
    expect(titles(byAisle(items, aisles, 'Sonstiges', market, 'Nicht bei Markt'))).toEqual([
      ['Kühlregal', ['Milch']],
      ['Obst', ['Äpfel']],
      ['Sonstiges', ['Kerzen']],
      ['Nicht bei Markt', ['Seife']],
    ]);
  });

  it('puts an aisle the store does not know yet last, and ignores one that is gone', () => {
    const old: Store = { id: 9, name: 'Markt', aisles: [{ aisle_id: 7, hidden: true }, { aisle_id: 2, hidden: false }] };
    const { shown, hidden } = aislesOf(old, aisles);
    expect(shown.map((aisle) => aisle.name)).toEqual(['Kühlregal', 'Obst', 'Drogerie']);
    expect(hidden.size).toBe(0);
  });

  it('gives lines without an aisle no heading when they are the only ones', () => {
    expect(titles(byAisle([line(4, 'Kerzen', null)], aisles, 'Sonstiges'))).toEqual([[null, ['Kerzen']]]);
  });
});
