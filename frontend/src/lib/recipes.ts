/** Recipes for display: lines, times, photos, and the times a step mentions. */
import { apiRequest, apiUrl } from './api';
import { parseFraction, scale, showAmount, valueOf, writeAmount, type Fraction } from './fraction';
import type { Ingredient, Photo, ProductRef, Unit } from './types';

/** The colour of a recipe's tile without a photo: one of four, the same for a recipe every time. */
export function tintOf(key: string | number): number {
  let hash = 0;
  for (const char of String(key)) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return Math.abs(hash) % 4;
}

/** Like the server (MAX_PHOTOS_PER_RECIPE). */
export const MAX_PHOTOS_PER_RECIPE = 5;

export function photoUrl(groupId: number, file: string, size: 'full' | 'small' = 'full'): string {
  return apiUrl(`/v1/groups/${groupId}/photos/${file}${size === 'small' ? '?size=small' : ''}`);
}

export function totalMinutes(recipe: { prep_minutes: number | null; cook_minutes: number | null }): number | null {
  const total = (recipe.prep_minutes ?? 0) + (recipe.cook_minutes ?? 0);
  return total > 0 ? total : null;
}

/**
 * The ingredients a step names, in the order of the recipe: by the product's name or one of its
 * forms, as whole words ("Zwiebeln" in "Die Zwiebeln würfeln"), or by the last word of a longer
 * name ("rote Zwiebel"). Parts of words do not count: "Öl" is not in "Olivenöl".
 */
