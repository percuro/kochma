import { expect, test } from '@playwright/test';
import { createHousehold, createRecipe } from './helpers';

test('a child who must not eat mushrooms: recipes say so, the filter leaves them out, planning asks', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const g = `/g/${group.id}`;
  const risotto = await createRecipe(request, group.id, {
    title: 'Pilzrisotto', servings: 4, ingredients: [{ text: '300 g Champignons' }, { text: '200 g Reis' }], steps: [],
  });
  await createRecipe(request, group.id, { title: 'Tomatensuppe', servings: 4, ingredients: [{ text: '1 kg Tomaten' }], steps: [] });

  await page.goto(`${g}/household`);
  await page.getByRole('link', { name: 'Wer isst mit' }).click();
  await page.getByLabel('Person ohne Zugang (z. B. ein Kind)').fill('Emma');
  await page.getByRole('button', { name: 'Hinzufügen' }).click();
  await page.getByRole('button', { name: 'Was Emma meidet' }).click();
  const sheet = page.getByRole('dialog', { name: 'Was Emma meidet' });
  await sheet.getByRole('group', { name: 'Pilze: wie stark' }).getByRole('button', { name: 'Allergie' }).click();
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText('Allergie: Pilze')).toBeVisible();

  // The recipe says whom it does not suit and which line
  await page.goto(`${g}/recipes/${risotto.id}`);
  await expect(page.getByText('Emma verträgt nicht: Champignons')).toBeVisible();
  await expect(page.getByText('meidet: Emma')).toBeVisible();

  // The list marks it; "suits everyone" leaves it out
  await page.goto(`${g}/recipes`);
  await expect(page.getByRole('link', { name: /Pilzrisotto.*nicht für Emma/ })).toBeVisible();
  await page.getByRole('button', { name: 'Passt allen' }).click();
  await expect(page.getByRole('link', { name: /Pilzrisotto/ })).toBeHidden();
  await expect(page.getByRole('link', { name: /Tomatensuppe/ })).toBeVisible();

  // Planned only on purpose
  await page.goto(`${g}/recipes/${risotto.id}`);
  await page.getByRole('button', { name: 'Einplanen' }).click();
  const plan = page.getByRole('dialog', { name: 'Einplanen' });
  await expect(plan.getByText('Emma verträgt nicht: Champignons')).toBeVisible();
  await plan.getByRole('button', { name: 'Trotzdem einplanen' }).click();
  await expect(plan).toBeHidden();

  // "What can I cook?" puts it last
  const suggestions = (await (await request.get(`/api/v1/groups/${group.id}/plan/suggestions`)).json()) as { recipe: { title: string } }[];
  expect(suggestions.map((item) => item.recipe.title)).toEqual(['Tomatensuppe', 'Pilzrisotto']);
});

test('a product typed by hand is kept, also one the household does not know yet', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await createRecipe(request, group.id, { title: 'Gurkensalat', servings: 2, ingredients: [{ text: '1 Gurke' }], steps: [] });

  await page.goto(`/g/${group.id}/household/eaters`);
  await page.getByLabel('Person ohne Zugang (z. B. ein Kind)').fill('Emma');
  await page.getByRole('button', { name: 'Hinzufügen' }).click();
  await page.getByRole('button', { name: 'Was Emma meidet' }).click();
  const sheet = page.getByRole('dialog', { name: 'Was Emma meidet' });
  const search = sheet.getByRole('searchbox', { name: 'Produkt hinzufügen' });
  // A new name is offered as it is
  await search.fill('Rosinen');
  await sheet.getByRole('button', { name: '„Rosinen“ hinzufügen' }).click();
  // Enter takes a known name instead of saving without it
  await search.fill('gurke');
  await search.press('Enter');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('group', { name: 'Gurke: wie stark' })).toBeVisible();
  // Typed and saved straight away counts too
  await search.fill('Kapern');
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText('mag nicht: Rosinen, Gurke, Kapern')).toBeVisible();
});
