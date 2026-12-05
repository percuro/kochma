import { createServer, type Server } from 'node:http';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { axeViolations, createHousehold, createRecipe, SHAKSHUKA, shoppingList } from './helpers';

const DAL = { title: 'Dal', servings: 4, prep_minutes: 10, cook_minutes: 15, tags: ['vegan'], ingredients: [{ text: '250 g rote Linsen' }], steps: ['Kochen.'] };
const KNOEDEL = { title: 'Spinatknödel', servings: 4, tags: ['Knödel'], ingredients: [{ text: '300 g Spinat' }, { text: '250 g Knödelbrot' }], steps: ['Formen.', 'Kochen.'] };

async function todayOf(request: APIRequestContext, groupId: number): Promise<string> {
  return ((await (await request.get(`/api/v1/groups/${groupId}/plan`)).json()) as { today: string }).today;
}

const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const mondayOf = (iso: string) => addDays(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7));

interface Week {
  slots: { id: number; name: string }[];
  entries: { day: string; title: string; slot_id: number | null; servings: number | null }[];
}
const weekOf = async (request: APIRequestContext, groupId: number, day: string) =>
  (await (await request.get(`/api/v1/groups/${groupId}/plan?week=${day}`)).json()) as Week;

test('suggest next week, swap one recipe, leave a day free, take it over', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const shakshuka = await createRecipe(request, group.id, SHAKSHUKA);
  for (const recipe of [DAL, KNOEDEL]) await createRecipe(request, group.id, recipe);
  // Shakshuka was on the table today: once there is a history, the others say they never were
  await request.post(`/api/v1/groups/${group.id}/recipes/${shakshuka.id}/cooked`, { data: {} });
  const next = addDays(mondayOf(await todayOf(request, group.id)), 7);
  // Wednesday's dinner is planned already: it stays
  const dinner = (await weekOf(request, group.id, next)).slots.find((slot) => slot.name === 'Abendessen')!;
  await request.post(`/api/v1/groups/${group.id}/plan/entries`, { data: { day: addDays(next, 2), slot_id: dinner.id, kind: 'note', note: 'Auswärts' } });

  await page.goto(`/g/${group.id}/plan?week=${next}`);
  await page.getByRole('button', { name: 'Vorschlagen' }).click();
  const sheet = page.getByRole('dialog', { name: 'Woche vorschlagen' });
  // Dinner to start with; which meals is a choice of several
  const meals = sheet.getByRole('group', { name: 'Mahlzeiten' });
  await expect(meals.getByRole('button', { pressed: true })).toHaveText(['Abendessen']);
  expect(await axeViolations(page, 'the sheet that asks what to suggest')).toEqual([]);
  await sheet.getByRole('button', { name: 'Vorschlagen' }).click();

  // Three recipes for six free dinners: each once, with what speaks for it
  const list = sheet.getByRole('list', { name: /^Vorschlag für/ });
  await expect(list.getByRole('listitem')).toHaveCount(3);
  await expect(list).toContainText('noch nie gekocht');
  await expect(sheet.getByText('Für 3 Mahlzeiten ist kein weiteres passendes Rezept da.')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Übernehmen (3)' })).toBeInViewport();
  expect(await axeViolations(page, 'a suggested week')).toEqual([]);
  // Nothing is saved yet
  expect((await weekOf(request, group.id, next)).entries.map((entry) => entry.title)).toEqual(['Auswärts']);

  // "Another one" with no recipe left leaves that meal open; a day can also be left free
  await list.getByRole('button', { name: /^Anderes Rezept statt „Dal“/ }).click();
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list).not.toContainText('Dal');
  await list.getByRole('button', { name: /freilassen \(ohne „Shakshuka“\)$/ }).click();
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await sheet.getByRole('button', { name: 'Übernehmen (1)' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText('1 Mahlzeit ist eingeplant')).toBeVisible();

  const week = await weekOf(request, group.id, next);
  const planned = week.entries.filter((entry) => entry.title !== 'Auswärts');
  expect(planned.map((entry) => [entry.title, entry.slot_id, entry.servings])).toEqual([['Spinatknödel', dinner.id, 4]]);
  expect(planned[0].day).not.toBe(addDays(next, 2));
  await expect(page.getByRole('button', { name: /^Spinatknödel/ })).toBeVisible();
  // The meals chosen are remembered on the device
  await page.getByRole('button', { name: 'Vorschlagen' }).click();
  await sheet.getByRole('group', { name: 'Mahlzeiten' }).getByRole('button', { name: 'Mittagessen' }).click();
  await sheet.getByRole('button', { name: 'Vorschlagen' }).click();
  await expect(sheet.getByRole('list', { name: /^Vorschlag für/ }).getByRole('listitem')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Vorschlagen' }).click();
  await expect(sheet.getByRole('group', { name: 'Mahlzeiten' }).getByRole('button', { pressed: true })).toHaveText(['Mittagessen', 'Abendessen']);
});

test('repeat a week: what was planned comes on the same weekdays', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const dal = await createRecipe(request, group.id, DAL);
  const monday = mondayOf(await todayOf(request, group.id));
  const dinner = (await weekOf(request, group.id, monday)).slots.find((slot) => slot.name === 'Abendessen')!;
  // This Sunday there is dal for six
  await request.post(`/api/v1/groups/${group.id}/plan/entries`, {
    data: { day: addDays(monday, 6), slot_id: dinner.id, kind: 'recipe', recipe_id: dal.id, servings: 6 },
  });

  await page.goto(`/g/${group.id}/plan?week=${addDays(monday, 7)}`);
  await page.getByRole('button', { name: 'Vorschlagen' }).click();
  const sheet = page.getByRole('dialog', { name: 'Woche vorschlagen' });
  await sheet.getByText('Eine frühere Woche wiederholen').click();
  // The weeks before the one shown, the nearest first: that is this week
  await sheet.getByRole('group', { name: 'Eine frühere Woche wiederholen' }).getByRole('button').first().click();
  const repeated = page.getByRole('dialog', { name: 'Woche wiederholen' });
  await expect(repeated.getByRole('listitem')).toHaveText([/Dal/]);
  await repeated.getByRole('button', { name: 'Übernehmen (1)' }).click();
  await expect(repeated).toBeHidden();
  const week = await weekOf(request, group.id, addDays(monday, 7));
  expect(week.entries.map((entry) => [entry.day, entry.title, entry.servings])).toEqual([[addDays(monday, 13), 'Dal', 6]]);
});

