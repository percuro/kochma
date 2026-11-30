import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { photosFromZip } from './household-import';

describe('photos of a household export', () => {
  it('goes to the new recipes in their order and skips what the file does not know', () => {
    const zip = zipSync({
      'recipe-12-2.jpg': strToU8('second'),
      'recipe-12-1.jpg': strToU8('first'),
      'recipe-7-1.png': strToU8('other'),
      'recipe-99-1.jpg': strToU8('gone'),
      'notes.txt': strToU8('not a photo'),
    });
    const { photos, unknown } = photosFromZip(zip, { '12': 40, '7': 41 });
    expect(photos.map((p) => [p.recipeId, p.name, p.photo.type])).toEqual([
      [40, 'recipe-12-1.jpg', 'image/jpeg'],
      [40, 'recipe-12-2.jpg', 'image/jpeg'],
      [41, 'recipe-7-1.png', 'image/png'],
    ]);
    expect(unknown).toBe(1);
  });
});
