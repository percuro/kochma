import { describe, expect, it } from 'vitest';
import { parseFraction, scale, showAmount, writeAmount } from './fraction';

const f = (text: string) => parseFraction(text)!;

describe('amounts', () => {
  it('reads what the server sends', () => {
    expect(parseFraction('200')).toEqual({ n: 200, d: 1 });
    expect(parseFraction('6/4')).toEqual({ n: 3, d: 2 });
    for (const text of [null, '', '1.5', 'x', '1/0', '-1']) expect(parseFraction(text)).toBeNull();
  });

  it('scales exactly', () => {
    // A third of a cup for four, cooked for six: exactly half a cup
    expect(scale(f('1/3'), 6, 4)).toEqual({ n: 1, d: 2 });
    expect(scale(f('800'), 6, 4)).toEqual({ n: 1200, d: 1 });
    expect(scale(scale(f('1/3'), 3, 1), 1, 3)).toEqual({ n: 1, d: 3 });
  });

  it('shows kitchen fractions as such and everything else rounded', () => {
    expect(showAmount(f('200'), 'de-AT')).toBe('200');
    expect(showAmount(f('1/2'), 'de-AT')).toBe('½');
    expect(showAmount(f('3/2'), 'de-AT')).toBe('1\u202f½');
    expect(showAmount(f('2/3'), 'en-GB')).toBe('⅔');
    expect(showAmount(f('25/2'), 'de-AT')).toBe('12,5');
    expect(showAmount(f('4/3'), 'en-GB')).toBe('1\u202f⅓');
    expect(showAmount(f('10/7'), 'en-GB')).toBe('1.43');
    expect(showAmount(f('1000/3'), 'de-AT')).toBe('333');
    expect(showAmount(f('1/5'), 'de-AT')).toBe('0,2');
  });

  it('writes an amount the server reads back as the same', () => {
    expect(writeAmount(f('200'), 'de-AT')).toBe('200');
    expect(writeAmount(f('3/2'), 'de-AT')).toBe('1 1/2');
    expect(writeAmount(f('1/3'), 'de-AT')).toBe('1/3');
    expect(writeAmount(f('5/4'), 'de-AT')).toBe('1 1/4');
    expect(writeAmount(f('1/5'), 'de-AT')).toBe('0,2');
    expect(writeAmount(f('1/5'), 'en-GB')).toBe('0.2');
    expect(writeAmount(f('1/7'), 'de-AT')).toBe('1/7');
  });
});
