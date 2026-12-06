import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { addToList, axeViolations, createHousehold, shoppingList } from './helpers';

/** The headings of the list, top to bottom. */
const sections = (page: Page) =>
  page.locator('section[aria-label]').evaluateAll((found) => found.map((section) => section.getAttribute('aria-label')));

/**
 * axe judges a target by what covers it, and wherever a long list is scrolled to, one of its rows
 * lies half under the header: so the whole page is put in view for the check.
 */
async function axeOfWholePage(page: Page, label: string): Promise<string[]> {
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height: 3000 });
  try {
    return await axeViolations(page, label);
  } finally {
    await page.setViewportSize(size);
  }
}

/** Lines on the list, each product in its aisle. */
async function listIn(request: APIRequestContext, groupId: number, lines: [string, string][]) {
  const api = `/api/v1/groups/${groupId}`;
  const aisles = (await (await request.get(`${api}/aisles`)).json()) as { id: number; name: string }[];
  for (const [text, aisle] of lines) {
    const item = await addToList(request, groupId, text);
    const moved = await request.patch(`${api}/products/${item.product.id}`, { data: { aisle_id: aisles.find((a) => a.name === aisle)!.id } });
    expect(moved.ok()).toBe(true);
  }
}

test('two shops, each with its own way through the aisles, also without a connection', async ({ page, request, context }) => {
  const { group } = await createHousehold(request);
  await listIn(request, group.id, [['Äpfel', 'Obst und Gemüse'], ['Milch', 'Kühlregal'], ['Spülmittel', 'Haushalt']]);
  // Colours change at once: a chip is checked for contrast right after it was tapped
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/g/${group.id}/more`);
  await page.getByRole('link', { name: /^Geschäfte und Abteilungen/ }).click();

  // Two shops; the market has its own way and no household goods
  for (const name of ['Supermarkt', 'Bauernmarkt']) {
    await page.getByLabel('Neues Geschäft').fill(name);
    await page.getByLabel('Neues Geschäft').press('Enter');
    await expect(page.getByRole('list', { name: 'Geschäfte' }).getByText(name)).toBeVisible();
  }
  await page.getByRole('group', { name: 'Reihenfolge für' }).getByRole('button', { name: 'Bauernmarkt' }).click();
  const way = page.getByRole('list', { name: 'Abteilungen bei Bauernmarkt' }).getByRole('listitem');
  await expect(way.first()).toContainText('Obst und Gemüse');
  await page.getByRole('button', { name: 'Kühlregal nach oben' }).click();
  await expect(way.nth(1)).toContainText('Kühlregal');
  await page.getByRole('button', { name: 'Kühlregal nach oben' }).click();
  await expect(way.first()).toContainText('Kühlregal');
  // The tick follows the server's answer
  await page.getByRole('checkbox', { name: 'Haushalt' }).click();
  await expect(page.getByRole('checkbox', { name: /^Haushalt/ })).not.toBeChecked();
  await expect(way.last()).toContainText('gibt es hier nicht');
  expect(await axeOfWholePage(page, 'stores')).toEqual([]);
  // The household's own order is as it was
  await page.getByRole('group', { name: 'Reihenfolge für' }).getByRole('button', { name: 'Alle Geschäfte' }).click();
  await expect(page.locator('section', { has: page.getByRole('heading', { name: 'Abteilungen', exact: true }) }).getByRole('listitem').first()).toContainText('Obst und Gemüse');

  // On the list: no shop chosen, then the market
  await page.goto(`/g/${group.id}/shopping`);
  const shops = page.getByRole('group', { name: 'Geschäft' });
  await expect(shops.getByRole('button', { name: 'Bauernmarkt' })).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => sections(page)).toEqual(['Obst und Gemüse', 'Kühlregal', 'Haushalt']);
  await shops.getByRole('button', { name: 'Bauernmarkt' }).click();
  await expect.poll(() => sections(page)).toEqual(['Kühlregal', 'Obst und Gemüse', 'Nicht bei Bauernmarkt']);
  await expect(page.getByRole('region', { name: 'Nicht bei Bauernmarkt' }).getByRole('listitem')).toHaveText(['Spülmittel']);
  expect(await axeOfWholePage(page, 'shopping-store')).toEqual([]);

  // In the shop without a signal: the choice is remembered, and changing the shop needs no connection
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // The list itself is kept (its shops were kept on the page of the aisles already)
  await expect
    .poll(() => page.evaluate(() => ['Spülmittel', 'Bauernmarkt'].every((word) => localStorage.getItem('app:cache')?.includes(word))))
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(shops.getByRole('button', { name: 'Bauernmarkt' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => sections(page)).toEqual(['Kühlregal', 'Obst und Gemüse', 'Nicht bei Bauernmarkt']);
  await shops.getByRole('button', { name: 'Supermarkt' }).click();
  await expect.poll(() => sections(page)).toEqual(['Obst und Gemüse', 'Kühlregal', 'Haushalt']);
  await page.getByRole('checkbox', { name: /Milch/ }).check();
  await context.setOffline(false);
  await expect.poll(async () => (await shoppingList(request, group.id)).filter((item) => item.checked).map((item) => item.product.name), { timeout: 30_000 }).toEqual(['Milch']);

  // Tapping the chosen shop again goes back to the household's order
  await shops.getByRole('button', { name: 'Supermarkt' }).click();
  await expect(shops.getByRole('button', { name: 'Supermarkt' })).toHaveAttribute('aria-pressed', 'false');
});

test('milk every week: set on a line of the list, kept under More', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const api = `/api/v1/groups/${group.id}`;
  const staples = async () =>
    ((await (await request.get(`${api}/staples`)).json()) as { product: { name: string }; amount: string | null; every_days: number; paused: boolean }[]).map(
      (staple) => [staple.amount, staple.product.name, staple.every_days, staple.paused],
    );
  await addToList(request, group.id, '2 l Milch');
  await page.goto(`/g/${group.id}/shopping`);

  // The line is rewritten and made regular in one go: the staple takes what the line says now
  await page.getByRole('button', { name: 'Milch ändern' }).click();
  await page.getByLabel('Eintrag').fill('3 l Milch');
  await page.getByLabel('Regelmäßig kaufen').selectOption({ label: 'jede Woche' });
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect.poll(staples).toEqual([['3', 'Milch', 7, false]]);
  await expect(page.getByRole('region', { name: 'Einkaufsliste' }).getByRole('listitem')).toHaveText(['Milch3 l']);
  // Opened again, the line says so
  await page.getByRole('button', { name: 'Milch ändern' }).click();
  await expect(page.getByLabel('Regelmäßig kaufen')).toHaveValue('7');
  await page.getByRole('button', { name: 'Abbrechen' }).click();

  await page.getByRole('navigation', { name: 'Bereiche' }).getByRole('link', { name: 'Mehr' }).click();
  await page.getByRole('link', { name: /^Feste Einkäufe/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Feste Einkäufe' })).toBeVisible();
  const list = page.getByRole('list', { name: 'Feste Einkäufe' }).getByRole('listitem');
  await expect(list).toHaveCount(1);
  await expect(list.first()).toContainText('3 l Milch');
  await expect(list.first()).toContainText('jede Woche · wieder am');

  // Typed here, it goes on the list now and comes back by itself
  await page.getByLabel('Was regelmäßig gekauft wird').fill('500 g Kaffee');
  await page.getByLabel('Wie oft', { exact: true }).selectOption({ label: 'alle 4 Wochen' });
  await page.getByLabel('Was regelmäßig gekauft wird').press('Enter');
  await expect(page.getByText('Steht jetzt auf der Einkaufsliste')).toBeVisible();
  await expect(list).toHaveCount(2);
  expect((await shoppingList(request, group.id)).map((item) => item.product.name)).toEqual(['Milch', 'Kaffee']);
  expect(await axeViolations(page, 'staples')).toEqual([]);

  // A pause for the holidays, another rhythm, and not at all any more
  await page.getByRole('button', { name: '500 g Kaffee ändern' }).click();
  await page.getByRole('button', { name: 'Pausieren' }).click();
  await expect(page.getByRole('button', { name: 'Fortsetzen' })).toBeVisible();
  await page.getByLabel('500 g Kaffee: wie oft').selectOption({ label: 'alle 2 Wochen' });
  await expect.poll(staples).toEqual([['500', 'Kaffee', 14, true], ['3', 'Milch', 7, false]]);
  expect(await axeViolations(page, 'staple-edit')).toEqual([]);
  await page.getByRole('button', { name: 'Schließen' }).click();
  await expect(list.first()).toContainText('alle 2 Wochen · pausiert');
  await page.getByRole('button', { name: '3 l Milch ändern' }).click();
  await page.getByRole('button', { name: 'Entfernen', exact: true }).click();
  await expect(list).toHaveCount(1);
  await expect.poll(staples).toEqual([['500', 'Kaffee', 14, true]]);
  // What it had put on the list stays there
  expect((await shoppingList(request, group.id)).map((item) => item.product.name)).toEqual(['Milch', 'Kaffee']);
});
