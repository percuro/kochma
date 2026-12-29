import { expect, test, type APIRequestContext } from '@playwright/test';
import { axeViolations, createHousehold, createRecipe, shoppingList, stockOf, stockUp } from './helpers';

const PALATSCHINKEN = {
  title: 'Palatschinken',
  servings: 4,
  ingredients: [{ text: '200 g Mehl' }, { text: '500 ml Milch' }],
  steps: ['Verrühren.', 'Ausbacken.'],
};

async function todayOf(request: APIRequestContext, groupId: number): Promise<string> {
  return ((await (await request.get(`/api/v1/groups/${groupId}/plan`)).json()) as { today: string }).today;
}

function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

async function plan(request: APIRequestContext, groupId: number, data: object) {
  const response = await request.post(`/api/v1/groups/${groupId}/plan/entries`, { data });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as { id: number };
}

test('plan a recipe for today and a note for tomorrow, then move the note', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await createRecipe(request, group.id, PALATSCHINKEN);
  const today = await todayOf(request, group.id);
  // A household opens with its week
  await page.goto(`/g/${group.id}`);
  await expect(page).toHaveURL(new RegExp(`/g/${group.id}/plan$`));
  await expect(page.getByText('Für heute ist noch nichts geplant.')).toBeVisible();

  await page.getByRole('region', { name: /^Heute/ }).getByRole('button', { name: 'Einplanen' }).click();
  const sheet = page.getByRole('dialog', { name: 'Einplanen' });
  // The days at hand are chips to tap; a date field (and a phone's picker over the sheet) only on request
  const days = sheet.getByRole('group', { name: 'Tag' });
  await expect(days.getByRole('button', { name: 'Heute' })).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet.getByLabel('Datum')).toHaveCount(0);
  await days.getByRole('button', { name: 'Anderer Tag' }).click();
  await expect(sheet.getByLabel('Datum')).toHaveValue(today);
  await days.getByRole('button', { name: 'Heute' }).click();
  // What confirms stays in view above the list of recipes
  await expect(sheet.getByRole('button', { name: 'Einplanen' })).toBeInViewport();
  await sheet.getByRole('radio', { name: /Palatschinken/ }).check();
  await sheet.getByRole('button', { name: 'Eine Portion mehr' }).click();
  await sheet.getByRole('button', { name: 'Einplanen' }).click();
  await expect(sheet).toBeHidden();
  const card = page.getByRole('region', { name: /^Heute/ });
  await expect(card).toContainText('Palatschinken');
  await expect(card).toContainText('5 Portionen');
  await expect(card.getByRole('link', { name: 'Kochen' })).toHaveAttribute('href', /cook\?servings=5&plan=\d+$/);

  await page.getByRole('button', { name: /planen$/ }).first().click();
  await sheet.getByRole('group', { name: 'Tag' }).getByRole('button', { name: 'Morgen' }).click();
  await sheet.getByRole('button', { name: 'Frei' }).click();
  await sheet.getByLabel('Eintrag').fill('Auswärts');
  await sheet.getByRole('button', { name: 'Einplanen' }).click();
  await expect(sheet).toBeHidden();
  // On a Sunday tomorrow is in the next week: the plan shows that week
  await expect(page.getByRole('button', { name: /^Auswärts/ })).toBeVisible();

  // Moved to the day after: the entry keeps its text
  await page.getByRole('button', { name: /^Auswärts/ }).click();
  const entry = page.getByRole('dialog', { name: 'Auswärts' });
  // The same chips as when planning; any other date behind "Anderer Tag"
  await expect(entry.getByRole('group', { name: 'Tag' }).getByRole('button', { name: 'Morgen' })).toHaveAttribute('aria-pressed', 'true');
  await entry.getByRole('group', { name: 'Tag' }).getByRole('button', { name: 'Anderer Tag' }).click();
  await entry.getByLabel('Datum').fill(addDays(today, 2));
  await entry.getByRole('button', { name: 'Speichern' }).click();
  await expect(entry).toBeHidden();
  const week = (await (await request.get(`/api/v1/groups/${group.id}/plan?week=${addDays(today, 2)}`)).json()) as { entries: { title: string; day: string }[] };
  expect(week.entries.find((item) => item.title === 'Auswärts')?.day).toBe(addDays(today, 2));
});

