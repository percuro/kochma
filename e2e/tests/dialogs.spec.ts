import { expect, test } from '@playwright/test';
import { addToList, axeViolations, createHousehold, createRecipe, shoppingList, stockUp } from './helpers';

/**
 * What design.spec.ts does not see when it opens a page: the sheets, and pages in the state an
 * action leaves them in. Each checked by axe (WCAG 2.2 AA) in both schemes.
 */
for (const scheme of ['light', 'dark'] as const) {
  test(`sheets and states after an action have no accessibility violations (${scheme})`, async ({ page, request }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: scheme });
    const { group } = await createHousehold(request);
    const g = `/g/${group.id}`;
    const recipe = await createRecipe(request, group.id);
    // The pantry keeps the tomatoes: cooking offers to book them out
    await stockUp(request, group.id, '800 g Tomaten');
    await addToList(request, group.id, '2 l Milch');
    const [milk] = await shoppingList(request, group.id);
    await request.patch(`/api/v1/groups/${group.id}/shopping/${milk.id}`, { data: { checked: true, version: milk.version } });
    const { today } = (await (await request.get(`/api/v1/groups/${group.id}/plan`)).json()) as { today: string };
    await request.post(`/api/v1/groups/${group.id}/plan/entries`, { data: { day: today, kind: 'note', note: 'Auswärts' } });

    const found: string[] = [];
    const check = async (label: string) => found.push(...(await axeViolations(page, label)));
    const sheet = async (label: string, name: string | RegExp) => {
      await expect(page.getByRole('dialog', { name })).toBeVisible();
      await check(label);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
    };
    const visit = async (path: string) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeAttached();
    };

    await visit(`${g}/plan`);
    await page.getByRole('button', { name: /planen$/ }).first().click();
    await sheet('plan: add', 'Einplanen');
    await page.getByRole('button', { name: /Auswärts/ }).first().click();
    await sheet('plan: an entry', 'Auswärts');

    await visit(`${g}/recipes/${recipe.id}`);
    await page.getByRole('button', { name: 'Einplanen' }).click();
    await sheet('recipe: plan it', 'Einplanen');

    // Cooking ahead, and what someone avoids
    const planned = (await (await request.post(`/api/v1/groups/${group.id}/plan/entries`, {
      data: { day: today, kind: 'recipe', recipe_id: recipe.id },
    })).json()) as { id: number };
    await visit(`${g}/plan`);
    await page.getByRole('button', { name: /^Shakshuka/ }).first().click();
    await page.getByRole('dialog', { name: 'Shakshuka' }).getByRole('button', { name: 'Vorkochen …' }).click();
    await sheet('plan: cook ahead', 'Vorkochen: Shakshuka');
    await request.delete(`/api/v1/groups/${group.id}/plan/entries/${planned.id}`);
    await visit(`${g}/household/eaters`);
    await page.getByRole('button', { name: /^Was .* meidet$/ }).first().click();
    await sheet('household: what someone avoids', /meidet$/);
    // The recipe says whom it does not suit and why; a product opens what it counts as
    const eaters = (await (await request.get(`/api/v1/groups/${group.id}/eaters`)).json()) as { id: number }[];
    await request.put(`/api/v1/groups/${group.id}/eaters/${eaters[0].id}/dislikes`, { data: { items: [{ food_group: 'eggs', level: 'allergy' }] } });
    await visit(`${g}/recipes/${recipe.id}`);
    await page.getByRole('button', { name: 'Eier: als was es zählt' }).click();
    await sheet('recipe: what a product counts as', '„Eier“ zählt als');
    await request.put(`/api/v1/groups/${group.id}/eaters/${eaters[0].id}/dislikes`, { data: { items: [] } });

    await visit(`${g}/pantry`);
    await page.getByRole('button', { name: 'Barcode scannen' }).click();
    const scan = page.getByRole('dialog', { name: 'Barcode scannen' });
    await scan.getByLabel('Nummer unter dem Strichcode').fill('4000000000106');
    await scan.getByRole('button', { name: 'Übernehmen' }).click();
    await expect(scan.getByRole('alert')).toBeVisible();
    await sheet('pantry: scan with a wrong number', 'Barcode scannen');

    await visit(`${g}/recipes/${recipe.id}/cook`);
    await page.getByRole('button', { name: 'Weiter' }).click();
    await page.getByRole('button', { name: 'Weiter' }).click();
    await page.getByRole('button', { name: 'Fertig gekocht' }).click();
    await expect(page.getByRole('heading', { name: 'Aus dem Vorrat abbuchen' })).toBeVisible();
    await check('cook: done, with what the pantry gives');

    await visit(`${g}/shopping/put-away`);
    await expect(page.getByText('Milch')).toBeVisible();
    await check('shopping: put away what was ticked');

    // A shared post: the platform gives no text, the field says what to do (nothing is fetched)
    await visit(`/share?url=${encodeURIComponent('https://www.instagram.com/reel/Cabc123/')}`);
    await expect(page.getByRole('status').filter({ hasText: 'nur in ihrer eigenen App' })).toBeVisible();
    await check('share');

    await visit('/g/999999/plan');
    await check('a household that does not exist');

    expect(found).toEqual([]);
  });
}

test('cooking mode: arrow keys move between the steps', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const recipe = await createRecipe(request, group.id);
  await page.goto(`/g/${group.id}/recipes/${recipe.id}/cook`);
  await expect(page.getByText('Schritt 1 von 3')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText('Schritt 2 von 3')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByText('Schritt 1 von 3')).toBeFocused();
  // Not while typing somewhere (the portions, a field)
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByText('Schritt 1 von 3')).toBeVisible();
});
