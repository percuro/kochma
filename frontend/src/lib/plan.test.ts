import { describe, expect, it } from 'vitest';
import {
  addDays, byDay, daysBetween, lacking, mondayOf, needsOf, nextFreeSlot, nextToday, proposalStart, reasonTexts, slotName, startingMeals, weekDays, weekdayShort, weekRange,
} from './plan';
import type { PlanEntry, PlanNeed, PlanShoppingPreview } from './types';

const entry = (fields: Partial<PlanEntry>): PlanEntry => ({
  id: 1, day: '2026-11-24', slot_id: null, position: 0, kind: 'recipe', title: 'Dal', recipe: null, product_id: null,
  servings: 2, note: null, done: false, shopped: false, cover: null, leftovers: null, version: 1, ...fields,
});

describe('days of the plan', () => {
  it('counts across months and years', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
    expect(daysBetween('2026-11-24', '2026-12-01')).toBe(7);
  });

  it('starts a week on Monday', () => {
    expect(mondayOf('2026-11-24')).toBe('2026-11-23');
    expect(mondayOf('2026-11-23')).toBe('2026-11-23');
    expect(mondayOf('2026-11-29')).toBe('2026-11-23');
    expect(weekDays('2026-11-23')).toHaveLength(7);
    expect(weekDays('2026-11-23')[6]).toBe('2026-11-29');
  });

  it('names days and the week in the language of the interface', () => {
    expect(weekdayShort('2026-11-24', 'de-AT')).toBe('Di');
    expect(weekdayShort('2026-11-24', 'en-GB')).toBe('Tue');
    expect(weekRange('2026-11-30', 'de-AT')).toMatch(/^30\. Nov\.? – 6\. Dez\.?$/);
  });
});

describe('entries', () => {
  it('groups them by day and finds what is next today', () => {
    const lunch = entry({ id: 1, done: true });
    const dinner = entry({ id: 2 });
    const tomorrow = entry({ id: 3, day: '2026-11-25' });
    expect(byDay([lunch, dinner, tomorrow]).get('2026-11-24')).toEqual([lunch, dinner]);
    expect(nextToday([lunch, dinner, tomorrow], '2026-11-24')).toBe(dinner);
    expect(nextToday([entry({ kind: 'note', note: 'Auswärts' })], '2026-11-24')).toBeNull();
  });

  it('plans the meal of a day that the household plans most often, else dinner', () => {
    const slots = [
      { id: 1, name: 'Frühstück', position: 0, kind: 'breakfast' as const },
      { id: 2, name: 'Vormittagssnack', position: 1, kind: 'snack' as const },
      { id: 3, name: 'Mittagessen', position: 2, kind: 'main' as const },
    ];
    expect(nextFreeSlot([], slots, '2026-11-24')).toBe(3);
    // Breakfast is planned on other days: it comes first, and dinner once breakfast is there
    const breakfasts = [entry({ day: '2026-11-25', slot_id: 1 }), entry({ id: 2, day: '2026-11-26', slot_id: 1 }), entry({ id: 3, day: '2026-11-26', slot_id: 3 })];
    expect(nextFreeSlot(breakfasts, slots, '2026-11-24')).toBe(1);
    expect(nextFreeSlot(breakfasts, slots, '2026-11-25')).toBe(3);
    const planned = [entry({ slot_id: 1 }), entry({ id: 2, slot_id: 3 }), entry({ id: 3, day: '2026-11-25', slot_id: 2 })];
    expect(nextFreeSlot(planned, slots, '2026-11-24')).toBe(2);
    // Every meal has something: another dish for the one planned most often
    expect(nextFreeSlot([...planned, entry({ id: 4, slot_id: 2 })], slots, '2026-11-24')).toBe(2);
    expect(nextFreeSlot([], [], '2026-11-24')).toBeNull();
  });

  it('says when something from the pantry is missing', () => {
    expect(lacking(entry({ kind: 'product', stock_state: 'short' }))).toBe(1);
    expect(lacking(entry({ kind: 'product', stock_state: 'enough' }))).toBeNull();
  });

  it('names the meal only when there is more than one', () => {
    const slots = [{ id: 1, name: 'Mittag', position: 0 }, { id: 2, name: 'Abend', position: 1 }];
    expect(slotName(entry({ slot_id: 2 }), slots)).toBe('Abend');
    expect(slotName(entry({ slot_id: 2 }), slots.slice(1))).toBeNull();
  });

  it('counts what is missing and short together', () => {
    const cover = { missing: 1, short: 1, unknown: 3, all_there: false, uses_soon: [] };
    expect(lacking({ cover })).toBe(2);
    expect(lacking({ cover: { ...cover, missing: 0, short: 0 } })).toBeNull();
    expect(lacking({ cover: null })).toBeNull();
  });
});