test('something planned for another week shows that week', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const today = await todayOf(request, group.id);
  const later = addDays(today, 7);
  await page.goto(`/g/${group.id}/plan`);
  await page.getByRole('region', { name: /^Heute/ }).getByRole('button', { name: 'Einplanen' }).click();
  const sheet = page.getByRole('dialog', { name: 'Einplanen' });
  await sheet.getByRole('group', { name: 'Tag' }).getByRole('button', { name: 'Anderer Tag' }).click();
  await sheet.getByLabel('Datum').fill(later);
  await sheet.getByRole('button', { name: 'Frei' }).click();
  await sheet.getByLabel('Eintrag').fill('Grillfest');
  await sheet.getByRole('button', { name: 'Einplanen' }).click();
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(/[?&]week=\d{4}-\d{2}-\d{2}/);
  await expect(page.getByRole('button', { name: /^Grillfest/ })).toBeVisible();
});

test('the days of this week that are over fold into one line', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const today = await todayOf(request, group.id);
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  test.skip(weekday === 0, 'On a Monday no day of the week is over');
  const monday = addDays(today, -weekday);
  await plan(request, group.id, { day: monday, kind: 'note', note: 'Pizza vom Vortag' });
  await plan(request, group.id, { day: today, kind: 'note', note: 'Suppe' });
  await page.goto(`/g/${group.id}/plan`);
  const week = page.getByRole('list', { name: /–/ });
  // Today is in its own card, not again in the list
  await expect(page.getByRole('region', { name: /^Heute/ }).getByText('Suppe')).toBeVisible();
  await expect(week.getByText('Suppe')).toBeHidden();
  await expect(week.getByText('Pizza vom Vortag')).toBeHidden();
  const toggle = week.getByRole('button', { name: /Vergangene Tage zeigen/ });
  await expect(toggle).toContainText('1 Eintrag');
  await toggle.click();
  await expect(week.getByText('Pizza vom Vortag')).toBeVisible();
  await week.getByRole('button', { name: /Vergangene Tage ausblenden/ }).click();
  await expect(week.getByText('Pizza vom Vortag')).toBeHidden();
});

test('shopping for the plan leaves out what is in the pantry', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const recipe = await createRecipe(request, group.id, PALATSCHINKEN);
  await stockUp(request, group.id, '150 g Mehl');
  const today = await todayOf(request, group.id);
  await plan(request, group.id, { day: today, kind: 'recipe', recipe_id: recipe.id });

  await page.goto(`/g/${group.id}/plan`);
  await expect(page.getByRole('region', { name: /^Heute/ })).toContainText('1 Zutat fehlt noch');
  await page.getByRole('link', { name: 'Einkaufen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Einkaufen für den Plan' })).toBeVisible();
  const flour = page.getByRole('listitem').filter({ hasText: 'Mehl' });
  await expect(flour).toContainText('150 g im Vorrat');
  await expect(flour.getByLabel('Menge Mehl')).toHaveValue('50');
  await page.getByRole('button', { name: '2 Zutaten auf die Liste' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Einkaufsliste' })).toBeVisible();
  await expect.poll(async () => (await shoppingList(request, group.id)).map((item) => [item.product.name, item.amount])).toEqual(
    expect.arrayContaining([['Mehl', '50'], ['Milch', '500']]),
  );
  // Put on the list once: not offered again
  await page.goto(`/g/${group.id}/plan/shopping?start=${today}&end=${today}`);
  await expect(page.getByRole('checkbox', { name: /Palatschinken/ })).not.toBeChecked();
});

