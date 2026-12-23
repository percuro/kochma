import { expect, test } from '@playwright/test';
import { addToList, axeOfWholePage, axeViolations, createHousehold, createRecipe, openSetting, sheet as openSheet, stockOf } from './helpers';

const PANCAKES = {
  title: 'Palatschinken',
  servings: 4,
  ingredients: [{ text: '250 g Mehl' }, { text: '2 Eier' }, { text: '500 ml Milch' }, { text: '40 g Butter' }, { text: 'Salz' }],
  steps: ['Teig rühren und backen.'],
};

/** Money as the browser under test writes it for Austria ("€ 1,62"), whatever space it puts in between */
const euro = (amount: string) => new RegExp(`€\\s${amount}`);

test('what was paid when putting the shopping away says what a recipe, the week and the list cost', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const api = `/api/v1/groups/${group.id}`;
  const recipe = await createRecipe(request, group.id, PANCAKES);
  await page.emulateMedia({ reducedMotion: 'reduce' });

  // Without a price anywhere, costs are not mentioned
  await page.goto(`/g/${group.id}/recipes/${recipe.id}`);
  const line = page.locator('details.nutrition');
  await expect(line.locator('summary')).toContainText('Je Portion ca.');
  await expect(line.locator('summary')).not.toContainText('€');

  // Back from the shop: three lines in the cart, each with what it cost
  const bought = [];
  for (const text of ['1 kg Mehl', '10 Eier', '1 l Milch']) {
    const item = await addToList(request, group.id, text);
    expect((await request.patch(`${api}/shopping/${item.id}`, { data: { checked: true } })).ok()).toBe(true);
    bought.push(item);
  }
  await page.goto(`/g/${group.id}/shopping/put-away`);
  await page.getByLabel('Preis für Mehl').fill('1,29');
  await page.getByLabel('Preis für Eier').fill('3,49');
  await page.getByLabel('Preis für Milch').fill('zwei');
  // What is no price is said before anything is booked
  await expect(page.getByLabel('Preis für Milch')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: 'In den Vorrat buchen' })).toBeDisabled();
  await page.getByLabel('Preis für Milch').fill('1.19');
  expect(await axeOfWholePage(page, 'putting away with prices')).toEqual([]);
  await page.getByRole('button', { name: 'In den Vorrat buchen' }).click();
  await expect(page.getByText('Eingeräumt.')).toBeVisible();
  const flour = bought[0].product.id;
  await expect.poll(async () => ((await stockOf(request, group.id, flour)) as { price?: { cents: number } }).price?.cents).toBe(129);

  // The recipe: 250 g of flour 32.25, two eggs 69.8, half a litre of milk 59.5 make 1.62, a portion 40 cents
  await page.goto(`/g/${group.id}/recipes/${recipe.id}`);
  const summary = line.locator('summary');
  await expect(summary).toContainText(euro('0,40'));
  await summary.click();
  await expect(line).toContainText('Zutaten für 4 Portionen: ca.');
  await expect(line).toContainText(euro('1,62'));
  await expect(line).toContainText('3 von 4 Zutaten mit Preis');
  // Butter has no price yet, and says where to give one; salt is not missed
  const unpriced = line.getByRole('list', { name: 'Ohne Preis' }).getByRole('listitem');
  await expect(unpriced).toHaveCount(1);
  await expect(unpriced).toContainText('Butter');
  expect(await axeOfWholePage(page, 'recipe with its cost')).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('cost.png'), fullPage: true });

  // On the product's page: say what butter costs, for an amount in any unit
  await unpriced.getByRole('link', { name: 'Preis angeben' }).click();
  await expect(page.getByRole('heading', { name: 'Butter', level: 1 })).toBeVisible();
  const price = page.getByRole('region', { name: 'Preis', exact: true });
  await expect(price).toContainText('Noch kein Preis.');
  await price.getByLabel('Preis für Butter').fill('2,49');
  await price.getByLabel('Menge, für die der Preis gilt').fill('250');
  await price.getByLabel('Einheit').selectOption({ label: 'g' });
  await price.getByRole('button', { name: 'Speichern' }).click();
  await expect(price).toContainText(/Zuletzt €\s2,49 für 250 g/);
  expect(await axeOfWholePage(page, 'product with its price')).toEqual([]);
  // The flour's journal keeps what was paid
  await page.goto(`/g/${group.id}/pantry/${flour}`);
  await expect(page.getByRole('region', { name: 'Verlauf' })).toContainText(/€\s1,29 bezahlt/);
  await expect(page.getByRole('region', { name: 'Preis', exact: true })).toContainText(/Zuletzt €\s1,29 für 1 kg/);

  // The week: the recipe for eight is twice the recipe (40 g of butter now count: 2 × 2.02)
  const { today } = (await (await request.get(`/api/v1/groups/${group.id}`)).json()) as { today: string };
  const planned = await request.post(`${api}/plan/entries`, { data: { day: today, kind: 'recipe', recipe_id: recipe.id, servings: 8 } });
  expect(planned.status()).toBe(201);
  await page.goto(`/g/${group.id}/plan`);
  const week = page.locator('.week-cost');
  await expect(week).toContainText('Diese Woche ca.');
  await expect(week).toContainText(euro('4,03'));
  await expect(week).not.toContainText('Budget');

  // A budget for the week, set with the household: the week says when it is over it
  await page.goto(`/g/${group.id}/household`);
  const budget = await openSetting(page, /^Wochenbudget/);
  await budget.getByRole('textbox', { name: /^Wochenbudget/ }).fill('3,50');
  await budget.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Gespeichert')).toBeVisible();
  await expect(openSheet(page)).toHaveCount(0);
  await page.goto(`/g/${group.id}/plan`);
  await expect(week).toContainText(/von €\s3,50/);
  await expect(week).toContainText('über dem Budget');
  expect(await axeViolations(page, 'plan with its cost')).toEqual([]);

  // Suggesting a week can look at the price
  await page.getByRole('button', { name: 'Vorschlagen' }).click();
  const sheet = page.getByRole('dialog', { name: 'Woche vorschlagen' });
  await sheet.getByLabel('Günstig planen').check();
  expect(await axeViolations(page, 'proposal with the cheap switch')).toEqual([]);
  await sheet.getByRole('button', { name: 'Abbrechen' }).click();

  // The list: what is still to buy, by the last prices; a line without a price is named as such
  await addToList(request, group.id, '500 g Mehl');
  await addToList(request, group.id, '2 Zitronen');
  await page.goto(`/g/${group.id}/shopping`);
  const open = page.locator('.list-cost');
  await expect(open).toContainText('Noch offen: ca.');
  await expect(open).toContainText(euro('0,65'));
  await expect(open).toContainText('1 von 2 Einträgen mit Preis');
  // Ticked, the flour is no longer open, and nothing with a price is left
  await page.locator('.aisles').getByRole('checkbox', { name: /Mehl/ }).check();
  await expect(open).toBeHidden();
  expect(await axeViolations(page, 'list with its cost')).toEqual([]);
});