describe('suggesting a week', () => {
  const slots = [
    { id: 1, name: 'Frühstück', position: 0, kind: 'breakfast' as const },
    { id: 2, name: 'Mittagessen', position: 1, kind: 'main' as const },
    { id: 3, name: 'Abendessen', position: 2, kind: 'main' as const },
    { id: 4, name: 'Jause', position: 3, kind: 'snack' as const },
  ];

  it('starts today in this week, on Monday in a later one, and not at all in a week that is over', () => {
    expect(proposalStart({ start: '2026-11-23', today: '2026-11-25' })).toBe('2026-11-25');
    expect(proposalStart({ start: '2026-11-30', today: '2026-11-25' })).toBe('2026-11-30');
    expect(proposalStart({ start: '2026-11-23', today: '2026-11-29' })).toBe('2026-11-29');
    expect(proposalStart({ start: '2026-11-16', today: '2026-11-25' })).toBeNull();
  });

  it('fills dinner to start with', () => {
    expect(startingMeals(slots)).toEqual([3]);
    expect(startingMeals(slots.slice(0, 1))).toEqual([1]);
    expect(startingMeals([])).toEqual([]);
  });

  it('says why a recipe is proposed, the three first reasons', async () => {
    const { de } = await import('../i18n/de');
    const texts = reasonTexts(
      [
        { code: 'uses_soon', names: ['Spinat', 'Rahm'] },
        { code: 'liked', rating: 4.5 },
        { code: 'long_ago', days: 35 },
        { code: 'suits_all' },
      ],
      de.plan,
      'de-AT',
    );
    expect(texts).toEqual(['verbraucht Spinat, Rahm', '★ 4,5', 'zuletzt vor 5 Wochen']);
    expect(reasonTexts([{ code: 'repeated' }, { code: 'never' }, { code: 'quick', minutes: 25 }], de.plan, 'de-AT')).toEqual(['noch nie gekocht', 'schnell (25 min)']);
    // What a portion costs is said in the household's currency; without it, the reason is left out
    expect(reasonTexts([{ code: 'cheap', cents: 30 }, { code: 'never' }], de.plan, 'de-AT', (cents) => `günstig (${cents} c)`)).toEqual(['günstig (30 c)', 'noch nie gekocht']);
    expect(reasonTexts([{ code: 'cheap', cents: 30 }], de.plan, 'de-AT')).toEqual([]);
  });
});

describe('what a week needs against the pantry', () => {
  const line = (name: string, stock_state: string | null, fields: Partial<PlanNeed> = {}) =>
    ({ product: { name }, stock_state, covered: stock_state === 'enough', entry_ids: [1], ...fields }) as unknown as PlanNeed;
  const preview = (lines: PlanNeed[]) => ({ lines, entries: [] }) as unknown as PlanShoppingPreview;

  it('puts what is missing first, then what is not enough, and counts the rest', () => {
    const needs = needsOf(preview([line('Eier', 'enough'), line('Salz', null), line('Mehl', 'short'), line('Reis', 'unknown'), line('Milch', 'missing')]));
    expect(needs.known.map((need) => need.product.name)).toEqual(['Milch', 'Mehl', 'Eier']);
    expect([needs.there, needs.unknown]).toEqual([1, 2]);
  });
});
