import { expect, test } from '@playwright/test';
import { addToList, createHousehold, createRecipe } from './helpers';

test('an own unit, two names for the same unit merged, and a product told its groups', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const g = `/g/${group.id}`;
  await page.goto(`${g}/household`);
  await page.getByRole('link', { name: 'Produkte und Einheiten' }).click();
  await expect(page.getByRole('heading', { name: 'Produkte und Einheiten', level: 1 })).toBeVisible();

  // A unit of the household's own, then a line that uses it
  await page.getByRole('tab', { name: 'Einheiten' }).click();
  const fresh = page.locator('section', { has: page.getByRole('heading', { name: 'Neue Einheit' }) });
  await fresh.getByLabel('Name', { exact: true }).fill('Kugel');
  await fresh.getByLabel(/^Mehrzahl/).fill('Kugeln');
  await fresh.getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(page.getByText('Kugel / Kugeln')).toBeVisible();
  await createRecipe(request, group.id, { title: 'Eisbecher', servings: 2, ingredients: [{ text: '3 Kugeln Vanilleeis' }], steps: [] });

  // "Stk" written by someone, merged into "Stück"
  await fresh.getByLabel('Name', { exact: true }).fill('Stk');
  await fresh.getByRole('button', { name: 'Hinzufügen' }).click();
  await addToList(request, group.id, '2 Stk Zitronen');
  await page.reload();
  await page.getByRole('button', { name: 'Stk bearbeiten' }).click();
  await page.getByLabel(/^Zusammenführen mit/).selectOption({ label: 'Stück' });
  await page.getByRole('button', { name: 'Zusammenführen' }).click();
  await expect(page.getByRole('button', { name: 'Stk bearbeiten' })).toBeHidden();
  // The sheet closes before the server has answered: wait for the merge
  type ShoppingList = { items: { unit: { name: string } | null }[] };
  await expect
    .poll(async () => ((await (await request.get(`/api/v1/groups/${group.id}/shopping`)).json()) as ShoppingList).items[0].unit?.name)
    .toBe('Stück');

  // The name says milk, the household knows better (theirs are baked without): said once, it stays so
  await createRecipe(request, group.id, { title: 'Jause', servings: 1, ingredients: [{ text: '2 Milchbrötchen' }], steps: [] });
  await page.getByRole('tab', { name: 'Produkte' }).click();
  await page.getByRole('button', { name: 'Milchbrötchen bearbeiten' }).click();
  await expect(page.getByRole('button', { name: 'Milch' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Milch' }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('button', { name: 'Milchbrötchen bearbeiten' })).toBeVisible();
  type Listed = { name: string; food_groups: string[]; food_groups_set: boolean };
  const rolls = async () =>
    ((await (await request.get(`/api/v1/groups/${group.id}/products`)).json()) as Listed[]).find((product) => product.name === 'Milchbrötchen');
  await expect.poll(rolls).toMatchObject({ food_groups: ['gluten'], food_groups_set: true });
});
