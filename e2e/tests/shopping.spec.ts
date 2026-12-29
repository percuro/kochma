import { expect, test } from '@playwright/test';
import { addToList, axeViolations, confirmDialog, createHousehold, createRecipe, joinByInvite, samplePhoto, shoppingList } from './helpers';

test('type what is missing, tick it in the shop, clear what is done', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await page.goto(`/g/${group.id}/shopping`);
  await expect(page.getByText('Die Liste ist leer.')).toBeVisible();

  const line = page.getByLabel('Auf die Liste setzen');
  for (const text of ['2 l Milch', '500 g Mehl', '0,7 kg Mehl', 'Brot']) {
    await line.fill(text);
    await line.press('Enter');
  }
  // The same product with amounts that add up is one line
  const open = page.getByRole('region', { name: 'Einkaufsliste' }).getByRole('listitem');
  await expect(open).toHaveText(['Milch2 l', 'Mehl1200 g', 'Brot']);

  // The aisle is chosen once and remembered for the product
  await page.getByRole('button', { name: 'Milch ändern' }).click();
  await page.getByLabel('Eintrag').fill('3 l Milch, laktosefrei');
  await page.getByLabel('Abteilung').selectOption({ label: 'Kühlregal' });
  await page.getByRole('button', { name: 'Speichern' }).click();
  const chilled = page.getByRole('region', { name: 'Kühlregal' });
  await expect(chilled.getByRole('listitem')).toHaveText(['Milchlaktosefrei3 l']);
  await expect(page.getByRole('region', { name: 'Ohne Abteilung' }).getByRole('listitem')).toHaveCount(2);

  await page.getByRole('checkbox', { name: /Brot/ }).check();
  // Ticked, it stays where it was for a moment, then goes to what is done
  await expect(page.getByRole('region', { name: 'Ohne Abteilung' }).getByRole('checkbox', { name: /Brot/ })).toBeChecked();
  const done = page.getByRole('region', { name: 'Erledigt' });
  await expect(done.getByRole('listitem')).toHaveText(['Brot']);
  await expect(done.getByRole('checkbox')).toBeChecked();
  await page.getByRole('button', { name: 'Mehl ändern' }).click();
  await page.getByRole('button', { name: 'Entfernen', exact: true }).click();
  await page.getByRole('button', { name: 'Erledigte entfernen' }).click();
  await expect(done).toBeHidden();
  await expect.poll(async () => (await shoppingList(request, group.id)).map((item) => [item.amount, item.product.name])).toEqual([['3', 'Milch']]);

  // Milk goes to the chilled aisle right away the next time
  await page.getByRole('checkbox', { name: /Milch/ }).check();
  await page.getByRole('button', { name: 'Erledigte entfernen' }).click();
  await line.fill('Milch');
  await line.press('Enter');
  await expect(chilled.getByRole('listitem')).toHaveText(['Milch']);
});

test('two people shop from the same list', async ({ page, request, browser }) => {
  const { group } = await createHousehold(request);
  await addToList(request, group.id, 'Milch');
  await addToList(request, group.id, 'Brot');
  const other = await joinByInvite(browser, request, group.id, 'Sam');
  await page.goto(`/g/${group.id}/shopping`);
  await other.page.goto(`/g/${group.id}/shopping`);
  await expect(other.page.getByRole('checkbox', { name: /Milch/ })).toBeVisible();

  // What one ticks or adds, the other sees a few seconds later without doing anything
  await other.page.getByRole('checkbox', { name: /Milch/ }).check();
  await other.page.getByLabel('Auf die Liste setzen').fill('Käse');
  await other.page.getByLabel('Auf die Liste setzen').press('Enter');
  await expect(page.getByRole('region', { name: 'Erledigt' }).getByRole('listitem')).toHaveText(['Milch'], { timeout: 15_000 });
  await expect(page.getByRole('checkbox', { name: /Käse/ })).toBeVisible();

  await page.getByRole('checkbox', { name: /Brot/ }).check();
  await expect(other.page.getByRole('region', { name: 'Erledigt' }).getByRole('listitem')).toHaveCount(2, { timeout: 15_000 });
  await other.context.close();
});

