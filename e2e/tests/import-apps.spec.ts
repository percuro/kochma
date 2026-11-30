import { gzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { createHousehold, createRecipe, samplePhoto } from './helpers';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** A zip without compression, like a .paprikarecipes export (whose entries are gzipped themselves). */
function zip(files: Record<string, Buffer>): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const path = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(path.length, 26);
    parts.push(local, path, data);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(path.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, path);
    offset += local.length + path.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

const paprika = (recipe: object) => gzipSync(Buffer.from(JSON.stringify(recipe)));

test('recipes from a Paprika export, with their photo; what is there already is left out', async ({ page, request, browser }) => {
  const { group } = await createHousehold(request);
  await createRecipe(request, group.id, { title: 'Linsensuppe', ingredients: [{ text: '250 g Linsen' }], steps: [] });
  const photo = await samplePhoto(browser);
  const file = zip({
    'Zucchinipuffer.paprikarecipe': paprika({
      name: 'Zucchinipuffer',
      servings: '4 Portionen',
      prep_time: '20 mins',
      source: 'Kochseite',
      source_url: 'https://example.org/zucchini',
      categories: ['Vegetarisch'],
      ingredients: '400 g Zucchini\n2 Eier',
      directions: '1. Raffeln.\n2. Ausbacken.',
      photo_data: photo.toString('base64'),
    }),
    'Linsensuppe.paprikarecipe': paprika({ name: 'Linsensuppe', ingredients: '250 g rote Linsen', directions: 'Kochen.' }),
  });

  await page.goto(`/g/${group.id}/recipes/import?tab=app`);
  await page.getByLabel('Exportdatei wählen').setInputFiles({ name: 'Meine Rezepte.paprikarecipes', mimeType: 'application/zip', buffer: file });
  await expect(page.getByRole('heading', { name: '2 Rezepte aus Paprika' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Zucchinipuffer/ })).toBeChecked();
  const lentils = page.getByRole('checkbox', { name: /Linsensuppe/ });
  await expect(lentils).not.toBeChecked();
  await expect(page.getByRole('listitem').filter({ has: lentils })).toContainText('schon da');

  await page.getByRole('button', { name: '1 Rezept übernehmen' }).click();
  await expect(page.getByText('1 Rezept übernommen.')).toBeVisible();
  const recipes = (await (await request.get(`/api/v1/groups/${group.id}/recipes`)).json()) as { id: number; title: string; photo: string | null }[];
  expect(recipes.map((recipe) => recipe.title).sort()).toEqual(['Linsensuppe', 'Zucchinipuffer']);
  const zucchini = recipes.find((recipe) => recipe.title === 'Zucchinipuffer')!;
  expect(zucchini.photo).not.toBeNull();
  const read = await (await request.get(`/api/v1/groups/${group.id}/recipes/${zucchini.id}`)).json();
  expect(read).toMatchObject({ servings: 4, prep_minutes: 20, source_url: 'https://example.org/zucchini', source_name: 'Kochseite', tags: ['Vegetarisch'], steps: ['Raffeln.', 'Ausbacken.'] });
  expect(read.ingredients).toHaveLength(2);

  await page.getByRole('link', { name: 'Zu den Rezepten' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Rezepte' })).toBeVisible();
});

test('a file the app does not know says so', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await page.goto(`/g/${group.id}/recipes/import?tab=app`);
  await page.getByLabel('Exportdatei wählen').setInputFiles({ name: 'notizen.txt', mimeType: 'text/plain', buffer: Buffer.from('Einkaufen nicht vergessen') });
  await expect(page.getByRole('alert')).toContainText('Diese Datei kennt die App nicht');
});
