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

  test('a photo of a cookbook page becomes a recipe at once; what was unclear stands on it', async ({ page, request, browser }) => {
    const { group } = await createHousehold(request);
    const png = await samplePhoto(browser);
    await page.goto(`/g/${group.id}/recipes`);
    // Where photos and texts go is said where they are given
    await expect(page.getByText('Text und Fotos liest ein Modell von Anthropic')).toBeVisible();
    expect(await axeViolations(page, 'recipes with the field to add one')).toEqual([]);

    const before = requests.length;
    await page.getByLabel('Fotos mit dem Rezept auswählen').setInputFiles({ name: 'seite.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByRole('heading', { level: 1, name: 'Marillenknödel' })).toBeVisible();
    // What the model was not sure about stands on the saved recipe, with the ways on
    const notice = page.getByRole('status').filter({ hasText: 'Gespeichert. Sieh das Rezept kurz durch.' });
    await expect(notice).toContainText('Menge Zucker schwer lesbar: 150 g oder 180 g');
    await expect(notice.getByRole('link', { name: 'Bearbeiten' })).toBeVisible();
    expect(await axeViolations(page, 'a recipe just read from a photo')).toEqual([]);
    // The picture went out as a JPEG the server made, to the model of the instance
    expect(requests.slice(before)).toEqual([{ model: 'claude-sonnet-5-5', images: ['image/jpeg:/9j/'], text: 'The photos above are the material.', effort: 'medium' }]);
    await expect(page.getByRole('region', { name: 'Zutaten' }).getByRole('listitem')).toHaveText(['500 gTopfen', '150 gZucker', '12Marillen']);
    const saved = (await (await request.get(`/api/v1/groups/${group.id}/recipes`)).json()) as { id: number; title: string }[];
    expect(saved.map((recipe) => recipe.title)).toEqual(['Marillenknödel']);
    const full = (await (await request.get(`/api/v1/groups/${group.id}/recipes/${saved[0].id}`)).json()) as { source_name: string };
    expect(full.source_name).toBe('Die gute Küche, S. 212');

    // "Looks right" puts the notice away
    await notice.getByRole('button', { name: 'Passt so' }).click();
    await expect(notice).toBeHidden();
  });

  test('a pasted text with several recipes asks which to keep; one without a recipe says so', async ({ page, request }) => {
    const { group } = await createHousehold(request);
    await page.goto(`/g/${group.id}/recipes`);
    const field = page.getByRole('textbox', { name: 'Link oder Text mit einem Rezept' });
    await field.fill('NICHTS als ein schönes Bild');
    await page.getByRole('button', { name: 'Hinzufügen' }).click();
    await expect(page.getByRole('alert')).toContainText('Darin wurde kein Rezept gefunden');

    // A link in the text is kept as the source
    await field.fill('ZWEI Rezepte: Marillenknödel und Feta-Pasta …\nhttps://www.instagram.com/reel/Cabc123/');
    await page.getByRole('button', { name: 'Hinzufügen' }).click();
    const sheet = page.getByRole('dialog', { name: 'Mehrere Rezepte gefunden' });
    await expect(sheet).toBeVisible();
    expect(await axeViolations(page, 'several recipes found')).toEqual([]);
    await sheet.getByRole('button', { name: /Feta-Pasta/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Feta-Pasta' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'www.instagram.com' })).toHaveAttribute('href', 'https://www.instagram.com/reel/Cabc123/');
    expect(((await (await request.get(`/api/v1/groups/${group.id}/recipes`)).json()) as unknown[]).length).toBe(1);

    // Or all of them at once
    await page.goto(`/g/${group.id}/recipes`);
    await field.fill('ZWEI Rezepte noch einmal');
    await page.getByRole('button', { name: 'Hinzufügen' }).click();
    await sheet.getByRole('button', { name: 'Alle 2 speichern' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('list', { name: 'Rezepte' }).getByRole('link')).toHaveCount(3);
  });

  test('a shared Instagram link asks for the text instead of fetching the page', async ({ page, request }) => {
    const { group } = await createHousehold(request);
    // The household is the one used last on this device once its page has loaded
    await page.goto(`/g/${group.id}/recipes`);
    await expect(page.getByRole('heading', { level: 1, name: 'Rezepte' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    // What "Share" in another app hands over: mostly a text with the link in it
    // (the stand-in finds NICHTS in it, as a model would in "look at this")
    await page.goto('/share?text=' + encodeURIComponent('NICHTS als: Schau mal https://www.instagram.com/reel/Cabc123/'));
    await expect(page).toHaveURL(new RegExp(`/g/${group.id}/recipes$`));
    await expect(page.getByRole('status').filter({ hasText: 'nur in ihrer eigenen App' })).toBeVisible();
    expect(await axeViolations(page, 'a shared post that needs its text')).toEqual([]);

    // The caption pasted next is read, with the post as its source
    await page.getByRole('textbox', { name: 'Link oder Text mit einem Rezept' }).fill('Marillenknödel wie von Oma: 500 g Topfen …');
    await page.getByRole('button', { name: 'Hinzufügen' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Marillenknödel' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Die gute Küche, S. 212' })).toHaveAttribute('href', 'https://www.instagram.com/reel/Cabc123/');

    // The same when the link is typed into the field
    await page.goto(`/g/${group.id}/recipes`);
    await page.getByRole('textbox', { name: 'Link oder Text mit einem Rezept' }).fill('https://www.instagram.com/p/Cxyz/');
    await page.getByRole('button', { name: 'Hinzufügen' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'nur in ihrer eigenen App' })).toBeVisible();
  });
});