test('without a connection the list keeps working and catches up afterwards', async ({ page, request, context }) => {
  const { group } = await createHousehold(request);
  await addToList(request, group.id, 'Milch');
  await addToList(request, group.id, 'Brot');
  await page.goto(`/g/${group.id}/shopping`);
  await expect(page.getByRole('checkbox', { name: /Milch/ })).toBeVisible();
  // The service worker has the app's files (it takes over from the next page load on), the offline cache has the list
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('app:cache')?.includes('Milch') ?? false)).toBe(true);

  await context.setOffline(true);
  await page.getByRole('checkbox', { name: /Milch/ }).check();
  await page.getByLabel('Auf die Liste setzen').fill('2 Zitronen');
  await page.getByLabel('Auf die Liste setzen').press('Enter');
  // Shown at once, and said to be waiting
  await expect(page.getByRole('region', { name: 'Erledigt' }).getByRole('listitem')).toHaveText(['Milch']);
  await expect(page.getByText('2 Zitronen')).toBeVisible();
  await expect(page.getByText('noch nicht gesendet')).toBeVisible();
  await expect(page.getByText('2 Änderungen warten auf diesem Gerät')).toBeVisible();
  expect((await shoppingList(request, group.id)).map((item) => [item.product.name, item.checked])).toEqual([['Milch', false], ['Brot', false]]);

  // Kept while the app is closed and opened again without a connection
  await page.reload();
  await expect(page.getByText('2 Zitronen')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Erledigt' }).getByRole('listitem')).toHaveText(['Milch']);

  await context.setOffline(false);
  await expect(page.getByText('noch nicht gesendet')).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole('region', { name: 'Einkaufsliste' }).getByRole('listitem')).toHaveText(['Brot', 'Zitronen2']);
  expect((await shoppingList(request, group.id)).map((item) => [item.product.name, item.amount, item.checked])).toEqual([
    ['Milch', null, true],
    ['Brot', null, false],
    ['Zitronen', '2', false],
  ]);
});

test('a line changed on another device is not overwritten without asking', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const milk = await addToList(request, group.id, '1 l Milch');
  await page.goto(`/g/${group.id}/shopping`);
  await page.getByRole('button', { name: 'Milch ändern' }).click();
  // Meanwhile someone else changes the same line
  const changed = await request.patch(`/api/v1/groups/${group.id}/shopping/${milk.id}`, { data: { text: '2 l Hafermilch', version: milk.version } });
  expect(changed.status()).toBe(200);

  await page.getByLabel('Eintrag').fill('3 l Milch');
  await page.getByRole('button', { name: 'Speichern' }).click();
  const refused = page.getByRole('alert').filter({ hasText: '„3 l Milch“ wurde nicht übernommen' });
  await expect(refused).toContainText('inzwischen auf einem anderen Gerät geändert');
  // The list shows what the other person wrote
  await expect(page.getByRole('region', { name: 'Einkaufsliste' }).getByRole('listitem')).toHaveText(['Hafermilch2 l']);
  expect((await shoppingList(request, group.id))[0].product.name).toBe('Hafermilch');

  await refused.getByRole('button', { name: 'Trotzdem übernehmen' }).click();
  await expect(refused).toBeHidden();
  await expect(page.getByRole('region', { name: 'Einkaufsliste' }).getByRole('listitem')).toHaveText(['Milch3 l']);
});

