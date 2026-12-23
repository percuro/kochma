import { expect, test } from '@playwright/test';
import { axeViolations, createHousehold, createRecipe, openSetting, samplePhoto, stockUp } from './helpers';

test('move a household: its export becomes a new household, photos included', async ({ page, request, browser }) => {
  const { group } = await createHousehold(request);
  const recipe = await createRecipe(request, group.id);
  const added = await request.post(`/api/v1/groups/${group.id}/recipes/${recipe.id}/photos`, {
    data: await samplePhoto(browser),
    headers: { 'Content-Type': 'image/png' },
  });
  expect(added.status(), await added.text()).toBe(201);
  await stockUp(request, group.id, '1 kg Mehl');
  const exported = await (await request.get(`/api/v1/groups/${group.id}/export.json`)).body();
  const photos = await (await request.get(`/api/v1/groups/${group.id}/photos.zip`)).body();

  await page.goto('/profile');
  const create = await openSetting(page, /^Weiterer Haushalt/);
  await create.getByRole('button', { name: /^Aus einem Export übernehmen/ }).click();
  await page.getByLabel('Export-Datei (.json)').setInputFiles({ name: 'export.json', mimeType: 'application/json', buffer: exported });
  const preview = page.getByRole('status').filter({ hasText: group.name });
  await expect(preview).toContainText('1 Rezept,');
  await page.getByLabel(/Das Foto \(photos\.zip\)/).setInputFiles({ name: 'photos.zip', mimeType: 'application/zip', buffer: photos });
  expect(await axeViolations(page, 'household import with a preview')).toEqual([]);
  await page.getByRole('button', { name: 'Haushalt anlegen' }).click();

  await expect(page).toHaveURL(/\/g\/(\d+)\/household$/);
  const gid = Number(/\/g\/(\d+)\//.exec(page.url())![1]);
  expect(gid).not.toBe(group.id);
  const recipes = await (await request.get(`/api/v1/groups/${gid}/recipes`)).json();
  expect(recipes.map((r: { title: string; photo: string | null }) => [r.title, !!r.photo])).toEqual([['Shakshuka', true]]);
  const pantry = await (await request.get(`/api/v1/groups/${gid}/pantry`)).json();
  expect(pantry.products.map((p: { product: { name: string }; total: string }) => [p.product.name, p.total])).toEqual([['Mehl', '1000']]);
});