export function stepIngredients<T extends Pick<Ingredient, 'product'>>(step: string, ingredients: T[]): T[] {
  const text = ` ${step.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  const named = (name: string | null | undefined) => {
    const words = (name ?? '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!words) return false;
    if (text.includes(` ${words} `)) return true;
    const last = words.split(' ').pop()!;
    return words.includes(' ') && last.length >= 4 && text.includes(` ${last} `);
  };
  return ingredients.filter(({ product }) => named(product.name) || named(product.singular) || named(product.plural));
}

export function unitName(unit: Unit | null, amount: Fraction | null): string {
  if (!unit) return '';
  return unit.plural && amount && valueOf(amount) > 1 ? unit.plural : unit.name;
}

/**
 * The product as the line needs it: "1 Apfel", "3 Äpfel", "500 g Äpfel". Only where the household
 * wrote both forms; without an amount, and for every other product, the name as it was first written.
 */
export function productName(product: ProductRef, amount: Fraction | null, unit: Unit | null): string {
  if (!amount || !product.singular || !product.plural) return product.name;
  return !unit && valueOf(amount) <= 1 ? product.singular : product.plural;
}

/** "200 g" / "1 ½ EL" / "" for an ingredient, scaled from ``base`` to ``servings`` portions. */
export function amountText(
  item: Pick<Ingredient, 'amount' | 'unit'>,
  locale: string,
  servings = 1,
  base = 1,
): string {
  const amount = parseFraction(item.amount);
  if (!amount) return '';
  const scaled = scale(amount, servings, base);
  return [showAmount(scaled, locale), unitName(item.unit, scaled)].filter(Boolean).join(' ');
}

/** The line as it is typed and as the server reads it back: "200 g Mehl, gesiebt". */
export function ingredientLine(item: Pick<Ingredient, 'amount' | 'unit' | 'product' | 'note'>, locale: string): string {
  const amount = parseFraction(item.amount);
  const head = [amount ? writeAmount(amount, locale) : '', unitName(item.unit, amount), productName(item.product, amount, item.unit)]
    .filter(Boolean)
    .join(' ');
  return item.note ? `${head}, ${item.note}` : head;
}

/** The product of an ingredient for the portions shown. */
export function ingredientName(item: Pick<Ingredient, 'amount' | 'unit' | 'product'>, servings = 1, base = 1): string {
  const amount = parseFraction(item.amount);
  return productName(item.product, amount ? scale(amount, servings, base) : null, item.unit);
}

/** Ingredients under their headings, in the order of the recipe. */
export function sections<T extends Pick<Ingredient, 'section'>>(ingredients: T[]): { title: string | null; items: T[] }[] {
  const result: { title: string | null; items: T[] }[] = [];
  for (const item of ingredients) {
    const last = result[result.length - 1];
    if (last && last.title === item.section) last.items.push(item);
    else result.push({ title: item.section, items: [item] });
  }
  return result;
}

const SECONDS: [RegExp, number][] = [
  [/^(?:sekunden?|sek|seconds?|secs?|s)$/i, 1],
  [/^(?:minuten?|min|minutes?|mins?)$/i, 60],
  [/^(?:stunden?|std|hours?|hrs?|h)$/i, 3600],
];
const DURATION = /(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|bis|to)\s*\d+(?:[.,]\d+)?)?\s*(sekunden?|sek\.?|seconds?|secs?|minuten?|min\.?|minutes?|mins?|stunden?|std\.?|hours?|hrs?|h)(?![a-zäöü])/gi;

export interface Duration {
  /** As the step writes it: "15 Minuten" */
  label: string;
  seconds: number;
}

/** The times a step mentions ("15 Minuten köcheln"); of a range ("8–10 Minuten") the shorter one. */
export function findDurations(step: string): Duration[] {
  const found: Duration[] = [];
  for (const match of step.matchAll(DURATION)) {
    const unit = match[2].replace('.', '');
    const factor = SECONDS.find(([pattern]) => pattern.test(unit))?.[1];
    const seconds = Math.round(Number(match[1].replace(',', '.')) * (factor ?? 0));
    if (seconds > 0 && seconds <= 24 * 3600 && !found.some((d) => d.seconds === seconds)) found.push({ label: match[0], seconds });
  }
  return found;
}

/** "1:05:00" or "12:30" */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const pad = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(s / 3600);
  return hours ? `${hours}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

// ---------- Photos: shrunk on the device before sending ----------

/** A phone photo has several MB; the server keeps 1600 px, so more is not worth sending. */
export const MAX_SIDE = 2000;
export const JPEG_QUALITY = 0.85;

/** Width and height that fit within ``max`` on the longer side, keeping the proportions; never larger. */
export function fitWithin(width: number, height: number, max = MAX_SIDE): { width: number; height: number } {
  const factor = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * factor)), height: Math.max(1, Math.round(height * factor)) };
}

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      // The photo's orientation (EXIF) is applied, so portrait shots stay upright
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // Older Safari: fall back to an <img>, which also applies the orientation
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A JPEG of at most MAX_SIDE pixels on the longer side; the file itself if the browser cannot read it. */
export async function shrinkImage(file: Blob): Promise<Blob> {
  let image;
  try {
    image = await decode(file);
  } catch {
    return file; // the server decides whether it is a photo
  }
  try {
    const size = fitWithin(image.width, image.height);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) return file;
    // Transparent areas (screenshots) become white instead of black
    context.fillStyle = '#fff';
    context.fillRect(0, 0, size.width, size.height);
    context.drawImage(image.source, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    return blob ?? file;
  } finally {
    image.close();
  }
}

/** Whose picture it is, sent along with one that is not the household's own. */
export interface PhotoCredit {
  credit: string | null;
  license: string | null;
  source_url: string | null;
}

export async function uploadPhoto(groupId: number, recipeId: number, photo: Blob, key: string, credit?: PhotoCredit): Promise<Photo> {
  const query = new URLSearchParams(Object.entries(credit ?? {}).filter((entry): entry is [string, string] => !!entry[1]));
  const suffix = query.size ? `?${query.toString()}` : '';
  const { data } = await apiRequest<Photo>(`/v1/groups/${groupId}/recipes/${recipeId}/photos${suffix}`, {
    method: 'POST',
    body: photo,
    headers: { 'Content-Type': photo.type || 'image/jpeg', 'Idempotency-Key': key },
  });
  return data;
}

export function newKey(): string {
  // randomUUID only exists on https (or localhost); a self-hosted instance may run on plain http
  const random = globalThis.crypto as Crypto & { randomUUID?: () => string };
  if (typeof random.randomUUID === 'function') return random.randomUUID();
  const bytes = new Uint8Array(16);
  random.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
