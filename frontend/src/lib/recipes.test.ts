import { describe, expect, it } from 'vitest';
import { linesFromText, minutesFromText, stepsFromText, tagsFromText, textFromIngredients, textFromLines } from './recipe-form';
import { amountText, clock, findDurations, fitWithin, ingredientLine, ingredientName, productName, stepIngredients, totalMinutes } from './recipes';
import type { Ingredient, Unit } from './types';

const unit = (name: string, plural: string | null = null): Unit => ({ id: 1, name, plural, kind: 'count', factor: null });
const ingredient = (amount: string | null, u: Unit | null, name: string, note: string | null = null, section: string | null = null): Ingredient => ({
  id: 1, section, amount, unit: u, product: { id: 1, name }, note,
});

describe('ingredients as text', () => {
  it('shows an amount with its unit, scaled', () => {
    expect(amountText(ingredient('200', unit('g'), 'Mehl'), 'de-AT')).toBe('200 g');
    expect(amountText(ingredient('1', unit('Zehe', 'Zehen'), 'Knoblauch'), 'de-AT', 6, 2)).toBe('3 Zehen');
    expect(amountText(ingredient('1', unit('Zehe', 'Zehen'), 'Knoblauch'), 'de-AT')).toBe('1 Zehe');
    expect(amountText(ingredient('1/3', unit('Tasse', 'Tassen'), 'Reis'), 'de-AT', 6, 4)).toBe('½ Tasse');
    expect(amountText(ingredient(null, null, 'Salz'), 'de-AT')).toBe('');
  });

  it('writes a line the server reads back the same way', () => {
    expect(ingredientLine(ingredient('3/2', unit('EL'), 'Öl', 'zum Braten'), 'de-AT')).toBe('1 1/2 EL Öl, zum Braten');
    expect(ingredientLine(ingredient('2', null, 'Eier'), 'de-AT')).toBe('2 Eier');
    expect(ingredientLine(ingredient(null, null, 'Salz'), 'de-AT')).toBe('Salz');
  });

  it('takes headings from lines ending with a colon', () => {
    const text = 'Teig:\n200 g Mehl\n\n1 Ei\nBelag:\n2 Tomaten\n10:30 Uhr anfangen';
    expect(linesFromText(text)).toEqual([
      { text: '200 g Mehl', section: 'Teig' },
      { text: '1 Ei', section: 'Teig' },
      { text: '2 Tomaten', section: 'Belag' },
      { text: '10:30 Uhr anfangen', section: 'Belag' },
    ]);
    expect(linesFromText('2 Eier\nSalz')).toEqual([{ text: '2 Eier', section: null }, { text: 'Salz', section: null }]);
  });

  it('writes the sections back as headings', () => {
    const lines = [{ text: 'Salz', section: null }, { text: '200 g Mehl', section: 'Teig' }, { text: '2 Tomaten', section: 'Belag' }];
    expect(textFromLines(lines)).toBe('Salz\n\nTeig:\n200 g Mehl\n\nBelag:\n2 Tomaten');
    expect(linesFromText(textFromLines(lines))).toEqual(lines);
    expect(textFromIngredients([ingredient('200', unit('g'), 'Mehl', null, 'Teig')], 'de-AT')).toBe('Teig:\n200 g Mehl');
  });
});

describe('the rest of the form', () => {
  it('splits steps by paragraph, or by line without paragraphs', () => {
    expect(stepsFromText('Zwiebel schneiden.\nIn Öl braten.')).toEqual(['Zwiebel schneiden.', 'In Öl braten.']);
    expect(stepsFromText('1. Zwiebel schneiden,\ndann braten.\n\n2) Ablöschen.\n\n')).toEqual(['Zwiebel schneiden,\ndann braten.', 'Ablöschen.']);
    expect(stepsFromText('  ')).toEqual([]);
  });

  it('reads tags and minutes', () => {
    expect(tagsFromText('vegetarisch, #schnell,  Vegetarisch,')).toEqual(['vegetarisch', 'schnell']);
    expect(minutesFromText('15')).toBe(15);
    expect(minutesFromText('')).toBeNull();
    expect(minutesFromText('1.5')).toBeNull();
    expect(totalMinutes({ prep_minutes: 10, cook_minutes: null })).toBe(10);
    expect(totalMinutes({ prep_minutes: null, cook_minutes: null })).toBeNull();
  });
});

