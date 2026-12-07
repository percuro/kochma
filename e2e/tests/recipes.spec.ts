import { createServer, type Server } from 'node:http';
import { expect, test } from '@playwright/test';
import { confirmDialog, createHousehold, createRecipe, samplePhoto, shoppingList } from './helpers';

test('write a recipe, cook for more people, change it, find it, delete it', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await page.goto(`/g/${group.id}/recipes`);
  await expect(page.getByText('Noch keine Rezepte')).toBeVisible();
  // Writing by hand is one of the other ways, behind the one field
  await page.getByRole('button', { name: 'Andere Wege' }).click();
  await page.getByRole('dialog', { name: 'Rezept hinzufügen' }).getByRole('link', { name: /^Von Hand/ }).click();

  // Title, ingredients and steps are on top; the rest is folded until asked for
  await page.getByLabel('Titel').fill('Reispfanne');
  await page.getByLabel('Portionen').fill('4');
  await expect(page.getByLabel('Garen (Min)')).toBeHidden();
  await page.getByText('Mehr Angaben').click();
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

  // The form shows the lines as they were written, and what was filled in is open
  await page.getByRole('link', { name: 'Rezept bearbeiten' }).click();
  await expect(page.getByLabel('Garen (Min)')).toHaveValue('25');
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
  // Cooking has the whole screen: no bars of the app, its own way out, the next step at the bottom
  await expect(page.getByRole('navigation', { name: 'Bereiche' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Kochen beenden' })).toBeVisible();
  const next = await page.getByRole('button', { name: 'Weiter' }).boundingBox();
  expect(next!.y + next!.height).toBeGreaterThan(page.viewportSize()!.height - 40);
  await page.getByRole('button', { name: 'Weiter' }).click();
  await expect(page.getByText('Schritt 2 von 3')).toBeFocused();

  await page.getByRole('button', { name: 'Timer 15 Minuten' }).click();
  const timers = page.getByRole('list', { name: 'Laufende Timer' });
  await expect(timers.getByRole('timer')).toHaveText(/^1[45]:\d\d$/);
  await timers.getByRole('button', { name: 'Stopp' }).click();
  await expect(timers).toBeHidden();

  // The step names the tomatoes: they stand under it, for the portions chosen before
  await expect(page.getByRole('list', { name: 'Zutaten für diesen Schritt' })).toContainText('1000 g Tomaten');

  // All the ingredients, to tick off
  await page.getByText('Zutaten für 5 Portionen').click();
  const tomatoes = page.getByRole('listitem').filter({ hasText: 'Tomaten', has: page.getByRole('checkbox') });
  await expect(tomatoes).toContainText('1000 g');
  await tomatoes.getByRole('checkbox').check();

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

  test('a pasted link is read and saved at once, with its photo; it can be changed or thrown away', async ({ page, request }) => {
    const { group } = await createHousehold(request);
    await page.goto(`/g/${group.id}/recipes`);
    const field = page.getByRole('textbox', { name: 'Link oder Text mit einem Rezept' });

    await field.fill(`http://localhost:${PORT}/leer`);
    await page.getByRole('button', { name: 'Hinzufügen' }).click();
    await expect(page.getByRole('alert')).toContainText('kein Rezept gefunden');
    expect(await (await request.get(`/api/v1/groups/${group.id}/recipes`)).json()).toEqual([]);

    // Two steps: paste, add. Enter does the same
    await field.fill(`http://localhost:${PORT}/linsensuppe`);
    await field.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Linsensuppe' })).toBeVisible();
    await expect(page.getByText('Gespeichert. Sieh das Rezept kurz durch.')).toBeVisible();

    // Thrown away with one tap: nothing is left
    await page.getByRole('button', { name: 'Verwerfen' }).click();
    await expect(page.getByText('Noch keine Rezepte')).toBeVisible();
    expect(await (await request.get(`/api/v1/groups/${group.id}/recipes`)).json()).toEqual([]);

    // Again, and changed: the form has what the page said
    await field.fill(`http://localhost:${PORT}/linsensuppe`);
    await page.getByRole('button', { name: 'Hinzufügen' }).click();
    await page.getByRole('link', { name: 'Bearbeiten', exact: true }).click();
    await expect(page.getByLabel('Titel')).toHaveValue('Linsensuppe');
    await expect(page.getByRole('textbox', { name: 'Zutaten' })).toHaveValue('250 g rote Linsen\n1 1/2 l Gemüsebrühe\n1 Zitrone, Saft');
    await expect(page.getByRole('textbox', { name: 'Zubereitung' })).toHaveValue('Linsen waschen.\n\n20 Minuten kochen.');
    await expect(page.getByLabel('Garen (Min)')).toHaveValue('35');
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Linsensuppe' })).toBeVisible();
    // Read through: the notice is gone
    await expect(page.getByText('Gespeichert. Sieh das Rezept kurz durch.')).toBeHidden();
    await expect(page.getByRole('region', { name: 'Zutaten' }).getByRole('listitem')).toHaveText(['250 grote Linsen', /1.½ lGemüsebrühe/, '1Zitrone, Saft']);
    const cover = page.getByRole('img', { name: 'Foto: Linsensuppe' });
    await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(640);
    await expect(page.getByRole('link', { name: 'Kochseite' })).toHaveAttribute('href', `http://localhost:${PORT}/linsensuppe`);
  });

  test('an address inside the network is refused', async ({ page, request }) => {
    const { group } = await createHousehold(request);
    await page.goto(`/g/${group.id}/recipes`);
    await page.getByRole('textbox', { name: 'Link oder Text mit einem Rezept' }).fill('http://127.0.0.1:8000/api/health');
    await page.getByRole('button', { name: 'Hinzufügen' }).click();
    await expect(page.getByRole('alert')).toContainText('Es muss eine öffentliche Webadresse sein');
  });
});