test('what the week needs against the pantry: missing first, a word for every line, the rest onto the list', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const recipe = await createRecipe(request, group.id, {
    title: 'Palatschinken', servings: 4, steps: ['Ausbacken.'],
    ingredients: [{ text: '200 g Mehl' }, { text: '500 ml Milch' }, { text: '2 Eier' }, { text: '1 Prise Salz' }],
  });
  await stockUp(request, group.id, '150 g Mehl');
  await stockUp(request, group.id, '6 Eier');
  const milk = await stockUp(request, group.id, '1 l Milch');
  await request.post(`/api/v1/groups/${group.id}/pantry/consume`, { data: { product_id: milk } });
  const today = await todayOf(request, group.id);
  const entry = await plan(request, group.id, { day: today, kind: 'recipe', recipe_id: recipe.id });

  await page.goto(`/g/${group.id}/plan`);
  const section = page.getByRole('region', { name: 'Vorrat für diese Woche' });
  await expect(section).toContainText('1 von 3 Zutaten sind da');
  const lines = section.getByRole('listitem');
  await expect(lines).toHaveCount(3);
  await expect(lines.nth(0)).toContainText(/Milch.*braucht 500 ml.*fehlt/);
  await expect(lines.nth(1)).toContainText(/Mehl.*150 g von 200 g.*reicht nicht/);
  await expect(lines.nth(2)).toContainText(/Eier.*da/);
  // Salt was never bought: the pantry cannot tell
  await expect(section).toContainText('Bei 1 Zutat zählt der Vorrat nicht mit.');

  // One way into shopping for the plan: the button at the head of the week
  await expect(section.getByRole('link')).toHaveCount(0);
  await page.getByRole('link', { name: 'Einkaufen', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Einkaufen für den Plan' })).toBeVisible();
  await page.getByRole('button', { name: /auf die Liste$/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Einkaufsliste' })).toBeVisible();
  await page.goto(`/g/${group.id}/plan`);
  // On the list, still not in the pantry
  await expect(lines.nth(0)).toContainText(/Milch.*steht auf der Liste.*fehlt/);

  // Bought and put away: when nothing is missing, that is one line
  await stockUp(request, group.id, '1 l Milch');
  await stockUp(request, group.id, '1 kg Mehl');
  await page.reload();
  await expect(section).toHaveText('3 Zutaten sind da, bei 1 zählt der Vorrat nicht mit.');
  await expect(lines).toHaveCount(0);

  // Eaten: the week needs nothing any more
  await request.post(`/api/v1/groups/${group.id}/plan/entries/${entry.id}/done`, { data: { done: true } });
  await page.reload();
  await expect(page.getByRole('region', { name: /^Heute/ })).toContainText('Für heute ist alles gegessen.');
  await expect(section).toHaveCount(0);
});

test('today stays on top when another week is shown', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const today = await todayOf(request, group.id);
  await plan(request, group.id, { day: today, kind: 'note', note: 'Suppe' });
  await page.goto(`/g/${group.id}/plan`);
  await page.getByRole('button', { name: 'Nächste Woche' }).click();
  await expect(page).toHaveURL(/week=/);
  const card = page.getByRole('region', { name: /^Heute/ });
  await expect(card).toContainText('Suppe');
  // Its sheet is about this week, not the one shown below; the cross closes it
  await card.getByRole('button', { name: /^Suppe/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Suppe' });
  await expect(sheet.getByRole('heading', { name: 'Suppe' })).toBeFocused();
  await expect(sheet.getByRole('group', { name: 'Tag' }).getByRole('button', { name: 'Heute' })).toHaveAttribute('aria-pressed', 'true');
  await sheet.getByRole('button', { name: 'Schließen' }).click();
  await expect(sheet).toBeHidden();
  await expect(card).toBeVisible();
});

test('cooking from the plan marks it eaten and keeps the leftovers to plan', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const recipe = await createRecipe(request, group.id, PALATSCHINKEN);
  const flour = await stockUp(request, group.id, '1 kg Mehl');
  const today = await todayOf(request, group.id);
  await plan(request, group.id, { day: today, kind: 'recipe', recipe_id: recipe.id });

  await page.goto(`/g/${group.id}/plan`);
  await page.getByRole('region', { name: /^Heute/ }).getByRole('link', { name: 'Kochen' }).click();
  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('button', { name: 'Fertig gekocht' }).click();
  await page.getByRole('button', { name: 'Eine Portion Reste mehr' }).click();
  await page.getByRole('button', { name: 'Eine Portion Reste mehr' }).click();
  await page.getByRole('button', { name: 'Abbuchen und fertig' }).click();

  // Back on the plan: eaten, the flour booked out, two portions in the pantry
  await expect(page).toHaveURL(new RegExp(`/g/${group.id}/plan$`));
  await expect(page.getByRole('listitem').filter({ has: page.getByRole('button', { name: /^Palatschinken/ }) })).toContainText('gegessen');
  await expect.poll(async () => (await stockOf(request, group.id, flour)).total).toBe('800');

  // Any "plan" button opens the sheet; the day is chosen in it (on a Sunday the week has no day left)
  await page.getByRole('button', { name: /planen$/ }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Einplanen' });
  await sheet.getByRole('group', { name: 'Tag' }).getByRole('button', { name: 'Morgen' }).click();
  await sheet.getByRole('button', { name: 'Reste' }).click();
  await sheet.getByRole('radio', { name: /Reste: Palatschinken/ }).check();
  await expect(sheet).toContainText('noch 2 Portionen');
  await sheet.getByRole('button', { name: 'Einplanen' }).click();
  await expect(sheet).toBeHidden();
  await expect.poll(async () => {
    const week = await (await request.get(`/api/v1/groups/${group.id}/plan?week=${addDays(today, 1)}`)).json();
    return week.entries.filter((entry: { kind: string }) => entry.kind === 'leftovers').length;
  }).toBe(1);

  await page.goto(`/g/${group.id}/pantry`);
  await expect(page.getByRole('listitem').filter({ hasText: 'Reste: Palatschinken' })).toContainText('2 Portionen');
});

test('what to do today for tomorrow: thaw, the recipe\'s own note, what is missing', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const recipe = await createRecipe(request, group.id, {
    title: 'Gulasch',
    servings: 4,
    prep_ahead: 'Paprika einweichen',
    ingredients: [{ text: '500 g Rindfleisch' }, { text: '2 Zwiebeln' }],
    steps: [],
  });
  const places = (await (await request.get(`/api/v1/groups/${group.id}/locations`)).json()) as { id: number; name: string }[];
  await stockUp(request, group.id, '500 g Rindfleisch', { location_id: places.find((place) => place.name === 'Tiefkühler')!.id });
  // Onions were there and are used up
  const onions = await stockUp(request, group.id, '2 Zwiebeln');
  expect((await request.post(`/api/v1/groups/${group.id}/pantry/consume`, { data: { product_id: onions } })).status()).toBe(200);
  const today = await todayOf(request, group.id);
  await plan(request, group.id, { day: addDays(today, 1), kind: 'recipe', recipe_id: recipe.id });

  await page.goto(`/g/${group.id}/plan`);
  const card = page.getByRole('region', { name: 'Für morgen vorbereiten' });
  await expect(card).toContainText('Gulasch');
  await expect(card).toContainText('Auftauen: Rindfleisch');
  await expect(card).toContainText('Paprika einweichen');
  await expect(card).toContainText('Fehlt noch: Zwiebeln');
  await card.getByRole('link', { name: 'Für morgen einkaufen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Einkaufen für den Plan' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`start=${addDays(today, 1)}&end=${addDays(today, 1)}`));
  // The recipe says it too
  await page.goto(`/g/${group.id}/recipes/${recipe.id}`);
  await expect(page.getByText('Am Vortag: Paprika einweichen')).toBeVisible();
});

test('the recipes the pantry covers', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await createRecipe(request, group.id, PALATSCHINKEN);
  await createRecipe(request, group.id, { title: 'Brot', servings: 1, ingredients: [{ text: '500 g Mehl' }], steps: [] });
  await stockUp(request, group.id, '1 kg Mehl');
  await page.goto(`/g/${group.id}/recipes`);
  const list = page.getByRole('list', { name: 'Rezepte' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await page.getByRole('button', { name: 'Kochbar mit Vorrat' }).click();
  await expect(list.getByRole('listitem')).toHaveText([/Brot/]);
});

test('without a connection the week can be read', async ({ page, request, context }) => {
  const { group } = await createHousehold(request);
  await plan(request, group.id, { day: await todayOf(request, group.id), kind: 'note', note: 'Pizza' });
  await page.goto(`/g/${group.id}/plan`);
  await expect(page.getByRole('button', { name: /^Pizza/ })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('app:cache')?.includes('Pizza') ?? false)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: /^Pizza/ })).toBeVisible();
  await expect(page.getByText('Ohne Verbindung siehst du den Plan')).toBeVisible();
  await context.setOffline(false);
});

test('drag an entry to another day with the mouse', async ({ page, request }, testInfo) => {
  // Only with a fine pointer; on the phone the sheet moves entries (tested above)
  test.skip(testInfo.project.name !== 'chromium', 'mouse only');
  const { group } = await createHousehold(request);
  const today = await todayOf(request, group.id);
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  // A week in the future, so the card for today stays out of the way
  const monday = addDays(today, 14 - weekday);
  await plan(request, group.id, { day: monday, kind: 'note', note: 'Grillen bei Oma' });
  await page.goto(`/g/${group.id}/plan?week=${monday}`);

  const entry = page.getByRole('button', { name: /Grillen bei Oma/ });
  const wednesday = page.locator('.plan-week li').filter({ hasText: 'Mittwoch:' });
  await entry.dragTo(wednesday);
  await expect(page.getByRole('status').filter({ hasText: 'Grillen bei Oma auf Mittwoch verschoben' })).toBeVisible();
  await expect(page.locator('.plan-week li').filter({ hasText: 'Grillen bei Oma' })).toContainText('Mi');
  const week = (await (await request.get(`/api/v1/groups/${group.id}/plan?week=${monday}`)).json()) as { entries: { day: string }[] };
  expect(week.entries.map((item) => item.day)).toEqual([addDays(monday, 2)]);
});

interface Slot { id: number; name: string; kind: string | null }

async function slotsOf(request: APIRequestContext, groupId: number): Promise<Slot[]> {
  return ((await (await request.get(`/api/v1/groups/${groupId}/plan`)).json()) as { slots: Slot[] }).slots;
}

test('breakfast, a snack from the pantry, lunch and dinner', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const slots = await slotsOf(request, group.id);
  expect(slots.map((slot) => [slot.name, slot.kind])).toEqual([
    ['Frühstück', 'breakfast'], ['Vormittagssnack', 'snack'], ['Mittagessen', 'main'], ['Nachmittagssnack', 'snack'], ['Abendessen', 'main'],
  ]);
  const porridge = await createRecipe(request, group.id, {
    title: 'Porridge', servings: 2, meals: ['breakfast'], ingredients: [{ text: '100 g Haferflocken' }], steps: ['Kochen.'],
  });
  await createRecipe(request, group.id, PALATSCHINKEN);
  const apples = await stockUp(request, group.id, '3 Apfel');
  const today = await todayOf(request, group.id);

  // "Einplanen" opens dinner, what a household plans most; for breakfast what suits it comes first
  await page.goto(`/g/${group.id}/plan`);
  await page.getByRole('region', { name: /^Heute/ }).getByRole('button', { name: 'Einplanen' }).click();
  const sheet = page.getByRole('dialog', { name: 'Einplanen' });
  const meal = sheet.getByRole('group', { name: 'Mahlzeit' }).getByRole('button', { pressed: true });
  await expect(meal).toHaveText(slots[4].name);
  await sheet.getByRole('group', { name: 'Mahlzeit' }).getByRole('button', { name: slots[0].name }).click();
  await expect(meal).toHaveText(slots[0].name);
  const choices = sheet.getByRole('list', { name: 'Rezept' }).getByRole('listitem');
  await expect(choices).toHaveText([/Porridge.*passt zu „Frühstück“/, /Palatschinken/]);
  await sheet.getByRole('radio', { name: /Porridge/ }).check();
  await sheet.getByRole('button', { name: 'Einplanen' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: /^Porridge/ })).toBeVisible();

  // The morning snack: from the pantry, unless something else is chosen
  const weekday = new Intl.DateTimeFormat('de-AT', { weekday: 'long', timeZone: 'UTC' }).format(Date.parse(`${today}T00:00:00Z`));
  await page.getByRole('button', { name: new RegExp(`^${weekday}, .* planen$`) }).click();
  await sheet.getByRole('group', { name: 'Mahlzeit' }).getByRole('button', { name: slots[1].name }).click();
  await expect(meal).toHaveText(slots[1].name);
  await expect(sheet.getByRole('button', { name: 'Vorrat', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const apple = sheet.getByRole('radio', { name: /Apfel/ });
  await expect(apple).toHaveAccessibleName('Apfel im Vorrat: 3 Stück');
  await apple.check();
  await expect(sheet.getByLabel('Menge')).toHaveValue('1');
  expect(await axeViolations(page, 'plan, from the pantry')).toEqual([]);
  await sheet.getByRole('button', { name: 'Einplanen' }).click();
  await expect(sheet).toBeHidden();
  await expect.poll(async () => {
    const week = (await (await request.get(`/api/v1/groups/${group.id}/plan`)).json()) as { entries: { kind: string; slot_id: number; amount: string | null }[] };
    return week.entries.filter((entry) => entry.kind === 'product').map((entry) => [entry.slot_id, entry.amount]);
  }).toEqual([[slots[1].id, '1']]);

  // Eaten: the apple is booked out of the pantry
  await page.getByRole('button', { name: /^Apfel/ }).click();
  const entry = page.getByRole('dialog', { name: 'Apfel' });
  await entry.getByRole('button', { name: 'Gegessen' }).click();
  await expect(entry).toBeHidden();
  await expect.poll(async () => (await stockOf(request, group.id, apples)).total).toBe('2');

  // The recipe says what it suits
  await page.goto(`/g/${group.id}/recipes/${porridge.id}`);
  await expect(page.locator('.facts')).toContainText('Frühstück');
});

test('a meal says what it is', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await page.goto(`/g/${group.id}/plan/meals`);
  const brunch = page.getByLabel('Neue Mahlzeit');
  await brunch.fill('Brunch');
  await page.getByLabel('Art', { exact: true }).selectOption('breakfast');
  await page.getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(page.getByLabel('Art von „Brunch“')).toHaveValue('breakfast');
  await page.getByLabel('Art von „Nachmittagssnack“').selectOption('');
  await expect.poll(async () => (await slotsOf(request, group.id)).map((slot) => [slot.name, slot.kind])).toContainEqual(['Nachmittagssnack', null]);
  expect(await axeViolations(page, 'meals')).toEqual([]);
});