describe('cooking', () => {
  it('finds the times a step mentions', () => {
    const found = (step: string) => findDurations(step).map((d) => [d.label, d.seconds]);
    expect(found('Tomaten 15 Minuten köcheln, dann 1 Std. ruhen lassen.')).toEqual([['15 Minuten', 900], ['1 Std.', 3600]]);
    expect(found('8–10 Min. stocken lassen')).toEqual([['8–10 Min.', 480]]);
    expect(found('Bake for 1.5 hours, rest 30 seconds')).toEqual([['1.5 hours', 5400], ['30 seconds', 30]]);
    expect(found('2 Minzblätter und 3 Hähnchenschenkel')).toEqual([]);
    expect(found('Bei 180 Grad backen')).toEqual([]);
  });

  it('shows the time left', () => {
    expect(clock(905)).toBe('15:05');
    expect(clock(3723.2)).toBe('1:02:04');
    expect(clock(-3)).toBe('0:00');
  });

  it('fits a photo into the size that is sent', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 2000, height: 1500 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

describe('one apple, three apples', () => {
  const apple = { id: 1, name: 'Äpfel', singular: 'Apfel', plural: 'Äpfel' };
  const g = { id: 1, name: 'g', plural: null } as never;

  it('names a product by the amount of the line', () => {
    expect(productName(apple, { n: 1, d: 1 }, null)).toBe('Apfel');
    expect(productName(apple, { n: 1, d: 2 }, null)).toBe('Apfel');
    expect(productName(apple, { n: 3, d: 2 }, null)).toBe('Äpfel');
    expect(productName(apple, { n: 3, d: 1 }, null)).toBe('Äpfel');
    // Weighed, it is the plural; without an amount, the name as it was first written
    expect(productName(apple, { n: 500, d: 1 }, g)).toBe('Äpfel');
    expect(productName(apple, null, null)).toBe('Äpfel');
  });

  it('leaves a product alone that has one form', () => {
    expect(productName({ id: 2, name: 'Reis' }, { n: 1, d: 1 }, null)).toBe('Reis');
    expect(productName({ id: 3, name: 'Eier', singular: null, plural: null }, { n: 1, d: 1 }, null)).toBe('Eier');
  });

  it('follows the portions shown', () => {
    const line = { amount: '2', unit: null, product: apple };
    expect(ingredientName(line, 4, 4)).toBe('Äpfel');
    expect(ingredientName(line, 2, 4)).toBe('Apfel');
    expect(ingredientLine({ ...line, amount: '1', note: 'geschält' }, 'de-AT')).toBe('1 Apfel, geschält');
  });
});

describe('the ingredients of a step', () => {
  const line = (name: string, singular: string | null = null, plural: string | null = null) => ({ product: { id: name.length, name, singular, plural } });
  const onion = line('Zwiebel', 'Zwiebel', 'Zwiebeln');
  const oil = line('Öl');
  const olive = line('Olivenöl');
  const redOnion = line('rote Zwiebel');
  const flour = line('Mehl');

  it('finds products by name, by their forms and by the last word of a longer name', () => {
    expect(stepIngredients('Die Zwiebeln würfeln und in Öl anbraten.', [onion, oil, olive, flour])).toEqual([onion, oil]);
    expect(stepIngredients('Zwiebel fein hacken.', [redOnion])).toEqual([redOnion]);
  });

  it('does not count parts of words', () => {
    expect(stepIngredients('Olivenöl erhitzen, Mehlschwitze machen.', [oil, flour])).toEqual([]);
    expect(stepIngredients('Mit Olivenöl beträufeln.', [olive])).toEqual([olive]);
  });
});
