import { describe, expect, it } from 'vitest';
import { createMoney, isMoney, parseMoney } from './money';

describe('money', () => {
  it('reads what a person types as a price', () => {
    expect(parseMoney('2,49')).toBe(249);
    expect(parseMoney('2.5')).toBe(250);
    expect(parseMoney(' 3 ')).toBe(300);
    expect(parseMoney('0,05')).toBe(5);
    expect(parseMoney('1234,00')).toBe(123400);
  });

  it('refuses what is no price', () => {
    for (const text of ['', 'abc', '-1', '2,499', '1.234,50', '2,', ',5']) expect(parseMoney(text)).toBeNull();
    expect(isMoney('')).toBe(true);
    expect(isMoney('2,49')).toBe(true);
    expect(isMoney('zwei')).toBe(false);
  });

  it('stops where the server stops', () => {
    expect(parseMoney('100000')).toBe(10000000);
    expect(parseMoney('100000,01')).toBeNull();
    expect(isMoney('150000')).toBe(false);
  });

  it('shows hundredths in the currency of the household', () => {
    const euro = createMoney('EUR', 'de-AT');
    expect(euro.format(249).replace(/\s/g, ' ')).toBe('€ 2,49');
    expect(euro.write(250)).toBe('2,50');
    expect(euro.symbol).toBe('€');
    expect(createMoney('CHF', 'de-CH').symbol).toBe('CHF');
    expect(createMoney('GBP', 'en-GB').format(1999)).toBe('£19.99');
    // A whole amount without hundredths; a part of one keeps both digits
    expect(euro.format(9000).replace(/\s/g, ' ')).toBe('€ 90');
    expect(euro.format(190).replace(/\s/g, ' ')).toBe('€ 1,90');
    expect(euro.write(9000)).toBe('90,00');
  });
});