// A wish in words is read by a model: the instance talks to a stand-in for the Anthropic API that
// this file starts on localhost:8766 (as tests/ai-import.spec.ts does; the tests run one after another).
test.describe('a wish for the week', () => {
  test.skip(!process.env.E2E_AI, 'set E2E_AI=1 for an instance that uses the stand-in API on localhost:8766');
  const PORT = 8766;
  let server: Server;
  const wishes: string[] = [];

  test.beforeAll(async () => {
    server = createServer((incoming, response) => {
      const chunks: Buffer[] = [];
      incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
      incoming.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { messages: { content: { text?: string }[] }[] };
        const text = body.messages[0].content.map((block) => block.text ?? '').join('\n');
        wishes.push(text.split('\n')[0]);
        // The "model" knows the household's recipes from the request: one JSON object per line
        const recipes = text.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line) as { id: number; title: string; tags: string[] });
        const answer = {
          prefer: recipes.filter((recipe) => recipe.tags.includes('vegan')).map((recipe) => recipe.id),
          avoid: recipes.filter((recipe) => recipe.title === 'Shakshuka').map((recipe) => recipe.id),
          note: 'Veganes zuerst, ohne Eier.',
        };
        const message = {
          id: 'msg_e2e', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text: JSON.stringify(answer) }],
          stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 900, output_tokens: 60 },
        };
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(message));
      });
    });
    await new Promise<void>((resolve) => server.listen(PORT, resolve));
  });

  test.afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  test('a wish puts recipes forward and leaves others out; the rules still plan the week', async ({ page, request }) => {
    const { group } = await createHousehold(request);
    for (const recipe of [SHAKSHUKA, DAL, KNOEDEL]) await createRecipe(request, group.id, recipe);
    const next = addDays(mondayOf(await todayOf(request, group.id)), 7);
    await page.goto(`/g/${group.id}/plan?week=${next}`);
    await page.getByRole('button', { name: 'Vorschlagen' }).click();
    const sheet = page.getByRole('dialog', { name: 'Woche vorschlagen' });
    // Where the wish goes is said where it is written
    await expect(sheet.getByText('Den Wunsch liest ein Modell von Anthropic')).toBeVisible();
    await sheet.getByLabel('Wunsch für diese Woche (freiwillig)').fill('vegan, bitte ohne Eier');
    await sheet.getByRole('button', { name: 'Vorschlagen' }).click();

    await expect(sheet.getByText('Veganes zuerst, ohne Eier.')).toBeVisible();
    const items = sheet.getByRole('list', { name: /^Vorschlag für/ }).getByRole('listitem');
    await expect(items).toHaveCount(2);
    // What was wished for comes first in the week and says so
    await expect(items.first()).toContainText('Dal');
    await expect(items.first()).toContainText('gewünscht');
    await expect(sheet).not.toContainText('Shakshuka');
    expect(wishes.at(-1)).toBe('Wish: vegan, bitte ohne Eier');
  });
});

test('one apple, three apples: a line names the product by its amount', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const recipe = await createRecipe(request, group.id, { title: 'Bratapfel', servings: 1, ingredients: [{ text: '1 Apfel' }, { text: '20 g Butter' }], steps: ['Backen.'] });
  // "Äpfel" on the list is the recipe's "Apfel": one product, which knows both forms from now on
  await request.post(`/api/v1/groups/${group.id}/shopping`, { data: { text: '3 Äpfel' } });
  const items = await shoppingList(request, group.id);
  expect(items.map((item) => item.product.id)).toEqual([recipe.ingredients[0].product.id]);

  await page.goto(`/g/${group.id}/recipes/${recipe.id}`);
  const lines = page.getByRole('region', { name: 'Zutaten' }).getByRole('listitem');
  await expect(lines.first()).toHaveText(/^1\s*Apfel/);
  await page.getByRole('button', { name: 'Eine Portion mehr' }).click();
  await expect(lines.first()).toHaveText(/^2\s*Äpfel/);
  await page.goto(`/g/${group.id}/shopping`);
  await expect(page.getByRole('checkbox', { name: /Äpfel/ })).toBeVisible();
});
