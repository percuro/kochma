/**
 * Amounts are exact fractions ("200", "3/2", "1/3"), like on the server: a third of a cup for
 * four, cooked for six, is exactly half a cup. Only what is shown is rounded.
 */
import type { Amount } from './types';

export interface Fraction {
  n: number;
  d: number;
}

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a || 1;
}

function reduced(n: number, d: number): Fraction {
  const divisor = gcd(Math.abs(n), Math.abs(d));
  return { n: n / divisor, d: d / divisor };
}

/** "3/2" or "200" as the server sends them; null for anything else. */
export function parseFraction(text: Amount | null | undefined): Fraction | null {
  const match = /^(\d+)(?:\/(\d+))?$/.exec(text ?? '');
  if (!match) return null;
  const d = Number(match[2] ?? 1);
  return d > 0 ? reduced(Number(match[1]), d) : null;
}

/** The amount for ``to`` portions of a recipe written for ``from``. */
export function scale(amount: Fraction, to: number, from: number): Fraction {
  return reduced(amount.n * to, amount.d * from);
}

export const valueOf = (amount: Fraction) => amount.n / amount.d;

const GLYPHS: Record<string, string> = { '1/2': '½', '1/3': '⅓', '2/3': '⅔', '1/4': '¼', '3/4': '¾', '1/8': '⅛', '3/8': '⅜', '5/8': '⅝', '7/8': '⅞' };

function decimal(value: number, locale: string): string {
  // Three significant digits are more than a kitchen measures: 1.33, 12.5, 333
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return new Intl.NumberFormat(locale, { maximumFractionDigits: digits, useGrouping: false }).format(value);
}

/** For reading: "200", "1 ½", "⅓", "1,33". */
export function showAmount(amount: Fraction, locale: string): string {
  if (amount.d === 1) return decimal(amount.n, locale);
  const whole = Math.floor(amount.n / amount.d);
  const glyph = GLYPHS[`${amount.n - whole * amount.d}/${amount.d}`];
  // Kitchen fractions only next to small numbers: "2 ½", but "12,5"
  if (glyph && whole < 10) return whole ? `${whole}\u202f${glyph}` : glyph;
  return decimal(valueOf(amount), locale);
}

/** For a text field, in a form the server reads back as the same amount: "200", "1 1/2", "1/3", "1,25". */
export function writeAmount(amount: Fraction, locale: string): string {
  if (amount.d === 1) return String(amount.n);
  const whole = Math.floor(amount.n / amount.d);
  const rest = amount.n - whole * amount.d;
  if ([2, 3, 4, 8].includes(amount.d)) return whole ? `${whole} ${rest}/${amount.d}` : `${rest}/${amount.d}`;
  const text = new Intl.NumberFormat(locale, { maximumFractionDigits: 4, useGrouping: false }).format(valueOf(amount));
  // Not a short decimal (1/7): written as the fraction it is
  return Number(text.replace(',', '.')) * amount.d === amount.n ? text : `${amount.n}/${amount.d}`;
}

/** Signed, as the pantry's journal sends a change: "-200", "3/2". */
export function parseSigned(text: Amount | null | undefined): Fraction | null {
  if (text?.startsWith('-')) {
    const positive = parseFraction(text.slice(1));
    return positive ? { n: -positive.n, d: positive.d } : null;
  }
  return parseFraction(text);
}

export const add = (a: Fraction, b: Fraction): Fraction => reduced(a.n * b.d + b.n * a.d, a.d * b.d);
export const subtract = (a: Fraction, b: Fraction): Fraction => reduced(a.n * b.d - b.n * a.d, a.d * b.d);
export const compare = (a: Fraction, b: Fraction): number => Math.sign(a.n * b.d - b.n * a.d);
export const ZERO: Fraction = { n: 0, d: 1 };

/** As the API takes an amount: "200", "3/2". */
export const toAmount = (amount: Fraction): Amount => (amount.d === 1 ? String(amount.n) : `${amount.n}/${amount.d}`);
