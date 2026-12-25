import { expect, test } from '@playwright/test';
import { addToList, anonymousPage, axeOfWholePage, axeViolations, closeSheet, confirmDialog, createHousehold, createRecipe, openSetting, samplePhoto, SHAKSHUKA } from './helpers';

test('a recipe is shared by a link, read without an account, and the link is taken back', async ({ page, request, browser }) => {
  const { group } = await createHousehold(request);
  const recipe = await createRecipe(request, group.id, { ...SHAKSHUKA, notes: 'Oma mag es milder' });
  const added = await request.post(`/api/v1/groups/${group.id}/recipes/${recipe.id}/photos`, {
    data: await samplePhoto(browser), headers: { 'Content-Type': 'image/png' },
  });
  expect(added.status()).toBe(201);

  await page.goto(`/g/${group.id}/recipes/${recipe.id}`);
  await page.getByRole('button', { name: 'Per Link teilen' }).click();
  const field = page.getByRole('textbox', { name: 'Link zum Rezept' });
  await expect(field).toBeVisible();
  const link = await field.inputValue();
  expect(link).toMatch(/\/s\/[A-Za-z0-9_-]{32}$/);
  // The whole page at once: where the page stops after the tap, a button may lie half under the fixed header
  expect(await axeOfWholePage(page, 'recipe with its link')).toEqual([]);
  // The link stays with the recipe: folded away, and there again
  await page.getByRole('button', { name: 'Link zum Rezept' }).click();
  await expect(field).toBeHidden();
  await page.reload();
  await page.getByRole('button', { name: 'Link zum Rezept' }).click();
  await expect(field).toHaveValue(link);

  // Someone without an account: the recipe, and nothing of the household
  const visitor = await anonymousPage(browser);
  await visitor.page.goto(link);
  await expect(visitor.page.getByRole('heading', { name: 'Shakshuka', level: 1 })).toBeVisible();
  await expect(visitor.page).toHaveTitle(/^Shakshuka · /);
  await expect(visitor.page.getByRole('img', { name: 'Foto: Shakshuka' })).toBeVisible();
  await expect.poll(() => visitor.page.getByRole('img', { name: 'Foto: Shakshuka' }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(visitor.page.getByText('Zwiebel im Öl anschwitzen.')).toBeVisible();
  await expect(visitor.page.getByText('Oma mag es milder')).toHaveCount(0);
  // No way into the app from here: the only navigation is the operator's imprint
  await expect(visitor.page.locator('.appnav, .topbar')).toHaveCount(0);
  // Portions scale as in the app: a third of a cup for four is half a cup for six
  const tomatoes = visitor.page.locator('.ingredients li').filter({ hasText: 'Tomaten' });
  await expect(tomatoes).toContainText('800 g');
  await visitor.page.getByRole('button', { name: 'Eine Portion mehr' }).click();
  await visitor.page.getByRole('button', { name: 'Eine Portion mehr' }).click();
  await expect(visitor.page.getByRole('group', { name: 'Portionen' })).toContainText('6 Portionen');
  await expect(tomatoes).toContainText('1200 g');
  expect(await axeViolations(visitor.page, 'shared recipe')).toEqual([]);
  await visitor.page.screenshot({ path: test.info().outputPath('shared.png'), fullPage: true });

  // The page carries the recipe as data for another app's import, and asks not to be listed
  const served = await visitor.page.request.get(link);
  expect(served.headers()['x-robots-tag']).toBe('noindex, nofollow');
  const data = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(await served.text())![1]);
  expect(data['@type']).toBe('Recipe');
  expect(data.name).toBe('Shakshuka');
  expect(data.recipeIngredient).toContain('800 g Tomaten');

  // Taken back, the address leads nowhere
  await page.getByRole('button', { name: 'Link aufheben' }).click();
  await confirmDialog(page, 'Link aufheben');
  await expect(page.getByRole('button', { name: 'Per Link teilen' })).toBeVisible();
  await visitor.page.reload();
  await expect(visitor.page.getByRole('heading', { name: 'Rezept nicht gefunden' })).toBeVisible();
  expect((await visitor.page.request.get(link)).status()).toBe(404);
  expect(await axeViolations(visitor.page, 'link taken back')).toEqual([]);
  await visitor.context.close();
});

test('a recipe, the week and the shopping list print without the app around them', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const api = `/api/v1/groups/${group.id}`;
  const recipe = await createRecipe(request, group.id);
  const week = (await (await request.get(`${api}/plan`)).json()) as { today: string };
  expect((await request.post(`${api}/plan/entries`, { data: { day: week.today, kind: 'recipe', recipe_id: recipe.id } })).status()).toBe(201);
  await addToList(request, group.id, '1 l Milch');
  const bought = await addToList(request, group.id, 'Brot');
  expect((await request.patch(`${api}/shopping/${bought.id}`, { data: { checked: true, version: bought.version } })).ok()).toBe(true);

  // The recipe, for the portions chosen
  await page.goto(`/g/${group.id}/recipes/${recipe.id}`);
  await page.getByRole('button', { name: 'Eine Portion mehr' }).click();
  await expect(page.getByRole('button', { name: 'Drucken' })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('heading', { name: 'Shakshuka', level: 1 })).toBeVisible();
  await expect(page.getByText('5 Portionen')).toBeVisible();
  await expect(page.locator('.ingredients li').filter({ hasText: 'Tomaten' })).toContainText('1000 g');
  for (const hidden of [page.getByRole('link', { name: 'Kochen' }), page.getByRole('button', { name: 'Drucken' }), page.getByRole('navigation').first(), page.getByRole('button', { name: 'Eine Portion mehr' })]) {
    await expect(hidden).toBeHidden();
  }
  await page.screenshot({ path: test.info().outputPath('print-recipe.png'), fullPage: true });

  // The week: every day in a table, today among them
  await page.emulateMedia({ media: null });
  await page.goto(`/g/${group.id}/plan`);
  await expect(page.getByRole('button', { name: 'Drucken' })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('rowheader')).toHaveCount(7);
  await expect(page.getByRole('row').filter({ hasText: 'Shakshuka' })).toHaveCount(1);
  await expect(page.getByRole('button')).toHaveCount(0);
  await page.emulateMedia({ media: null });
  await expect(page.getByRole('button', { name: 'Drucken' })).toBeVisible();
  await expect(page.getByRole('rowheader')).toHaveCount(0);

  // The shopping list: what is still to buy
  await page.goto(`/g/${group.id}/shopping`);
  await expect(page.getByText('Milch')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByText('Milch')).toBeVisible();
  await expect(page.getByText('Brot')).toBeHidden();
  await expect(page.getByLabel('Auf die Liste setzen')).toBeHidden();
});

