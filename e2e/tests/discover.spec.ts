import { expect, test } from '@playwright/test';
import { axeViolations, createHousehold } from './helpers';

// The catalogue that ships with the image (Wikibooks and the own collection); pictures are off
// in the test instance (CATALOG_IMAGES=off), so nothing is fetched from Wikimedia

test('find a recipe in the catalogue, take it over with its source and licence', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await page.goto(`/g/${group.id}/recipes`);
  await page.getByRole('link', { name: 'Entdecken' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Entdecken' })).toBeVisible();
  // Suggestions come first
  await expect(page.getByRole('list', { name: 'Entdecken' }).getByRole('link').first()).toBeVisible();
  expect(await axeViolations(page, 'discover, for you')).toEqual([]);

  await page.getByRole('button', { name: 'Suchen', exact: true }).first().click();
  await page.getByRole('searchbox', { name: 'Rezept oder Zutat' }).fill('Apfelstrudel');
  await page.getByRole('searchbox', { name: 'Rezept oder Zutat' }).press('Enter');
  const hit = page.getByRole('list', { name: 'Entdecken' }).getByRole('link', { name: /^Apfelstrudel/ });
  await expect(hit).toBeVisible();
  expect(await axeViolations(page, 'discover, search')).toEqual([]);

  await hit.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Apfelstrudel' })).toBeVisible();
  await expect(page.getByText('Lizenz: CC BY-SA 4.0')).toBeVisible();
  expect(await axeViolations(page, 'catalogue recipe')).toEqual([]);

  await page.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(page.getByText('Quelle und Lizenz (CC BY-SA 4.0) werden mitgespeichert')).toBeVisible();
  await page.getByRole('button', { name: 'Speichern' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Apfelstrudel' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'CC BY-SA 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-sa/4.0/');
  await expect(page.getByRole('link', { name: 'Wikibooks' })).toHaveAttribute('href', /de\.wikibooks\.org\/wiki\/Kochbuch/);
  const recipes = await (await request.get(`/api/v1/groups/${group.id}/recipes`)).json();
  expect(recipes.map((recipe: { title: string }) => recipe.title)).toEqual(['Apfelstrudel']);

  // In the catalogue it now says where the saved one is (the form replaced itself with the recipe)
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Gespeichertes Rezept öffnen' })).toBeVisible();
});

test('not for us: a suggestion is no longer suggested', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await page.goto(`/g/${group.id}/recipes/discover`);
  const first = page.getByRole('list', { name: 'Entdecken' }).getByRole('link').first();
  const title = (await first.locator('.title').innerText()).replace(/\s+EN$/, '').trim();
  await first.click();
  await page.getByRole('button', { name: 'Nicht für uns' }).click();
  await expect(page.getByText('Wird nicht mehr vorgeschlagen.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Entdecken' })).toBeVisible();
  const page1 = await (await request.get(`/api/v1/groups/${group.id}/discover/suggestions`)).json();
  expect(page1.recipes.map((card: { title: string }) => card.title)).not.toContain(title);
});

test('breakfast ideas: English recipes translated, with a note in the source', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await page.goto(`/g/${group.id}/recipes/discover?tab=search&q=Pancakes&meal=breakfast`);
  await expect(page.getByRole('button', { name: 'Frühstück' })).toHaveAttribute('aria-pressed', 'true');
  const hit = page.getByRole('list', { name: 'Entdecken' }).getByRole('link', { name: /^Amerikanische Pancakes/ });
  await expect(hit).toContainText('übersetzt');
  // The German household sees the translation, not the English original beside it
  await expect(page.getByRole('list', { name: 'Entdecken' }).getByRole('link', { name: /EN/ })).toHaveCount(0);
  expect(await axeViolations(page, 'discover, breakfast')).toEqual([]);

  await hit.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Amerikanische Pancakes' })).toBeVisible();
  await expect(page.getByText('Aus dem Englischen übersetzt')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Wikibooks' })).toHaveAttribute('href', /en\.wikibooks\.org\/wiki\/Cookbook/);
  await page.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(page.getByRole('button', { name: 'Frühstück' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Amerikanische Pancakes' })).toBeVisible();
  await expect(page.getByText('Aus dem Englischen übersetzt')).toBeVisible();
  const recipes = (await (await request.get(`/api/v1/groups/${group.id}/recipes`)).json()) as { meals: string[] }[];
  expect(recipes.map((recipe) => recipe.meals)).toEqual([['breakfast']]);
});