test('aisles in the order of the shop, and two names for one product', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await createRecipe(request, group.id, { title: 'Zwiebelkuchen', ingredients: [{ text: '1 kg Zwiebeln' }] });
  await addToList(request, group.id, '2 Speisezwiebel');
  await page.goto(`/g/${group.id}/shopping`);
  await page.getByRole('navigation', { name: 'Seiten' }).getByRole('link', { name: 'Mehr' }).click();
  await page.getByRole('link', { name: /^Geschäfte und Abteilungen/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Geschäfte und Abteilungen' })).toBeVisible();

  const aisles = page.locator('section', { has: page.getByRole('heading', { name: 'Abteilungen', exact: true }) }).getByRole('listitem');
  await expect(aisles.first()).toContainText('Obst und Gemüse');
  await page.getByRole('button', { name: 'Brot und Gebäck nach oben' }).click();
  await expect(aisles.first()).toContainText('Brot und Gebäck');
  await page.getByLabel('Neue Abteilung').fill('Drogerie');
  await page.getByLabel('Neue Abteilung').press('Enter');
  await expect(aisles.last()).toContainText('Drogerie');
  await page.getByRole('button', { name: 'Drogerie umbenennen oder entfernen' }).click();
  await page.getByRole('button', { name: 'Entfernen', exact: true }).click();
  await confirmDialog(page, 'Entfernen');
  await expect(aisles).toHaveCount(10);

  // "Speisezwiebel" and "Zwiebeln" are one thing: the products are kept in order under the household
  await page.getByRole('link', { name: 'Produkte und Einheiten' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Produkte und Einheiten' })).toBeVisible();
  await page.getByLabel('Abteilung von Zwiebeln').selectOption({ label: 'Obst und Gemüse' });
  await page.getByRole('button', { name: 'Speisezwiebel bearbeiten', exact: true }).click();
  await page.getByLabel('Zusammenführen mit').selectOption({ label: 'Zwiebeln' });
  await page.getByRole('button', { name: 'Zusammenführen', exact: true }).click();
  const products = page.getByRole('tabpanel').getByRole('listitem');
  await expect(products).toHaveCount(1);
  await expect(products).toContainText('Zwiebeln');
  const [item] = await shoppingList(request, group.id);
  expect([item.product.name, item.aisle_id !== null]).toEqual(['Zwiebeln', true]);

  // A product that is another one in the other number (left from before, or renamed into it) says so
  await addToList(request, group.id, 'Lauch');
  await page.reload();
  await page.getByRole('button', { name: 'Lauch bearbeiten', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('Zwiebel');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(products.filter({ hasText: 'gibt es auch als „Zwiebeln“' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Doppelt' }).click();
  await expect(products).toHaveCount(2);
  expect(await axeViolations(page, 'products that are there twice')).toEqual([]);
  await page.getByRole('button', { name: 'Zwiebel bearbeiten', exact: true }).click();
  await page.getByRole('button', { name: 'Mit „Zwiebeln“ zusammenführen' }).click();
  await expect(products).toHaveCount(1);
  const names = (await (await request.get(`/api/v1/groups/${group.id}/products`)).json()) as { name: string; singular: string; plural: string }[];
  expect(names.map((product) => [product.name, product.singular, product.plural])).toEqual([['Zwiebel', 'Zwiebel', 'Zwiebeln']]);
});

test('what was bought before is offered, and one tap puts it on the list', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const base = `/api/v1/groups/${group.id}/shopping`;
  for (const text of ['Milch', 'Milch', 'Mineralwasser']) {
    const item = await addToList(request, group.id, text);
    expect((await request.patch(`${base}/${item.id}`, { data: { checked: true } })).ok()).toBe(true);
    expect((await request.post(`${base}/clear-checked`)).ok()).toBe(true);
  }
  await page.goto(`/g/${group.id}/shopping`);
  const line = page.getByLabel('Auf die Liste setzen');
  await expect(line).toBeVisible();
  // Nothing in the way until the field is in use
  await expect(page.getByRole('group', { name: 'Oft gekauft' })).toHaveCount(0);
  await line.focus();
  const often = page.getByRole('group', { name: 'Oft gekauft' });
  // Bought once is not often
  await expect(often.getByRole('button')).toHaveText(['Milch']);
  await often.getByRole('button', { name: 'Milch' }).click();
  const open = page.getByRole('region', { name: 'Einkaufsliste' }).getByRole('listitem');
  await expect(open).toHaveText(['Milch']);
  // The field is ready for the next thing, and what is on the list is not offered again
  await expect(line).toBeFocused();
  await expect(often).toHaveCount(0);

  // While typing: what starts like it, with the amount as it was typed
  await line.fill('6 Mi');
  const offered = page.getByRole('group', { name: 'Vorschläge' });
  await expect(offered.getByRole('button')).toHaveText(['6 Milch', '6 Mineralwasser']);
  expect(await axeViolations(page, 'suggestions for the list')).toEqual([]);
  await offered.getByRole('button', { name: '6 Mineralwasser' }).click();
  await expect(open).toHaveText(['Milch', 'Mineralwasser6']);
  await expect(line).toHaveValue('');
});

test('a copied list is shown first and goes on as one step', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await page.goto(`/g/${group.id}/shopping`);
  const line = page.getByLabel('Auf die Liste setzen');
  await line.focus();
  await line.evaluate((field) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'Einkauf:\n- 2 l Milch\n- [ ] Brot\n- [x] Butter\n3. 6 Eier\n');
    field.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  });
  const several = page.getByRole('region', { name: 'Mehrere Einträge' });
  await expect(several.getByRole('listitem')).toHaveText(['2 l Milch', 'Brot', '6 Eier']);
  expect(await axeViolations(page, 'several lines at once')).toEqual([]);
  await several.getByRole('button', { name: 'Alle 3 eintragen' }).click();
  await expect(several).toHaveCount(0);
  await expect.poll(async () => (await shoppingList(request, group.id)).map((item) => item.product.name)).toEqual(['Milch', 'Brot', 'Eier']);

  // Spoken into the keyboard, with commas: the same, or left as one line
  await line.fill('Salz, Pfeffer, Senf');
  await line.press('Enter');
  await expect(several.getByRole('listitem')).toHaveText(['Salz', 'Pfeffer', 'Senf']);
  await several.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(line).toHaveValue('Salz, Pfeffer, Senf');
  expect(await shoppingList(request, group.id)).toHaveLength(3);
});

test('a photo at the entry shows whoever goes shopping which one it is', async ({ page, request, browser }) => {
  const { group } = await createHousehold(request);
  await addToList(request, group.id, 'Senf');
  await page.goto(`/g/${group.id}/shopping`);
  await page.getByRole('button', { name: 'Senf ändern' }).click();
  const photo = await samplePhoto(browser);
  await page.getByLabel('Foto, damit klar ist, welches').setInputFiles({ name: 'senf.png', mimeType: 'image/png', buffer: photo });
  await expect(page.getByLabel('Anderes Foto')).toBeVisible();
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(page.getByRole('region', { name: 'Einkaufsliste' }).getByRole('listitem').locator('img')).toBeVisible();
  // It belongs to the product: there again the next time
  await expect.poll(async () => !!(await shoppingList(request, group.id))[0].picture?.photo).toBe(true);
});

test('the app opens where it was used last; the name leads to the plan', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await page.goto(`/g/${group.id}/shopping`);
  await expect(page.getByRole('heading', { level: 1, name: 'Einkaufsliste' })).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL(new RegExp(`/g/${group.id}/shopping$`));
  await page.getByRole('banner').getByRole('link').first().click();
  await expect(page).toHaveURL(new RegExp(`/g/${group.id}/plan$`));
  await page.goto('/');
  await expect(page).toHaveURL(new RegExp(`/g/${group.id}/plan$`));
});

test('an invitation ends on the shopping list, on a phone with the way to the home screen', async ({ page, request, browser }, info) => {
  const { group } = await createHousehold(request);
  await addToList(request, group.id, 'Brot');
  const other = await joinByInvite(browser, request, group.id, 'Sam');
  await expect(other.page.getByRole('heading', { level: 1, name: 'Einkaufsliste' })).toBeVisible();
  await expect(other.page.getByRole('checkbox', { name: /Brot/ })).toBeVisible();
  const hint = other.page.getByRole('note').filter({ hasText: 'Home-Bildschirm' });
  if (info.project.name === 'iphone-webkit') {
    await expect(hint).toContainText('„Zum Home-Bildschirm“');
    await hint.getByRole('button', { name: 'Schließen' }).click();
    await expect(other.page).toHaveURL(new RegExp(`/g/${group.id}/shopping$`));
  }
  await expect(hint).toHaveCount(0);
  await other.context.close();
  // Who is there already is told nothing
  await page.goto(`/g/${group.id}/shopping`);
  await expect(page.getByRole('checkbox', { name: /Brot/ })).toBeVisible();
  await expect(page.getByRole('note').filter({ hasText: 'Home-Bildschirm' })).toHaveCount(0);
});

test('a new household starts with plan, recipes and the list; the pantry is switched on when it is wanted', async ({ page, request }) => {
  const { group } = await createHousehold(request, {});
  await createRecipe(request, group.id, { title: 'Palatschinken', ingredients: [{ text: '200 g Mehl' }] });
  await page.goto(`/g/${group.id}/plan`);
  const navigation = page.getByRole('navigation', { name: 'Seiten' });
  await expect(navigation.getByRole('link')).toHaveText(['Plan', 'Rezepte', 'Einkauf', 'Mehr']);
  // An old link to it leads to the week instead of an empty shelf
  await page.goto(`/g/${group.id}/pantry`);
  await expect(page).toHaveURL(new RegExp(`/g/${group.id}/plan$`));

  await navigation.getByRole('link', { name: 'Mehr' }).click();
  await page.getByRole('link', { name: /^Vorrat, Kosten, Nährwerte/ }).click();
  const parts = page.locator('dialog.sheet');
  await expect(parts.getByRole('checkbox')).toHaveCount(3);
  // Changes when the server has said yes, so not with check()
  await parts.getByRole('checkbox', { name: /^Vorrat/ }).click();
  await expect(parts.getByRole('checkbox', { name: /^Vorrat/ })).toBeChecked();
  expect(await axeViolations(page, 'parts of the household')).toEqual([]);
  await parts.getByRole('button', { name: 'Schließen' }).click();
  await expect(navigation.getByRole('link')).toHaveText(['Plan', 'Rezepte', 'Einkauf', 'Vorrat', 'Mehr']);
});