test('the meal plan is subscribed to as a calendar, with a key that opens nothing else', async ({ page, request, browser }) => {
  const { group } = await createHousehold(request);
  const api = `/api/v1/groups/${group.id}`;
  const week = (await (await request.get(`${api}/plan`)).json()) as { today: string };
  expect((await request.post(`${api}/plan/entries`, { data: { day: week.today, kind: 'note', note: 'Kürbissuppe' } })).status()).toBe(201);

  await page.goto('/profile');
  const section = await openSetting(page, /^Kalender/);
  const household = section.getByLabel('Haushalt');
  if (await household.isVisible()) await household.selectOption({ label: group.name });
  await section.getByRole('button', { name: 'Kalender-Adresse erstellen' }).click();
  const address = await section.getByLabel('Adresse des Kalenders').inputValue();
  expect(address).toMatch(/\/api\/v1\/groups\/\d+\/plan\.ics\?key=ak_/);
  await expect(section.getByRole('link', { name: 'Im Kalender öffnen' })).toHaveAttribute('href', /^webcal:\/\//);
  expect(await axeViolations(page, 'calendar address')).toEqual([]);
  // Its key is listed with those for other apps
  await closeSheet(page);
  const keys = await openSetting(page, /^Schlüssel für andere Apps/);
  await expect(keys.getByRole('listitem').filter({ hasText: 'Essensplan als Kalender' }).first()).toBeVisible();

  // A calendar app: no login, only the address
  const calendar = await anonymousPage(browser);
  const feed = await calendar.page.request.get(address);
  expect(feed.status()).toBe(200);
  expect(feed.headers()['content-type']).toBe('text/calendar; charset=utf-8');
  const body = await feed.text();
  expect(body).toContain('BEGIN:VCALENDAR');
  expect(body).toContain('SUMMARY:Kürbissuppe');
  expect(body).toContain(`DTSTART;VALUE=DATE:${week.today.replaceAll('-', '')}`);
  // The key in the address opens the feed and nothing else
  expect((await calendar.page.request.get(address.replace('/plan.ics', '/shopping'))).status()).toBe(401);
  const key = new URL(address).searchParams.get('key')!;
  expect((await calendar.page.request.get(`${api}/shopping`, { headers: { Authorization: `Bearer ${key}` } })).status()).toBe(403);
  await calendar.context.close();
});
