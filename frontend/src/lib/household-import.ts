/**
 * Moving a household: the export file goes to the server, which makes a new household of it and
 * answers which recipe of the file became which. The photos (photos.zip, "recipe-12-1.jpg") are
 * read here and uploaded one by one, like any photo: no large upload, and a repeat after a
 * broken connection does not add a photo twice (each has its own Idempotency-Key).
 */
import { unzipSync } from 'fflate';
import type { PhotoCredit } from './recipes';

export interface ImportCounts {
  recipes: number;
  photos: number;
  products: number;
  stock: number;
  shopping: number;
  plan: number;
}

export interface ImportPreview {
  name: string;
  app_version: string | null;
  exported_at: string | null;
  counts: ImportCounts;
  ratings_left_out: number;
}

export interface ImportDone {
  group_id: number;
  counts: ImportCounts;
  /** Recipe id in the file -> id in the new household */
  recipes: Record<string, number>;
  /** "<recipe id in the file>-<number>" as in photos.zip -> whose picture it is */
  photo_credits?: Record<string, PhotoCredit>;
  /** Product id in the file -> id in the new household, for the products with a photo of their own */
  products?: Record<string, number>;
}

export interface PhotoToUpload {
  /** The recipe the photo belongs to; 0 for the photo of a product */
  recipeId: number;
  /** The product whose own photo it is ("product-7.jpg") */
  productId?: number;
  name: string;
  photo: Blob;
  /** "<recipe id in the file>-<number>": finds its credit in ImportDone.photo_credits */
  key: string;
}

const NAME = /(?:^|\/)recipe-(\d+)-(\d+)\.(jpe?g|png|webp|avif)$/i;
const PRODUCT = /(?:^|\/)product-(\d+)\.(jpe?g|png|webp|avif)$/i;
const TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif' };

/** The photos of photos.zip for the recipes of the new household, in the order of each recipe, then those of its products. */
export function photosFromZip(data: Uint8Array, recipes: Record<string, number>, products: Record<string, number> = {}): { photos: PhotoToUpload[]; unknown: number } {
  const files = unzipSync(data);
  const found: { recipeId: number; number: number; name: string; photo: Blob; key: string }[] = [];
  const own: PhotoToUpload[] = [];
  let unknown = 0;
  for (const [name, bytes] of Object.entries(files)) {
    const product = PRODUCT.exec(name);
    if (product) {
      const productId = products[product[1]];
      if (productId === undefined) unknown += 1;
      else own.push({ recipeId: 0, productId, name, photo: new Blob([bytes.slice()], { type: TYPES[product[2].toLowerCase()] ?? 'image/jpeg' }), key: `product-${product[1]}` });
      continue;
    }
    const match = NAME.exec(name);
    if (!match) continue;
    const recipeId = recipes[match[1]];
    if (recipeId === undefined) {
      unknown += 1;
      continue;
    }
    const type = TYPES[match[3].toLowerCase()] ?? 'image/jpeg';
    found.push({ recipeId, number: Number(match[2]), name, photo: new Blob([bytes.slice()], { type }), key: `${match[1]}-${match[2]}` });
  }
  found.sort((a, b) => a.recipeId - b.recipeId || a.number - b.number);
  own.sort((a, b) => (a.productId ?? 0) - (b.productId ?? 0));
  return { photos: [...found.map(({ recipeId, name, photo, key }) => ({ recipeId, name, photo, key })), ...own], unknown };
}
