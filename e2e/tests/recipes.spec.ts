import { createServer, type Server } from 'node:http';
import { expect, test } from '@playwright/test';
import { confirmDialog, createHousehold, createRecipe, samplePhoto, shoppingList } from './helpers';

test('write a recipe, cook for more people, change it, find it, delete it', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await page.goto(`/g/${group.id}/recipes`);
  await expect(page.getByText('Noch keine Rezepte')).toBeVisible();
  await page.getByRole('link', { name: 'Neu' }).click();

  await page.getByLabel('Titel').fill('Reispfanne');
  await page.getByLabel('Portionen').fill('4');
  await page.getByLabel('Garen (Min)').fill('25');
  await page.getByLabel('Schlagwörter').fill('schnell, Pfanne');
  await page.getByRole('textbox', { name: 'Zutaten' }).fill('1/3 Tasse Reis\n800 g Tomaten, stückig\n\nZum Schluss:\n2 Zehen Knoblauch\nSalz');
  // What the server makes of the lines is shown before saving
  await page.getByText('So verstanden: 4 Zutaten, davon 4 neu im Haushalt').click();
  await expect(page.getByRole('row', { name: /800 g Tomaten neu stückig/ })).toBeVisible();
  await page.getByRole('textbox', { name: 'Zubereitung' }).fill('Reis kochen.\n\nTomaten 10 Minuten schmoren.');
  await page.getByRole('button', { name: 'Speichern' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Reispfanne' })).toBeVisible();
  const ingredients = page.getByRole('region', { name: 'Zutaten' });
  await expect(ingredients.getByRole('listitem')).toHaveText(['⅓ TasseReis', '800 gTomaten, stückig', '2 ZehenKnoblauch', 'Salz']);
  await expect(ingredients.getByRole('heading', { name: 'Zum Schluss' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Zubereitung' }).getByRole('listitem')).toHaveText(['Reis kochen.', 'Tomaten 10 Minuten schmoren.']);

  // A third of a cup for four is exactly half a cup for six
  await page.getByRole('button', { name: 'Eine Portion mehr' }).click();
  await page.getByRole('button', { name: 'Eine Portion mehr' }).click();
  await expect(ingredients.getByRole('listitem')).toHaveText(['½ TasseReis', '1200 gTomaten, stückig', '3 ZehenKnoblauch', 'Salz']);

  // The form shows the lines as they were written
  await page.getByRole('link', { name: 'Rezept bearbeiten' }).click();
  await expect(page.getByRole('textbox', { name: 'Zutaten' })).toHaveValue('1/3 Tasse Reis\n800 g Tomaten, stückig\n\nZum Schluss:\n2 Zehen Knoblauch\nSalz');
  await page.getByLabel('Titel').fill('Reispfanne mit Tomaten');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Reispfanne mit Tomaten' })).toBeVisible();

  // Found by an ingredient and by a tag
  await page.getByRole('link', { name: 'Rezepte', exact: true }).first().click();
  const list = page.getByRole('list', { name: 'Rezepte' });
  await page.getByRole('searchbox').fill('knobl');
  await expect(list.getByRole('link')).toHaveText([/Reispfanne mit Tomaten/]);
  await page.getByRole('searchbox').fill('gibt es nicht');
  await expect(page.getByText('Kein Rezept passt zur Suche.')).toBeVisible();
  await page.getByRole('searchbox').fill('');
  await page.getByRole('button', { name: 'Schnell', exact: true }).click();
  await expect(list.getByRole('link')).toHaveCount(1);

  await list.getByRole('link').click();
  await page.getByRole('link', { name: 'Rezept bearbeiten' }).click();
  await page.getByRole('button', { name: 'Rezept löschen' }).click();
  await confirmDialog(page, 'Löschen');
  await expect(page.getByText('Noch keine Rezepte')).toBeVisible();
});

test('cook step by step with a timer; the recipe remembers when it was cooked', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const recipe = await createRecipe(request, group.id);
  await page.goto(`/g/${group.id}/recipes/${recipe.id}`);
  await page.getByRole('button', { name: 'Eine Portion mehr' }).click();
  await page.getByRole('link', { name: 'Kochen' }).click();

  await expect(page.getByText('Schritt 1 von 3')).toBeVisible();
  await expect(page.getByText('Zwiebel im Öl anschwitzen.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zurück' })).toBeDisabled();
  await page.getByRole('button', { name: 'Weiter' }).click();
  await expect(page.getByText('Schritt 2 von 3')).toBeFocused();

  await page.getByRole('button', { name: 'Timer 15 Minuten' }).click();
  const timers = page.getByRole('list', { name: 'Laufende Timer' });
  await expect(timers.getByRole('timer')).toHaveText(/^1[45]:\d\d$/);
  await timers.getByRole('button', { name: 'Stopp' }).click();
  await expect(timers).toBeHidden();

  // The ingredients for the portions chosen before, to tick off
  await page.getByText('Zutaten für 5 Portionen').click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Tomaten' })).toContainText('1000 g');
  await page.getByRole('listitem').filter({ hasText: 'Tomaten' }).getByRole('checkbox').check();

  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('button', { name: 'Fertig gekocht' }).click();
  // Nothing of it is kept in the pantry: only whether something is left over
  await page.getByRole('button', { name: 'Fertig', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shakshuka' })).toBeVisible();
  await expect(page.getByText(/zuletzt gekocht am \d\d\.\d\d\.\d{4}/)).toBeVisible();
});

test('ingredients go to the shopping list for the chosen portions', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const recipe = await createRecipe(request, group.id);
  await page.goto(`/g/${group.id}/recipes/${recipe.id}`);
  await page.getByRole('button', { name: 'Eine Portion mehr' }).click();
  await page.getByRole('button', { name: 'Eine Portion mehr' }).click();
  await page.getByRole('button', { name: 'Auf die Einkaufsliste' }).click();
  // What is at home is unticked
  await page.getByRole('checkbox', { name: /Olivenöl/ }).uncheck();
  await page.getByRole('checkbox', { name: /Zwiebel/ }).uncheck();
  await page.getByRole('button', { name: '3 Zutaten hinzufügen' }).click();
  await expect(page.getByText('3 Zutaten stehen auf der Einkaufsliste')).toBeVisible();
  const items = await shoppingList(request, group.id);
  expect(items.map((item) => [item.amount, item.product.name])).toEqual([['1200', 'Tomaten'], ['1/2', 'Reis'], ['6', 'Eier']]);
});

test('a photo is added in the form and shown on the recipe and in the list', async ({ page, request, browser }) => {
  const { group } = await createHousehold(request);
  const recipe = await createRecipe(request, group.id);
  const png = await samplePhoto(browser);
  await page.goto(`/g/${group.id}/recipes/${recipe.id}/edit`);
  await page.getByLabel('Foto hinzufügen').setInputFiles({ name: 'essen.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByRole('button', { name: 'Entfernen' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Speichern' }).click();

  const cover = page.getByRole('img', { name: 'Foto: Shakshuka' });
  await expect(cover).toBeVisible();
  await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(640);
  await page.goto(`/g/${group.id}/recipes`);
  const thumb = page.getByRole('list', { name: 'Rezepte' }).locator('img');
  await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(480);

  // Removing it in the form removes it for good
  await page.goto(`/g/${group.id}/recipes/${recipe.id}/edit`);
  await page.getByRole('button', { name: 'Entfernen' }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shakshuka' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Foto: Shakshuka' })).toHaveCount(0);
});

test.describe('import from a web address', () => {
  // Needs an instance that may fetch from this machine: IMPORT_ALLOWED_HOSTS=localhost (see docs/development.md)
  test.skip(!process.env.E2E_IMPORT, 'set E2E_IMPORT=1 for an instance started with IMPORT_ALLOWED_HOSTS=localhost');
  const PORT = 8765;
  let server: Server;

  test.beforeAll(async ({ browser }) => {
    const png = await samplePhoto(browser);
    const data = {
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'WebSite', name: 'Kochseite' },
        {
          '@type': 'Recipe',
          name: 'Linsensuppe',
          description: 'Wärmt und macht satt.',
          recipeYield: '4 Portionen',
          prepTime: 'PT10M',
          cookTime: 'PT35M',
          keywords: 'vegan, Suppe',
          image: ['/suppe.png'],
          publisher: { '@type': 'Organization', name: 'Kochseite' },
          recipeIngredient: ['250 g rote Linsen', '1 ½ l Gemüsebrühe', '1 Zitrone, Saft'],
          recipeInstructions: [{ '@type': 'HowToStep', text: 'Linsen waschen.' }, { '@type': 'HowToStep', text: '20 Minuten kochen.' }],
        },
      ],
    };
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Linsensuppe</title>
      <script type="application/ld+json">${JSON.stringify(data)}</script></head><body><h1>Linsensuppe</h1></body></html>`;
    server = createServer((incoming, response) => {
      if (incoming.url === '/suppe.png') response.writeHead(200, { 'Content-Type': 'image/png' }).end(png);
      else if (incoming.url === '/linsensuppe') response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
      else if (incoming.url === '/leer') response.writeHead(200, { 'Content-Type': 'text/html' }).end('<html><body>Nichts</body></html>');
      else response.writeHead(404).end();
    });
    // No host: reachable as localhost over IPv4 and IPv6, whichever the instance resolves first
    await new Promise<void>((resolve) => server.listen(PORT, resolve));
  });

  test.afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  test('the page fills the form; saving keeps the recipe with its photo', async ({ page, request }) => {
    const { group } = await createHousehold(request);
    await page.goto(`/g/${group.id}/recipes`);
    await page.getByRole('link', { name: 'Importieren' }).click();
    const address = page.getByLabel('Adresse der Seite mit dem Rezept');

    await address.fill(`http://localhost:${PORT}/leer`);
    await page.getByRole('button', { name: 'Rezept laden' }).click();
    await expect(page.getByRole('alert')).toContainText('kein Rezept gefunden');

    await address.fill(`http://localhost:${PORT}/linsensuppe`);
    await page.getByRole('button', { name: 'Rezept laden' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Rezept übernehmen' })).toBeVisible();
    await expect(page.getByLabel('Titel')).toHaveValue('Linsensuppe');
    await expect(page.getByRole('textbox', { name: 'Zutaten' })).toHaveValue('250 g rote Linsen\n1 ½ l Gemüsebrühe\n1 Zitrone, Saft');
    await expect(page.getByRole('textbox', { name: 'Zubereitung' })).toHaveValue('Linsen waschen.\n\n20 Minuten kochen.');
    await expect(page.getByLabel('Garen (Min)')).toHaveValue('35');
    await expect(page.getByLabel('Foto von der Seite übernehmen')).toBeChecked();
    // Nothing is saved until the form is
    expect(await (await request.get(`/api/v1/groups/${group.id}/recipes`)).json()).toEqual([]);

    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Linsensuppe' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Zutaten' }).getByRole('listitem')).toHaveText(['250 grote Linsen', /1.½ lGemüsebrühe/, '1Zitrone, Saft']);
    const cover = page.getByRole('img', { name: 'Foto: Linsensuppe' });
    await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(640);
    await expect(page.getByRole('link', { name: 'Kochseite' })).toHaveAttribute('href', `http://localhost:${PORT}/linsensuppe`);
  });

  test('an address inside the network is refused', async ({ page, request }) => {
    const { group } = await createHousehold(request);
    await page.goto(`/g/${group.id}/recipes/import`);
    await page.getByLabel('Adresse der Seite mit dem Rezept').fill('http://127.0.0.1:8000/api/health');
    await page.getByRole('button', { name: 'Rezept laden' }).click();
    await expect(page.getByRole('alert')).toContainText('Es muss eine öffentliche Webadresse sein');
  });
});
