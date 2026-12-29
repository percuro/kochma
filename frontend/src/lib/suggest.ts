/**
 * What the household has bought before, offered while a line for the shopping list is typed, and
 * a pasted or dictated list taken apart. Both on the device: nothing is asked for per key press.
 */
import type { Product, Unit } from './types';

export interface Suggestion {
  /** The product */
  id: number;
  name: string;
  /** The line it stands for, with the amount typed before it: "2 l Milch" */
  line: string;
}

const AMOUNT = /^\s*(?:\d+(?:[.,/]\d+)?|[½⅓⅔¼¾⅛])(?:\s*(?:[-–]|x|×)?\s*(?:\d+(?:[.,/]\d+)?|[½⅓⅔¼¾⅛]))*\s*/i;

/** "2 l Mil" -> ["2 l ", "Mil"]: the amount and its unit stay as they were typed. */
export function splitTyped(text: string, units: Unit[]): [string, string] {
  const amount = AMOUNT.exec(text)?.[0] ?? '';
  const rest = text.slice(amount.length);
  const space = rest.search(/\s/);
  if (!amount || space < 0) return [amount, rest];
  const word = rest.slice(0, space).replace(/\.$/, '').toLocaleLowerCase();
  const known = units.some((unit) => unit.name.toLocaleLowerCase() === word || unit.plural?.toLocaleLowerCase() === word);
  if (!known) return [amount, rest];
  const after = rest.slice(space).search(/\S/);
  const end = after < 0 ? rest.length : space + after;
  return [amount + rest.slice(0, end), rest.slice(end)];
}

/** 0 = the name starts with it, 1 = a word in the name does, null = not in it. */
function place(name: string, word: string): 0 | 1 | null {
  const low = name.toLocaleLowerCase();
  if (low.startsWith(word)) return 0;
  return low.split(/[\s\-/(]+/).some((part) => part.startsWith(word)) ? 1 : null;
}

const often = (a: Product, b: Product) =>
  (b.times_bought ?? 0) - (a.times_bought ?? 0) || b.recipes - a.recipes || a.name.localeCompare(b.name);

/** Products that fit what is being typed, the most likely first. */
export function suggestions(text: string, products: Product[], units: Unit[], limit = 6): Suggestion[] {
  const [before, typed] = splitTyped(text, units);
  const word = typed.trim().toLocaleLowerCase();
  if (!word) return [];
  return products
    .map((product) => ({ product, at: place(product.name, word) }))
    // The whole name is typed already: Enter does the same
    .filter((entry) => entry.at !== null && entry.product.name.toLocaleLowerCase() !== word)
    .sort((a, b) => a.at! - b.at! || often(a.product, b.product))
    .slice(0, limit)
    .map(({ product }) => ({ id: product.id, name: product.name, line: `${before}${product.name}` }));
}

/** Bought at least twice and not on the list now: one tap puts it there. */
export function boughtOften(products: Product[], onList: ReadonlySet<number>, limit = 10): Suggestion[] {
  return products
    .filter((product) => (product.times_bought ?? 0) >= 2 && !onList.has(product.id))
    .sort(often)
    .slice(0, limit)
    .map((product) => ({ id: product.id, name: product.name, line: product.name }));
}

const MOST = 60;
const LONGEST = 300;
// "- Milch", "• Milch", "[ ] Milch", "- [ ] Milch", "1. Milch"
const BULLET = /^\s*(?:[-*•–·◦]\s*)?(?:\[ ?\]|☐|□|\d{1,2}[.)](?=\s))?\s*/;
const TICKED = /^\s*(?:[-*•–·◦]\s*)?(?:\[[xX✓]\]|☑|☒|✅|✓|✔)/;

/**
 * Several things in one text: a list copied from a message or a note, or "Milch, Brot, Butter"
 * spoken into the field. Null when it is one line. Two pieces stay one ("Tomaten, gehackt"),
 * and so does a comma inside a number ("1,5 l Milch").
 */
export function severalLines(text: string): string[] | null {
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  const many = lines.length > 1;
  const pieces = many
    // What was ticked off there and headings ("Einkauf:") are left out
    ? lines.filter((line) => !TICKED.test(line) && !/:\s*$/.test(line)).map((line) => line.replace(BULLET, ''))
    : text.split(/[,;](?!\d)/);
  const found = pieces.map((piece) => piece.trim().slice(0, LONGEST)).filter(Boolean).slice(0, MOST);
  return found.length >= (many ? 2 : 3) ? found : null;
}
