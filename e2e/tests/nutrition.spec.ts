import { expect, test } from '@playwright/test';
import { axeOfWholePage, axeViolations, createHousehold, createRecipe } from './helpers';

const STEW = {
  title: 'Rehragout',
  servings: 4,
  ingredients: [
    { text: '800 g Rehrücken' },
    { text: '2 Zwiebeln' },
    { text: '2 EL Olivenöl' },
    { text: '250 ml Rotwein' },
    { text: '1 Becher Sauerrahm' },
    { text: '3 Lorbeerblätter' },
    { text: 'Salz' },
  ],
  steps: ['Alles schmoren.'],
};

test('a recipe says what a portion holds, names what it left out, and counts it once the food is chosen', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const recipe = await createRecipe(request, group.id, STEW);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/g/${group.id}/recipes/${recipe.id}`);

  // One calm line under the ingredients: onions, oil, wine and sour cream count, bay leaves are nothing
  const line = page.locator('details.nutrition');
  const summary = line.locator('summary');
  await expect(summary).toContainText('Je Portion ca. 182 kcal');
  await expect(summary).toContainText('5 von 6 Zutaten gerechnet');
  await expect(line.getByRole('table')).toBeHidden();
  await summary.click();
  const table = line.getByRole('table', { name: 'Je Portion' });
  await expect(table.getByRole('row', { name: /^Energie/ })).toContainText('182 kcal');
  await expect(table.getByRole('row')).toHaveCount(8);
  // What was left out, by name and with the reason; salt without an amount is to taste
  const left = line.getByRole('listitem').filter({ hasText: 'Rehrücken' });
  await expect(left).toContainText('kein Lebensmittel zugeordnet');
  await expect(line).toContainText('Nach Geschmack, nicht mitgerechnet: Salz');
  await expect(line).toContainText('Bundeslebensmittelschlüssel 4.0, Max Rubner-Institut (CC BY 4.0)');
  expect(await axeViolations(page, 'recipe with its nutrition values')).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('nutrition.png'), fullPage: true });

  // From there to the products: choose the food once
  await left.getByRole('link', { name: 'Zuordnen' }).click();
  await expect(page.getByRole('heading', { name: 'Produkte und Einheiten', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Ohne Nährwerte' }).click();
  await expect(page.locator('.list > .row .title')).toHaveText(['Rehrücken']);
  await page.getByRole('button', { name: /Rehrücken .*bearbeiten|bearbeiten.*Rehrücken/ }).click();
  const food = page.getByRole('group', { name: /^Nährwerte/ });
  await expect(food).toContainText('Kein Lebensmittel zugeordnet');
  await food.getByRole('button', { name: 'Lebensmittel wählen' }).click();
  const search = food.getByRole('searchbox', { name: 'Im Bundeslebensmittelschlüssel suchen' });
  // The search starts from the product's name: that finds the cake of the same name, not the meat
  await expect(search).toHaveValue('Rehrücken');
  const hits = food.getByRole('list', { name: 'Gefundene Lebensmittel' });
  await expect(hits.getByRole('button').first()).toContainText('Rehrücken (Wiener Boden hell)');
  await search.fill('qqqq');
  await expect(food.getByRole('status')).toHaveText('Nichts gefunden.');
  await search.fill('reh rücken');
  await expect(hits.getByRole('button').first()).toContainText('Reh Rücken, roh');
  expect(await axeOfWholePage(page, 'choosing the food of a product')).toEqual([]);
  await hits.getByRole('button', { name: /^Reh Rücken, roh/ }).click();
  await expect(food).toContainText(/Reh Rücken, roh · \d+ kcal je 100 g/);
  // The product stays in view while it is open, though it no longer fits the filter
  await expect(food.getByRole('button', { name: 'Lebensmittel wählen' })).toBeVisible();
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(page.getByText('Rehrücken')).toHaveCount(0);

  // Back at the recipe everything is counted
  await page.goto(`/g/${group.id}/recipes/${recipe.id}`);
  await expect(summary).toContainText('Je Portion ca.');
  await expect(summary).not.toContainText('Zutaten gerechnet');
  await expect(summary).not.toContainText('182 kcal');
});
