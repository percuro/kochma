/**
 * Moving a household: the export file goes to the server, which makes a new household of it and
 * answers which recipe of the file became which. The photos (photos.zip, "recipe-12-1.jpg") are
 * read here and uploaded one by one, like any photo: no large upload, and a repeat after a
 * broken connection does not add a photo twice (each has its own Idempotency-Key).
 */
import { unzipSync } from 'fflate';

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
}

export interface PhotoToUpload {
  recipeId: number;
  name: string;
  photo: Blob;
}

const NAME = /(?:^|\/)recipe-(\d+)-(\d+)\.(jpe?g|png|webp|avif)$/i;
const TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif' };

/** The photos of photos.zip for the recipes of the new household, in the order of each recipe. */
export function photosFromZip(data: Uint8Array, recipes: Record<string, number>): { photos: PhotoToUpload[]; unknown: number } {
  const files = unzipSync(data);
  const found: { recipeId: number; number: number; name: string; photo: Blob }[] = [];
  let unknown = 0;
  for (const [name, bytes] of Object.entries(files)) {
    const match = NAME.exec(name);
    if (!match) continue;
    const recipeId = recipes[match[1]];
    if (recipeId === undefined) {
      unknown += 1;
      continue;
    }
    const type = TYPES[match[3].toLowerCase()] ?? 'image/jpeg';
    found.push({ recipeId, number: Number(match[2]), name, photo: new Blob([bytes.slice()], { type }) });
  }
  found.sort((a, b) => a.recipeId - b.recipeId || a.number - b.number);
  return { photos: found.map(({ recipeId, name, photo }) => ({ recipeId, name, photo })), unknown };
}
