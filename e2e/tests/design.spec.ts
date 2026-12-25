import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addToList, anonymousPage, APP_NAME, axeOfWholePage, createHousehold, createRecipe, openSetting, stockUp } from './helpers';

/** The pages of a household with something in it, and the profile. */
async function pagesOf(page: Page) {
  const { group } = await createHousehold(page.request);
  const recipe = await createRecipe(page.request, group.id);
  await createRecipe(page.request, group.id, { title: 'Ofengemüse mit Kichererbsen und Zitronenjoghurt', tags: ['vegan'], cook_minutes: 45 });
  for (const text of ['2 l Milch', 'Vollkornknäckebrot mit Sesam', '500 g Mehl']) await addToList(page.request, group.id, text);
  const flour = await stockUp(page.request, group.id, '1 kg Mehl', { best_before: '2027-03-01' });
  await stockUp(page.request, group.id, '1 l Vollmilch', { best_before: '2026-01-02' });
  const g = `/g/${group.id}`;
  // A week with a recipe, a note and something that runs out soon
  const { today } = (await (await page.request.get(`/api/v1/groups/${group.id}/plan`)).json()) as { today: string };
  for (const data of [{ kind: 'recipe', recipe_id: recipe.id }, { kind: 'note', note: 'Auswärts' }]) {
    expect((await page.request.post(`/api/v1/groups/${group.id}/plan/entries`, { data: { day: today, ...data } })).status()).toBe(201);
  }
  await stockUp(page.request, group.id, '200 g Spinat', { best_before: today });
  // The plan says what the week needs against the pantry: one line that is there, one that is not enough
  await stockUp(page.request, group.id, '10 Eier');
  await stockUp(page.request, group.id, '500 g Tomaten');
  // Someone who must not eat eggs: the recipe and the list say so
  const child = (await (await page.request.post(`/api/v1/groups/${group.id}/eaters`, { data: { name: 'Emma' } })).json()) as { id: number };
  await page.request.put(`/api/v1/groups/${group.id}/eaters/${child.id}/dislikes`, {
    data: { items: [{ food_group: 'eggs', level: 'allergy' }, { food_group: 'onions' }] },
  });
  return [
    `${g}/recipes`,
    `${g}/recipes/${recipe.id}`,
    `${g}/recipes/${recipe.id}/edit`,
    `${g}/recipes/${recipe.id}/cook`,
    `${g}/recipes/new`,
    `${g}/recipes/import`,
    `${g}/more`,
    `${g}/shopping`,
    `${g}/shopping/aisles`,
    `${g}/plan`,
    `${g}/plan/meals`,
    `${g}/plan/shopping`,
    `${g}/pantry`,
    `${g}/pantry/${flour}`,
    `${g}/pantry/inventory`,
    `${g}/pantry/places`,
    `${g}/shopping/put-away`,
    `${g}/household`,
    `${g}/household/kitchen`,
    `${g}/household/kitchen?tab=units`,
    `${g}/household/eaters`,
    '/profile',
  ];
}

async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForLoadState('networkidle');
  if (path.endsWith('/plan')) await expect(page.getByRole('region', { name: 'Vorrat für diese Woche' })).toBeVisible();
}

