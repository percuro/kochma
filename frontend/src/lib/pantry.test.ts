import { describe, expect, it } from 'vitest';
import { add, compare, parseSigned, subtract, toAmount } from './fraction';
import { coverage, daysUntil, inCart, isAmount, level, stockText, unitChoices } from './pantry';
import type { PantryProduct, ShoppingItem, Unit } from './types';

const g: Unit = { id: 1, name: 'g', plural: null, kind: 'mass', factor: '1' };
const kg: Unit = { id: 2, name: 'kg', plural: null, kind: 'mass', factor: '1000' };
const ml: Unit = { id: 3, name: 'ml', plural: null, kind: 'volume', factor: '1' };
const pack: Unit = { id: 4, name: 'Packung', plural: 'Packungen', kind: 'count', factor: null };

const product = (fields: Partial<PantryProduct>): PantryProduct => ({
  product: { id: 1, name: 'Mehl' }, tracked: true, presence_only: false, unit: g, total: '0', present: false, bought: null,
  min_amount: null, low: false, location_id: null, shelf_days: null, units: [], version: 1, entries: [], ...fields,
});

describe('pantry amounts', () => {
  it('reads grams and millilitres from a thousand on as kilograms and litres', () => {
    expect(stockText({ n: 1500, d: 1 }, g, 'de-AT', 'Stück')).toBe('1,5 kg');
    expect(stockText({ n: 250, d: 1 }, g, 'de-AT', 'Stück')).toBe('250 g');
    expect(stockText({ n: 2000, d: 1 }, ml, 'de-AT', 'Stück')).toBe('2 l');
    expect(stockText({ n: 6, d: 1 }, null, 'de-AT', 'Stück')).toBe('6 Stück');
    expect(stockText({ n: 3, d: 2 }, pack, 'de-AT', 'Stück')).toBe('1 ½ Packungen');
  });

  it('adds and compares exactly, also below zero', () => {
    const third = { n: 1, d: 3 };
    expect(add(add(third, third), third)).toEqual({ n: 1, d: 1 });
    expect(subtract(third, { n: 1, d: 1 })).toEqual({ n: -2, d: 3 });
    expect(compare({ n: 1, d: 2 }, { n: 2, d: 4 })).toBe(0);
    expect(parseSigned('-200')).toEqual({ n: -200, d: 1 });
    expect(toAmount({ n: 3, d: 2 })).toBe('3/2');
  });

  it('knows what the server takes as an amount', () => {
    for (const text of ['200', '1,5', '1.5', '1/2', '1 1/2']) expect(isAmount(text)).toBe(true);
    for (const text of ['', '0', '0,0', 'viel', '-1', '1/']) expect(isAmount(text)).toBe(false);
  });

  it('fills the gauge against the minimum, or against what was bought', () => {
    expect(level(product({ total: '250', min_amount: '500' }))).toBe(0.5);
    expect(level(product({ total: '750', bought: '1000' }))).toBe(0.75);
    expect(level(product({ total: '2000', min_amount: '500' }))).toBe(1);
    expect(level(product({ presence_only: true, present: true, total: null }))).toBe(1);
  });

  it('offers the stock unit, the own units and the same kind', () => {
    const choices = unitChoices(product({ units: [{ unit: pack, amount: '1000' }] }), [g, kg, ml, pack]);
    expect(choices.map((choice) => choice.name)).toEqual(['g', 'Packung', 'kg']);
    expect(unitChoices(product({ unit: null }), [g, pack]).map((choice) => choice.id)).toEqual([null]);
  });

  it('counts days to a date', () => {
    const today = new Date(2026, 10, 30);
    expect(daysUntil('2026-12-01', today)).toBe(1);
    expect(daysUntil('2026-11-30', today)).toBe(0);
    expect(daysUntil('2026-11-28', today)).toBe(-2);
  });
});

describe('what a recipe has', () => {
  const flour = { amount: '200', stock: { present: true, available: '300', presence_only: false } };
  it('compares for the portions cooked', () => {
    expect(coverage(flour, 4, 4)).toBe('enough');
    expect(coverage(flour, 8, 4)).toBe('short');
    expect(coverage({ amount: '200', stock: { present: false, available: '0', presence_only: false } }, 4, 4)).toBe('missing');
    expect(coverage({ amount: null, stock: { present: true, available: null, presence_only: true } }, 4, 4)).toBe('enough');
    expect(coverage({ amount: '1', stock: null }, 4, 4)).toBeNull();
  });
});

describe('the cart', () => {
  const item = (id: number, fields: Partial<ShoppingItem>): ShoppingItem => ({
    id, product: { id, name: 'x' }, aisle_id: null, amount: null, unit: null, note: null, recipe: null, checked: true, version: 1,
    stocked: false, tracked: null, ...fields,
  });
  it('holds ticked lines not yet put away, of products the pantry may keep', () => {
    const items = [item(1, {}), item(2, { checked: false }), item(3, { stocked: true }), item(4, { tracked: false }), item(-5, {})];
    expect(inCart(items).map((i) => i.id)).toEqual([1]);
  });
});
