import { expect, test } from '@playwright/test';
import { axeViolations, createHousehold, createRecipe } from './helpers';

test('rate a recipe with the keyboard, find it among the well rated, take the rating back', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const recipe = await createRecipe(request, group.id);
  await page.goto(`/g/${group.id}/recipes/${recipe.id}`);

  const stars = page.getByRole('group', { name: 'Deine Bewertung' });
  await stars.getByRole('radio', { name: '3 von 5 Sternen' }).check();
  await expect(page.getByText('Erika: 3 von 5')).toBeVisible();
  // Arrow keys move within the stars, like any group of radio buttons
  await stars.getByRole('radio', { name: '3 von 5 Sternen' }).press('ArrowRight');
  await expect(stars.getByRole('radio', { name: '4 von 5 Sternen' })).toBeChecked();
  await expect(page.getByText('Erika: 4 von 5')).toBeVisible();
  expect(await axeViolations(page, 'recipe with a rating')).toEqual([]);

  await page.goto(`/g/${group.id}/recipes`);
  await page.getByRole('button', { name: 'Gut bewertet' }).click();
  const row = page.getByRole('list', { name: 'Rezepte' }).getByRole('link', { name: /Shakshuka/ });
  await expect(row).toContainText('Bewertet mit 4 von 5 Sternen');

  await row.click();
  await page.getByRole('button', { name: 'Bewertung entfernen' }).click();
  await expect(page.getByText('Erika: 4 von 5')).toBeHidden();
  await expect(stars.getByRole('radio', { checked: true })).toHaveCount(0);
});

test('say how it was at the end of cooking', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const recipe = await createRecipe(request, group.id);
  await page.goto(`/g/${group.id}/recipes/${recipe.id}/cook`);
  // Shakshuka has three steps
  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('button', { name: 'Fertig gekocht' }).click();
  await page.getByRole('group', { name: 'Wie war’s? (freiwillig)' }).getByRole('radio', { name: '5 von 5 Sternen' }).check();
  expect(await axeViolations(page, 'end of cooking with stars')).toEqual([]);
  await page.getByRole('button', { name: 'Fertig', exact: true }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Shakshuka' })).toBeVisible();
  await expect(page.getByText('Erika: 5 von 5')).toBeVisible();
  const saved = await (await request.get(`/api/v1/groups/${group.id}/recipes/${recipe.id}`)).json();
  expect([saved.my_rating, saved.cooked_count]).toEqual([5, 1]);
});

test('write down at the end of cooking what to do differently next time', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  // The message "cooked" is there at once: its contrast is checked while it would still fade in
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const recipe = await createRecipe(request, group.id);
  await page.goto(`/g/${group.id}/recipes/${recipe.id}/cook`);
  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('button', { name: 'Fertig gekocht' }).click();
  await page.getByLabel('Für das nächste Mal (freiwillig)').fill('Weniger Kreuzkümmel');
  expect(await axeViolations(page, 'end of cooking with a note')).toEqual([]);
  await page.getByRole('button', { name: 'Fertig', exact: true }).click();

  // The note stays with the recipe ...
  const notes = page.getByRole('region', { name: 'Vom Kochen' });
  await expect(notes.getByRole('listitem')).toContainText(['Weniger Kreuzkümmel']);
  await expect(notes).toContainText('Erika');
  expect(await axeViolations(page, 'a recipe with a note from cooking')).toEqual([]);
  // ... and is read before cooking it again
  await page.getByRole('link', { name: 'Kochen' }).click();
  await expect(page.getByText(/^Zuletzt notiert \(.+\): Weniger Kreuzkümmel$/)).toBeVisible();
  await page.getByRole('link', { name: 'Kochen beenden' }).click();
  // Removed, the cooking still counts
  await notes.getByRole('button', { name: /^Löschen: Notiz vom / }).click();
  await expect(notes).toBeHidden();
  const saved = await (await request.get(`/api/v1/groups/${group.id}/recipes/${recipe.id}`)).json();
  expect([saved.cook_notes, saved.cooked_count]).toEqual([[], 1]);
});