for (const scheme of ['light', 'dark'] as const) {
  test(`no accessibility violations in the ${scheme} scheme (WCAG 2.2 AA)`, async ({ page, browser }) => {
    // Every page of a household, each checked by axe: WebKit takes about half a minute
    test.setTimeout(90_000);
    await page.emulateMedia({ colorScheme: scheme });
    const found: string[] = [];
    const scan = async (target: Page, path: string) => {
      await open(target, path);
      // The bar that saves the form lies over whatever field is scrolled under it: judged with the form in full.
      // That a field with the focus stays clear of the bar is the next test
      if (path.endsWith('/edit')) return void found.push(...(await axeOfWholePage(target, path)));
      const result = await new AxeBuilder({ page: target }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      found.push(...result.violations.map((v) => `${path}: ${v.id} (${v.nodes.length}) ${v.nodes[0].target.join(' ')}`));
    };
    for (const path of await pagesOf(page)) await scan(page, path);

    const anonymous = await anonymousPage(browser);
    await anonymous.page.emulateMedia({ colorScheme: scheme });
    await scan(anonymous.page, '/');
    await anonymous.context.close();
    expect(found).toEqual([]);
  });
}

test('a field that takes the focus is not hidden by what floats over the page', async ({ page }) => {
  const paths = await pagesOf(page);
  for (const size of [{ width: 390, height: 700 }, { width: 1000, height: 700 }]) {
    await page.setViewportSize(size);
    await open(page, paths.find((path) => path.endsWith('/edit'))!);
    const fields = page.locator('main :is(input, textarea, select):visible');
    const hidden: string[] = [];
    for (let index = 0; index < await fields.count(); index++) {
      const field = fields.nth(index);
      // Down to it from the top, as the keyboard does
      await page.evaluate(() => window.scrollTo(0, 0));
      const seen = await field.evaluate(async (element: HTMLElement) => {
        element.focus();
        // WebKit scrolls to it with the next frames
        for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
        const box = element.getBoundingClientRect();
        // All of a field down to its lower edge; of a text its first line, where the cursor stands
        const y = element.matches('textarea') ? box.top + 12 : box.bottom - 6;
        const top = document.elementFromPoint(box.left + box.width / 2, y);
        return !!top && (top === element || element.contains(top) || !!top.closest('label')?.contains(element));
      });
      if (!seen) hidden.push(`${size.width}: ${await field.evaluate((element) => element.outerHTML.slice(0, 80))}`);
    }
    expect(hidden).toEqual([]);
  }
});

test('every page fits a window 320 px wide without scrolling sideways', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of await pagesOf(page)) {
    await open(page, path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test('the window title follows the page, the navigation follows the width', async ({ page }) => {
  const [recipes] = await pagesOf(page);
  await open(page, recipes);
  await expect(page).toHaveTitle(`Rezepte · ${APP_NAME}`);

  const navigation = page.getByRole('navigation', { name: 'Bereiche' });
  const position = () => navigation.evaluate((element) => getComputedStyle(element).position);
  // Phone and tablet: at the bottom, within reach of the thumb; wide window: in the top bar
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, recipes);
  expect(await position()).toBe('fixed');
  // Fixed to the window, not to the header it belongs to, whose place for the way back it would cover
  expect((await navigation.boundingBox())!.y).toBeGreaterThan(844 / 2);
  await expect(navigation.getByRole('link')).toHaveText(['Plan', 'Rezepte', 'Einkauf', 'Vorrat', 'Mehr']);
  await expect(navigation.getByRole('link', { name: 'Rezepte' })).toHaveAttribute('aria-current', 'page');
  // What "More" leads to counts as that place, also the pages of the household
  await open(page, recipes.replace('/recipes', '/household/eaters'));
  await expect(navigation.getByRole('link', { name: 'Mehr' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('link', { name: 'Profil' })).toHaveCount(0);
  await page.setViewportSize({ width: 1000, height: 800 });
  expect(await position()).toBe('static');
});

test('a household opens with its week; an unknown one says so', async ({ page }) => {
  const [recipes] = await pagesOf(page);
  const plan = recipes.replace('/recipes', '/plan');
  await page.goto(recipes.replace('/recipes', ''));
  await expect(page).toHaveURL(new RegExp(`${plan}$`));
  // The start page remembers the household opened last
  await page.goto('/');
  await expect(page).toHaveURL(new RegExp(`${plan}$`));

  await page.goto('/g/999999/recipes');
  await expect(page.getByText('Diesen Haushalt gibt es nicht')).toBeVisible();
  await page.getByRole('link', { name: 'Zur Startseite' }).click();
  await expect(page).toHaveURL(new RegExp(`${plan}$`));
});

test('light or dark on this device, whatever the system says', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const background = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  await page.goto('/profile');
  const choice = await openSetting(page, 'Darstellung Wie das Gerät');
  const dark = await background();
  await choice.getByRole('radio', { name: 'Hell' }).click();
  await expect(choice.getByRole('radio', { name: 'Hell' })).toBeChecked();
  const light = await background();
  expect(light).not.toBe(dark);
  // Kept on this device, also after a reload; the sheet has an address and is open again
  await page.reload();
  await expect(choice.getByRole('radio', { name: 'Hell' })).toBeChecked();
  expect(await background()).toBe(light);
  await choice.getByRole('radio', { name: 'Wie das Gerät' }).click();
  expect(await background()).toBe(dark);
});
