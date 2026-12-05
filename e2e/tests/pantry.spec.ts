import { expect, test } from '@playwright/test';
import { addToList, createHousehold, createRecipe, stockOf, stockUp } from './helpers';

test('book in, take out, undo', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await page.goto(`/g/${group.id}/pantry`);
  await expect(page.getByText('Noch nichts im Vorrat.')).toBeVisible();

  const line = page.getByLabel('In den Vorrat buchen');
  await line.fill('1 kg Mehl');
  await line.press('Enter');
  const row = page.getByRole('listitem').filter({ hasText: 'Mehl' });
  await expect(row).toContainText('1 kg');
  await expect(page.getByRole('status').filter({ hasText: 'Gebucht.' }).first()).toBeVisible();

  await row.getByRole('button', { name: 'Mehl entnehmen' }).click();
  await row.getByLabel('Menge').fill('250');
  await row.getByRole('button', { name: 'Entnehmen', exact: true }).click();
  await expect(row).toContainText('750 g');

  // The last booking can be taken back
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(row).toContainText('1 kg');
  const flour = (await (await request.get(`/api/v1/groups/${group.id}/pantry`)).json()).products[0].product.id;
  await expect.poll(async () => (await stockOf(request, group.id, flour)).total).toBe('1000');

  // The product page shows the entry and the history
  await row.getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mehl' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Verlauf' })).toContainText('rückgängig gemacht');
});

test('what was bought goes from the shopping list into the pantry', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const milk = await addToList(request, group.id, '2 l Milch');
  const eggs = await addToList(request, group.id, '6 Eier');
  await page.goto(`/g/${group.id}/shopping`);
  await page.getByRole('checkbox', { name: /Milch/ }).check();
  await page.getByRole('checkbox', { name: /Eier/ }).check();
  await expect(page.getByRole('status').filter({ hasText: '2 Artikel im Wagen' })).toBeVisible();
  await page.getByRole('link', { name: 'In den Vorrat' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'In den Vorrat buchen' })).toBeVisible();
  const milkRow = page.getByRole('listitem').filter({ hasText: 'Milch' });
  await milkRow.getByLabel('Ort', { exact: true }).selectOption({ label: 'Kühlschrank' });
  await page.getByRole('listitem').filter({ hasText: 'Eier' }).getByLabel('Eier', { exact: true }).selectOption({ label: 'Nicht jetzt' });
  await page.getByRole('button', { name: 'In den Vorrat buchen' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Einkaufsliste' })).toBeVisible();
  await expect.poll(async () => (await stockOf(request, group.id, milk.product.id)).total).toBe('2000');
  expect((await stockOf(request, group.id, eggs.product.id)).total).toBe('0');
  await expect(page.getByText('im Wagen')).toBeHidden();

  await page.goto(`/g/${group.id}/pantry`);
  const fridge = page.getByRole('region', { name: 'Kühlschrank' });
  await expect(fridge.getByRole('listitem')).toContainText(['Milch']);
  await expect(fridge.getByRole('listitem').first()).toContainText('2 l');
});

test('cooking takes what the recipe used from the pantry', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const flour = await stockUp(request, group.id, '1 kg Mehl');
  const milk = await stockUp(request, group.id, '200 ml Milch');
  const recipe = await createRecipe(request, group.id, {
    title: 'Palatschinken',
    servings: 4,
    ingredients: [{ text: '120 g Mehl' }, { text: '250 ml Milch' }, { text: '2 Eier' }],
    steps: ['Alles verrühren.'],
  });

  // The recipe says what is there, in words and with a symbol
  await page.goto(`/g/${group.id}/recipes/${recipe.id}`);
  await expect(page.getByRole('listitem').filter({ hasText: 'Mehl' })).toContainText('da');
  await expect(page.getByRole('listitem').filter({ hasText: 'Milch' })).toContainText('reicht nicht');

  await page.getByRole('link', { name: 'Kochen' }).click();
  await page.getByRole('button', { name: 'Fertig gekocht' }).click();
  const sheet = page.getByRole('region', { name: 'Aus dem Vorrat abbuchen' });
  await expect(sheet.getByRole('checkbox', { name: /Mehl/ })).toBeChecked();
  await sheet.getByLabel('Menge Mehl').fill('150');
  await sheet.getByRole('button', { name: 'Abbuchen und fertig' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Palatschinken' })).toBeVisible();
  await expect.poll(async () => (await stockOf(request, group.id, flour)).total).toBe('850');
  // Less milk was there than the recipe used: what was there is booked, never below zero
  expect((await stockOf(request, group.id, milk)).total).toBe('0');
  const journal = await (await request.get(`/api/v1/groups/${group.id}/pantry/log`)).json();
  expect(journal.lines.filter((line: { recipe_id: number | null }) => line.recipe_id === recipe.id)).toHaveLength(2);
  await expect(page.getByText(/zuletzt gekocht am/)).toBeVisible();
});

test('stocktaking books the difference', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const flour = await stockUp(request, group.id, '1 kg Mehl');
  await page.goto(`/g/${group.id}/pantry/inventory`);
  await page.getByLabel('Bestand von Mehl').fill('400');
  await page.getByRole('button', { name: 'Inventur buchen' }).click();
  await expect.poll(async () => (await stockOf(request, group.id, flour)).total).toBe('400');
});

test('a count made before someone else booked is not taken over without asking', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const flour = await stockUp(request, group.id, '1 kg Mehl');
  await page.goto(`/g/${group.id}/pantry/inventory`);
  await expect(page.getByLabel('Bestand von Mehl')).toBeVisible();
  // Meanwhile someone takes some out
  const used = await request.post(`/api/v1/groups/${group.id}/pantry/consume`, { data: { product_id: flour, amount: '100' } });
  expect(used.status()).toBe(200);

  await page.getByLabel('Bestand von Mehl').fill('500');
  await page.getByRole('button', { name: 'Inventur buchen' }).click();
  const refused = page.getByRole('alert').filter({ hasText: 'wurde nicht gebucht' });
  await expect(refused).toContainText('inzwischen auf einem anderen Gerät geändert');
  expect((await stockOf(request, group.id, flour)).total).toBe('900');

  await refused.getByRole('button', { name: 'Trotzdem übernehmen' }).click();
  await expect(refused).toBeHidden();
  await expect.poll(async () => (await stockOf(request, group.id, flour)).total).toBe('500');
});

test('without a connection bookings wait on the device and catch up afterwards', async ({ page, request, context }) => {
  const { group } = await createHousehold(request);
  const flour = await stockUp(request, group.id, '1 kg Mehl');
  await page.goto(`/g/${group.id}/pantry`);
  const row = page.getByRole('listitem').filter({ hasText: 'Mehl' });
  await expect(row).toContainText('1 kg');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('app:cache')?.includes('Mehl') ?? false)).toBe(true);

  await context.setOffline(true);
  await row.getByRole('button', { name: 'Mehl entnehmen' }).click();
  await row.getByLabel('Menge').fill('250');
  await row.getByRole('button', { name: 'Entnehmen', exact: true }).click();
  await expect(row).toContainText('750 g');
  await expect(row).toContainText('wartet auf Netz');
  await expect(page.getByText('1 Buchung wartet auf diesem Gerät')).toBeVisible();
  expect((await stockOf(request, group.id, flour)).total).toBe('1000');

  await context.setOffline(false);
  await expect(row).not.toContainText('wartet auf Netz', { timeout: 30_000 });
  await expect.poll(async () => (await stockOf(request, group.id, flour)).total).toBe('750');
});
