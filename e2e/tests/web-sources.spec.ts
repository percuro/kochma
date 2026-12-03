import { createServer, type Server } from 'node:http';
import { expect, test } from '@playwright/test';
import { axeViolations, createHousehold } from './helpers';

// A site of its own on localhost:8768 stands in for the real ones: the instance is started with
// WEB_SOURCES=Testseite=http://localhost:8768/feed.xml and IMPORT_ALLOWED_HOSTS=localhost (e2e/local.sh).
test.describe('recipes on other sites', () => {
  test.skip(!process.env.E2E_WEB, 'set E2E_WEB=1 for an instance that reads WEB_SOURCES from localhost:8768');
  // One worker: the links belong to the instance, read once here
  test.describe.configure({ mode: 'serial' });
  const PORT = 8768;
  const SITE = `http://localhost:${PORT}`;
  let server: Server;

  test.beforeAll(async ({ request }) => {
    const feed = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Testseite</title>
      <item><title>Kürbissuppe mit Ingwer</title><link>${SITE}/rezepte/kuerbissuppe</link>
        <description>Wird nicht gespeichert.</description><pubDate>Wed, 02 Dec 2026 07:00:00 GMT</pubDate></item>
      <item><title>Apfelstrudel</title><link>${SITE}/rezepte/apfelstrudel</link>
        <pubDate>Tue, 01 Dec 2026 07:00:00 GMT</pubDate></item>
      <item><title>Gugelhupf</title><link>${SITE}/rezepte/gugelhupf</link>
        <pubDate>Mon, 30 Nov 2026 07:00:00 GMT</pubDate></item>
    </channel></rss>`;
    const recipe = {
      '@context': 'https://schema.org',
      '@type': 'Recipe',
      name: 'Kürbissuppe mit Ingwer',
      recipeYield: '4',
      recipeIngredient: ['1 Hokkaido', '1 Stück Ingwer', '1 l Gemüsebrühe'],
      recipeInstructions: [{ '@type': 'HowToStep', text: 'Kürbis würfeln und weich kochen.' }],
    };
    const cake = { '@context': 'https://schema.org', '@type': 'Recipe', name: 'Marmorgugelhupf', recipeIngredient: ['250 g Butter', '4 Eier'] };
    const cakePage = `<!doctype html><html><head><meta charset="utf-8"><title>Gugelhupf</title>
      <script type="application/ld+json">{"@type":"BreadcrumbList"}</script>
      <script type="application/ld+json">${JSON.stringify(cake)}</script></head><body><h1>Gugelhupf</h1></body></html>`;
    const page = `<!doctype html><html><head><meta charset="utf-8"><title>Kürbissuppe | Testseite</title>
      <script type="application/ld+json">${JSON.stringify(recipe)}</script></head><body></body></html>`;
    server = createServer((incoming, response) => {
      if (incoming.url === '/feed.xml') response.writeHead(200, { 'Content-Type': 'application/rss+xml' }).end(feed);
      else if (incoming.url === '/rezepte/kuerbissuppe') response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page);
      // Like a site that blocks servers: the app's request is refused, a browser's is not
      else if (incoming.url === '/rezepte/gugelhupf') {
        if ((incoming.headers['user-agent'] ?? '').includes('recipe-importer')) response.writeHead(403).end();
        else response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(cakePage);
      } else if (incoming.url === '/rezepte/apfelstrudel') response.writeHead(200, { 'Content-Type': 'text/html' }).end('<html><body>Bald</body></html>');
      else response.writeHead(404).end();
    });
    await new Promise<void>((resolve) => server.listen(PORT, resolve));
    // The instance reads the site now, not in its next round
    const read = await request.post('/api/v1/admin/web-sources/refresh');
    expect(read.ok()).toBeTruthy();
    expect(await read.json()).toEqual([{ source: 'own-testseite', ok: true, count: 3, error: null }]);
  });

  test.afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  test('a link is taken over into the form, saved, and then marked; a site can be hidden', async ({ page, request }) => {
    const { group } = await createHousehold(request);
    await page.goto(`/g/${group.id}/recipes/discover`);
    await page.getByRole('button', { name: 'Andere Seiten' }).click();
    const links = page.getByRole('list', { name: 'Andere Seiten' });
    await expect(links.getByRole('listitem')).toHaveCount(3);
    await expect(links.getByRole('listitem').first()).toContainText('Kürbissuppe mit Ingwer');
    await expect(links.getByRole('listitem').first()).toContainText('Testseite · 02.12.2026');
    await expect(page.getByRole('link', { name: 'Auf der Seite ansehen: Apfelstrudel' })).toHaveAttribute('href', `${SITE}/rezepte/apfelstrudel`);

    // Found by a word of the title
    await page.getByRole('searchbox', { name: 'Titel durchsuchen' }).fill('strudel');
    await page.getByRole('search').getByRole('button', { name: 'Suchen' }).click();
    await expect(links.getByRole('listitem')).toHaveText([/Apfelstrudel/]);
    await page.getByRole('searchbox', { name: 'Titel durchsuchen' }).fill('');
    await page.getByRole('search').getByRole('button', { name: 'Suchen' }).click();

    // A page without a recipe on it says so and stays in the list
    await page.getByRole('button', { name: 'Übernehmen: Apfelstrudel' }).click();
    await expect(page.getByRole('alert')).toContainText('kein Rezept gefunden');

    await page.getByRole('button', { name: 'Übernehmen: Kürbissuppe mit Ingwer' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Rezept übernehmen' })).toBeVisible();
    await expect(page.getByLabel('Titel')).toHaveValue('Kürbissuppe mit Ingwer');
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Kürbissuppe mit Ingwer' })).toBeVisible();

    await page.goto(`/g/${group.id}/recipes/discover?tab=web`);
    await page.getByRole('link', { name: /Gespeichertes Rezept öffnen/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Kürbissuppe mit Ingwer' })).toBeVisible();

    // Hidden for the household: the list is empty, the sheet brings it back
    await page.goto(`/g/${group.id}/recipes/discover?tab=web`);
    await page.getByRole('button', { name: 'Seiten auswählen' }).click();
    const sheet = page.getByRole('dialog', { name: 'Seiten auswählen' });
    await expect(sheet).toContainText('3 Rezepte');
    await sheet.getByRole('checkbox', { name: 'Testseite anzeigen' }).uncheck();
    await expect(sheet.getByRole('checkbox', { name: 'Testseite anzeigen' })).not.toBeChecked();
    await sheet.getByRole('button', { name: 'Schließen' }).click();
    await expect(page.getByText('Gerade keine Rezepte von anderen Seiten.')).toBeVisible();
    await page.getByRole('button', { name: 'Seiten auswählen' }).click();
    await sheet.getByRole('checkbox', { name: 'Testseite anzeigen' }).check();
    await page.keyboard.press('Escape');
    await expect(links.getByRole('listitem')).toHaveCount(3);
  });

  test('a site that refuses the server is taken over from the browser with the bookmarklet', async ({ page, request }) => {
    const { group } = await createHousehold(request);
    await page.goto(`/g/${group.id}/recipes/discover?tab=web`);
    await page.getByRole('button', { name: 'Übernehmen: Gugelhupf' }).click();
    await expect(page.getByRole('alert')).toContainText('lässt sich vom Server aus nicht laden');
    await page.getByRole('link', { name: 'Aus dem Browser übernehmen' }).click();
    // The help is open; the bookmarklet is what a person would put into a bookmark
    const code = await page.getByLabel('Adresse des Lesezeichens').inputValue();
    expect(code.startsWith('javascript:')).toBe(true);
    await expect(page.getByLabel('JavaScript für den Kurzbefehl')).toBeVisible();

    // On the site, in the browser: the bookmark runs and opens the app's form
    await page.goto(`${SITE}/rezepte/gugelhupf`);
    await page.evaluate((script) => new Function(script)(), decodeURIComponent(code.slice('javascript:'.length)));
    await expect(page.getByRole('heading', { level: 1, name: 'Rezept übernehmen' })).toBeVisible();
    await expect(page.getByLabel('Titel')).toHaveValue('Marmorgugelhupf');
    await expect(page.getByRole('textbox', { name: 'Zutaten' })).toHaveValue('250 g Butter\n4 Eier');
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Marmorgugelhupf' })).toBeVisible();
    // Saved with the address of the page: the list knows it
    await page.goto(`/g/${group.id}/recipes/discover?tab=web`);
    await expect(page.getByRole('list', { name: 'Andere Seiten' }).getByRole('listitem').last()).toContainText('gespeichert');
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`the list and the sheet have no accessibility violations (${scheme})`, async ({ page, request }) => {
      await page.emulateMedia({ colorScheme: scheme });
      const { group } = await createHousehold(request);
      await page.goto(`/g/${group.id}/recipes/discover?tab=web`);
      await expect(page.getByRole('list', { name: 'Andere Seiten' }).getByRole('listitem')).toHaveCount(3);
      const found = await axeViolations(page, 'discover, other sites');
      await page.getByRole('button', { name: 'Seiten auswählen' }).click();
      await expect(page.getByRole('dialog', { name: 'Seiten auswählen' })).toBeVisible();
      found.push(...(await axeViolations(page, 'choose sites')));
      expect(found).toEqual([]);
    });
  }
});
