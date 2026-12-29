import { describe, expect, it } from 'vitest';
import { boughtOften, severalLines, splitTyped, suggestions } from './suggest';
import type { Product, Unit } from './types';

const units = [
  { id: 1, name: 'l', plural: null, kind: 'volume', factor: null },
  { id: 2, name: 'g', plural: null, kind: 'mass', factor: null },
  { id: 3, name: 'Dose', plural: 'Dosen', kind: 'count', factor: null },
] as Unit[];

let id = 0;
const product = (name: string, times_bought = 0, recipes = 0) => ({ id: (id += 1), name, times_bought, recipes }) as Product;

describe('splitTyped', () => {
  it('keeps the amount and its unit as typed', () => {
    expect(splitTyped('2 l Mil', units)).toEqual(['2 l ', 'Mil']);
    expect(splitTyped('1/2 l Mil', units)).toEqual(['1/2 l ', 'Mil']);
    expect(splitTyped('1,5 l Mil', units)).toEqual(['1,5 l ', 'Mil']);
    expect(splitTyped('500g Meh', units)).toEqual(['500g ', 'Meh']);
    expect(splitTyped('2 dosen Tom', units)).toEqual(['2 dosen ', 'Tom']);
    expect(splitTyped('3 Äpf', units)).toEqual(['3 ', 'Äpf']);
  });

  it('takes a unit for a unit only after an amount', () => {
    expect(splitTyped('Dose Tom', units)).toEqual(['', 'Dose Tom']);
    expect(splitTyped('2 rote Zw', units)).toEqual(['2 ', 'rote Zw']);
  });
});

describe('suggestions', () => {
  const products = [product('Buttermilch', 9), product('Milch', 3), product('Milchreis', 5), product('Saure Milch', 1), product('Brot', 20)];

  it('has what starts with it first, then by how often it was bought', () => {
    expect(suggestions('mil', products, units).map((item) => item.name)).toEqual(['Milchreis', 'Milch', 'Saure Milch']);
  });

  it('puts the amount in front of the name', () => {
    expect(suggestions('2 l mil', products, units)[1].line).toBe('2 l Milch');
  });

  it('offers nothing for an amount alone or a name that is complete', () => {
    expect(suggestions('2 l ', products, units)).toEqual([]);
    expect(suggestions('Brot', products, units)).toEqual([]);
  });
});

describe('boughtOften', () => {
  it('leaves out what is on the list and what was bought once', () => {
    const [milk, bread, salt] = [product('Milch', 4), product('Brot', 7), product('Salz', 1)];
    expect(boughtOften([milk, bread, salt], new Set()).map((item) => item.name)).toEqual(['Brot', 'Milch']);
    expect(boughtOften([milk, bread, salt], new Set([bread.id])).map((item) => item.name)).toEqual(['Milch']);
  });
});

describe('severalLines', () => {
  it('takes a copied list apart, without its bullets, headings and ticked lines', () => {
    expect(severalLines('Einkauf:\n- Milch\n• 2 Brote\n\n[ ] Butter\n- [ ] Käse\n- [x] Eier\n1. Salz\n☐ Öl')).toEqual([
      'Milch', '2 Brote', 'Butter', 'Käse', 'Salz', 'Öl',
    ]);
  });

  it('keeps amounts at the start of a line', () => {
    expect(severalLines('2 Zwiebeln\n1.5 l Milch\n500 g Mehl')).toEqual(['2 Zwiebeln', '1.5 l Milch', '500 g Mehl']);
  });

  it('takes three things with commas apart, not a remark or a number', () => {
    expect(severalLines('Milch, Brot, 1,5 kg Mehl')).toEqual(['Milch', 'Brot', '1,5 kg Mehl']);
    expect(severalLines('Tomaten, gehackt')).toBeNull();
    expect(severalLines('1,5 l Milch')).toBeNull();
    expect(severalLines('Milch\n')).toBeNull();
  });
});
