/** The pantry for display: amounts in a readable unit, dates, the gauge, and what a recipe has. */
import { compare, parseFraction, scale, showAmount, ZERO, type Fraction } from './fraction';
import { unitName } from './recipes';
import { isLocal } from './shopping-outbox';
import type { Ingredient, PantryProduct, ShoppingItem, StockEntry, Unit } from './types';

/** Grams and millilitres from a thousand on read better as kilograms and litres. */
const BIGGER: Record<string, string> = { g: 'kg', ml: 'l' };

/** "1,5 kg", "250 g", "6 Stück" (pieces have no unit). */
export function stockText(amount: Fraction | null, unit: Unit | null, locale: string, piece: string): string {
  if (!amount) return '';
  const bigger = unit ? BIGGER[unit.name] : undefined;
  if (bigger && amount.n / amount.d >= 1000) {
    return `${showAmount({ n: amount.n, d: amount.d * 1000 }, locale)} ${bigger}`;
  }
  return [showAmount(amount, locale), unit ? unitName(unit, amount) : piece].filter(Boolean).join(' ');
}

/** How full the gauge is, 0 to 1: against the minimum, or against what was bought. */
export function level(product: PantryProduct): number {
  if (product.presence_only) return product.present ? 1 : 0;
  const total = parseFraction(product.total) ?? ZERO;
  const against = parseFraction(product.min_amount) ?? parseFraction(product.bought);
  if (!against || against.n === 0) return total.n > 0 ? 1 : 0;
  return Math.max(0, Math.min(1, total.n / total.d / (against.n / against.d)));
}

/** The first date anything of the product runs out. */
export function nextDate(entries: StockEntry[]): string | null {
  const dates = entries.map((entry) => entry.best_before).filter((date): date is string => !!date).sort();
  return dates[0] ?? null;
}

/** Days from ``today`` to an ISO date (negative: past). */
export function daysUntil(date: string, today: Date = new Date()): number {
  const [y, m, d] = date.split('-').map(Number);
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((Date.UTC(y, m - 1, d) - start) / 86_400_000);
}

export type Coverage = 'enough' | 'short' | 'missing' | null;

/** Whether the pantry has what an ingredient needs for ``servings`` (null: it does not keep count). */
export function coverage(item: Pick<Ingredient, 'amount' | 'stock'>, servings: number, base: number): Coverage {
  const stock = item.stock;
  if (!stock) return null;
  if (!stock.present) return 'missing';
  const amount = parseFraction(item.amount);
  const available = parseFraction(stock.available);
  if (!amount || !available) return 'enough';
  if (compare(available, scale(amount, servings, base)) >= 0) return 'enough';
  return available.n > 0 ? 'short' : 'missing';
}

/** The units an amount of a product can be given in: its own stock unit first, then its own units, then the same kind. */
export function unitChoices(product: Pick<PantryProduct, 'unit' | 'units'>, all: Unit[]): { id: number | null; name: string }[] {
  const choices: { id: number | null; name: string }[] = [{ id: product.unit?.id ?? null, name: product.unit?.name ?? '' }];
  const seen = new Set<number | null>([product.unit?.id ?? null]);
  for (const own of product.units) {
    if (!seen.has(own.unit.id)) choices.push({ id: own.unit.id, name: own.unit.name });
    seen.add(own.unit.id);
  }
  const kind = product.unit?.kind;
  if (kind && kind !== 'count') {
    for (const unit of all) {
      if (unit.kind === kind && unit.factor && !seen.has(unit.id)) choices.push({ id: unit.id, name: unit.name });
      seen.add(unit.id);
    }
  }
  return choices;
}

/** "200", "1,5", "1/2", "1 1/2": what the server reads as an amount above zero. */
export const isAmount = (text: string) => /^(\d{1,7}([.,]\d{1,6})?|\d{1,7}\s*\/\s*\d{1,5}|\d{1,7}\s+\d{1,5}\s*\/\s*\d{1,5})$/.test(text.trim()) && !/^0+([.,]0+)?$/.test(text.trim());

/** Where a product is shown: the place of what is used first, else its usual place. */
export function placeOf(product: PantryProduct): number | null {
  return product.entries[0]?.location_id ?? product.location_id ?? null;
}

/** Ticked lines whose product the pantry may keep: what is in the cart. */
export const inCart = (items: ShoppingItem[]) =>
  items.filter((item) => item.checked && !item.stocked && item.tracked !== false && !isLocal(item));
