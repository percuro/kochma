import { createServer, type Server } from 'node:http';
import { expect, test } from '@playwright/test';
import { axeViolations, createHousehold, samplePhoto } from './helpers';

// Recipes read from photos and texts. The instance talks to a stand-in for the Anthropic API that
// this file starts on localhost:8766 (the real client is used, only the address differs). Needs an
// instance started with ANTHROPIC_API_KEY=test and ANTHROPIC_BASE_URL=http://localhost:8766.
test.describe('recipes from photos and texts', () => {
  test.skip(!process.env.E2E_AI, 'set E2E_AI=1 for an instance that uses the stand-in API on localhost:8766');
  const PORT = 8766;
  let server: Server;
  const requests: { model: string; images: string[]; text: string; effort: unknown }[] = [];

  const knoedel = {
    title: 'Marillenknödel',
    description: null,
    servings: 4,
    prep_minutes: 30,
    cook_minutes: null,
    ingredients: [
      { text: '500 g Topfen', section: 'Für den Teig' },
      { text: '150 g Zucker', section: 'Für den Teig' },
      { text: '12 Marillen', section: null },
    ],
    steps: ['Teig kneten.', 'Knödel formen und 12 Minuten ziehen lassen.'],
    tags: ['Mehlspeise'],
    source_name: 'Die gute Küche, S. 212',
    unclear: ['Menge Zucker schwer lesbar: 150 g oder 180 g'],
  };
  const pasta = { ...knoedel, title: 'Feta-Pasta', ingredients: [{ text: '200 g Feta', section: null }], steps: ['Alles backen.'], source_name: null, unclear: [] };

  test.beforeAll(async () => {
    server = createServer((incoming, response) => {
      const chunks: Buffer[] = [];
      incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
      incoming.on('end', () => {
        if (incoming.method !== 'POST' || !incoming.url?.startsWith('/v1/messages')) {
          response.writeHead(404).end();
          return;
        }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          model: string;
          output_config?: { effort?: unknown };
          messages: { content: { type: string; text?: string; source?: { media_type: string; data: string } }[] }[];
        };
        const content = body.messages[0].content;
        const text = content.filter((block) => block.type === 'text').map((block) => block.text).join('\n');
        const images = content.filter((block) => block.type === 'image').map((block) => `${block.source!.media_type}:${block.source!.data.slice(0, 4)}`);
        requests.push({ model: body.model, images, text, effort: body.output_config?.effort });
        // What the "model" finds depends on a word in the text, so each test gets its answer
        const recipes = text.includes('ZWEI') ? [knoedel, pasta] : text.includes('NICHTS') ? [] : [knoedel];
        const message = {
          id: 'msg_e2e',
          type: 'message',
          role: 'assistant',
          model: body.model,
          content: [{ type: 'text', text: JSON.stringify({ recipes }) }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 3000, output_tokens: 800 },
        };
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(message));
      });
    });
    await new Promise<void>((resolve) => server.listen(PORT, resolve));
  });

  test.afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  test('a photo of a cookbook page becomes a draft; the page can be the recipe\'s picture', async ({ page, request, browser }) => {
    const { group } = await createHousehold(request);
    const png = await samplePhoto(browser);
    await page.goto(`/g/${group.id}/recipes`);
    await page.getByRole('link', { name: 'Importieren' }).click();
    await page.getByRole('button', { name: 'Foto', exact: true }).click();
    await expect(page.getByText('gehen zum Lesen an Anthropic')).toBeVisible();
    expect(await axeViolations(page, 'import by photo')).toEqual([]);

    await page.getByLabel('Fotos aufnehmen oder auswählen').setInputFiles({ name: 'seite.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByRole('img', { name: 'Foto 1' })).toBeVisible();
    const before = requests.length;
    await page.getByRole('button', { name: 'Rezept erkennen' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Rezept übernehmen' })).toBeVisible();
    await expect(page.getByLabel('Titel')).toHaveValue('Marillenknödel');
    await expect(page.getByRole('textbox', { name: 'Zutaten' })).toHaveValue('Für den Teig:\n500 g Topfen\n150 g Zucker\n12 Marillen');
    await expect(page.getByLabel('Name der Quelle')).toHaveValue('Die gute Küche, S. 212');
    // What the model was not sure about stands above the form
    await expect(page.getByRole('note')).toContainText('Menge Zucker schwer lesbar: 150 g oder 180 g');
    expect(await axeViolations(page, 'form with a draft from a photo')).toEqual([]);
    // The picture went out as a JPEG the server made, to the model of the instance
    expect(requests.slice(before)).toEqual([{ model: 'claude-sonnet-5-5', images: ['image/jpeg:/9j/'], text: 'The photos above are the material.', effort: 'medium' }]);
    // Nothing is saved until the form is
    expect(await (await request.get(`/api/v1/groups/${group.id}/recipes`)).json()).toEqual([]);

    await page.getByLabel('Foto 1 als Rezeptbild übernehmen').check();
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Marillenknödel' })).toBeVisible();
    const cover = page.getByRole('img', { name: 'Foto: Marillenknödel' });
    await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(640);
    await expect(page.getByRole('region', { name: 'Zutaten' }).getByRole('listitem')).toHaveText(['500 gTopfen', '150 gZucker', '12Marillen']);
  });

  test('a pasted text with several recipes offers a choice; one without a recipe says so', async ({ page, request }) => {
    const { group } = await createHousehold(request);
    await page.goto(`/g/${group.id}/recipes/import?tab=text`);
    const text = page.getByLabel('Text mit dem Rezept');
    await text.fill('NICHTS als ein schönes Bild');
    await page.getByRole('button', { name: 'Rezept erkennen' }).click();
    await expect(page.getByRole('alert')).toContainText('Darin wurde kein Rezept gefunden');

    await text.fill('ZWEI Rezepte: Marillenknödel und Feta-Pasta …');
    await page.getByLabel('Link zum Beitrag').fill('https://www.instagram.com/reel/Cabc123/');
    await page.getByRole('button', { name: 'Rezept erkennen' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Mehrere Rezepte gefunden' })).toBeVisible();
    await page.getByRole('button', { name: /Feta-Pasta/ }).click();
    await expect(page.getByLabel('Titel')).toHaveValue('Feta-Pasta');
    await expect(page.getByLabel('Quelle (Webadresse)')).toHaveValue('https://www.instagram.com/reel/Cabc123/');
    await expect(page.getByRole('note')).toHaveCount(0);
  });

  test('a shared Instagram link asks for the text instead of fetching the page', async ({ page, request }) => {
    const { group } = await createHousehold(request);
    // The household is the one used last on this device once its page has loaded
    await page.goto(`/g/${group.id}/recipes`);
    await expect(page.getByRole('heading', { level: 1, name: 'Rezepte' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    // What "Share" in another app hands over: mostly a text with the link in it
    await page.goto('/share?text=' + encodeURIComponent('Schau mal https://www.instagram.com/reel/Cabc123/'));
    await expect(page).toHaveURL(new RegExp(`/g/${group.id}/recipes/import`));
    await expect(page.getByRole('status').filter({ hasText: 'nur in ihrer eigenen App' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Text', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Link zum Beitrag')).toHaveValue('https://www.instagram.com/reel/Cabc123/');
    expect(await axeViolations(page, 'import by text')).toEqual([]);

    // The same when the link is typed into the web address field
    await page.getByRole('button', { name: 'Webadresse' }).click();
    await page.getByLabel('Adresse der Seite mit dem Rezept').fill('https://www.instagram.com/p/Cxyz/');
    await page.getByRole('button', { name: 'Rezept laden' }).click();
    await expect(page.getByLabel('Link zum Beitrag')).toHaveValue('https://www.instagram.com/p/Cxyz/');
  });
});
