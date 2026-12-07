import { expect, test } from '@playwright/test';
import { axeOfWholePage, createHousehold, samplePhoto, stockOf, stockUp } from './helpers';

test('the pantry as tiles: each product with a picture, an emoji or a photo of one\'s own choice', async ({ page, request, browser }) => {
  const { group } = await createHousehold(request);
  const tomorrow = new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10);
  await stockUp(request, group.id, '250 g Butter', { best_before: tomorrow });
  const biscuits = await stockUp(request, group.id, '1 Packung Butterkekse');
  const picture = async () => ((await stockOf(request, group.id, biscuits)) as unknown as { picture: { emoji: string | null; chosen: boolean; photo: string | null } }).picture;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/g/${group.id}/pantry`);

  // The list to begin with; the tiles are a choice of this device
  const view = page.getByRole('group', { name: 'Ansicht' });
  await expect(view.getByRole('button', { name: 'Liste' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.tiles')).toHaveCount(0);
  await view.getByRole('button', { name: 'Kacheln' }).click();

  // Butter is a food the app knows: its emoji, what is there, and that it runs out
  const butter = page.getByRole('link', { name: /^Butter 250 g/ });
  await expect(butter.locator('.picture')).toHaveAttribute('data-glyph', '🧈');
  await expect(butter.locator('.tile-note.warn')).toBeVisible();
  // "Butterkekse" is no butter (parts of words never count): its first letter
  const tile = page.getByRole('link', { name: /^Butterkekse/ });
  await expect(tile.locator('.picture')).toHaveAttribute('data-glyph', 'B');
  await expect(tile).toContainText('1 Packung');
  expect(await axeOfWholePage(page, 'pantry as tiles')).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('tiles.png'), fullPage: true });

  await page.reload();
  await expect(view.getByRole('button', { name: 'Kacheln' })).toHaveAttribute('aria-pressed', 'true');

  // A tile opens its product; there the household chooses an emoji
  await tile.click();
  await expect(page.getByRole('heading', { name: 'Butterkekse', level: 1 })).toBeVisible();
  const section = page.getByRole('region', { name: 'Bild' });
  await expect(section).toContainText('Zu diesem Namen gibt es kein Emoji.');
  await section.getByText('Emoji wählen').click();
  await section.getByRole('group', { name: 'Emoji zur Auswahl' }).getByRole('button', { name: '🍪' }).click();
  await expect(section.locator('.picture')).toHaveAttribute('data-glyph', '🍪');
  await expect(section).toContainText('selbst gewählt');
  expect(await picture()).toEqual({ emoji: '🍪', chosen: true, photo: null });
  // Any other emoji can be typed; what is no emoji is refused
  await section.getByLabel('Anderes Emoji').fill('Keks');
  await section.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(section.getByRole('alert')).toBeVisible();
  await section.getByLabel('Anderes Emoji').fill('🥠');
  await section.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(section.locator('.picture')).toHaveAttribute('data-glyph', '🥠');
  expect(await axeOfWholePage(page, 'product with its picture')).toEqual([]);

  // A photo of one's own comes before the emoji, here and on the tile
  const png = await samplePhoto(browser);
  await section.getByLabel('Eigenes Foto').setInputFiles({ name: 'kekse.png', mimeType: 'image/png', buffer: png });
  await expect(section.locator('.picture img')).toBeVisible();
  await expect.poll(async () => (await picture()).photo).toMatch(/^[0-9a-f]{32}\.jpg$/);
  await page.goto(`/g/${group.id}/pantry`);
  const shown = tile.locator('.picture img');
  await expect(shown).toBeVisible();
  await expect.poll(() => shown.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);

  // Without the photo the chosen emoji is back; "by the name again" takes that away as well
  await tile.click();
  await section.getByRole('button', { name: 'Foto entfernen' }).click();
  await expect(section.locator('.picture')).toHaveAttribute('data-glyph', '🥠');
  await section.getByText('Emoji wählen').click();
  await section.getByRole('button', { name: 'Wieder nach dem Namen' }).click();
  await expect(section.locator('.picture')).toHaveAttribute('data-glyph', 'B');
  expect(await picture()).toEqual({ emoji: null, chosen: false, photo: null });
});
