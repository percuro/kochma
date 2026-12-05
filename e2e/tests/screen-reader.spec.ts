import { expect, test } from '@playwright/test';
import { addToList, createHousehold, createRecipe } from './helpers';

/**
 * What a screen reader gets where it is used most: roles, names and states of the shopping list,
 * cooking, planning and the recipe list, held as ARIA snapshots (partial: what is not written
 * here may be there too). Checked by hand with VoiceOver before a release: docs/manual-checks.md.
 */

test('the shopping list: each line a checkbox named with its amount, ticked lines apart', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await addToList(request, group.id, '2 l Milch');
  const bread = await addToList(request, group.id, 'Brot');
  await request.patch(`/api/v1/groups/${group.id}/shopping/${bread.id}`, { data: { checked: true } });
  await page.goto(`/g/${group.id}/shopping`);
  await expect(page.locator('main')).toMatchAriaSnapshot(`
    - heading "Einkaufsliste" [level=1]
    - textbox "Auf die Liste setzen"
    - region "Einkaufsliste":
      - list:
        - listitem:
          - checkbox "Milch 2 l" [checked=false]
          - button "Milch ändern"
    - region "Erledigt":
      - heading "Erledigt (1)" [level=2]
      - button "Erledigte entfernen"
      - list:
        - listitem:
          - checkbox "Brot" [checked]
  `);
});

test('cooking: the step, its timer and the way on; the next step takes the focus', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const recipe = await createRecipe(request, group.id);
  await page.goto(`/g/${group.id}/recipes/${recipe.id}/cook`);
  await expect(page.locator('main')).toMatchAriaSnapshot(`
    - heading "Shakshuka" [level=1]
    - link "Kochen beenden"
    - region "Aktueller Schritt":
      - paragraph: Schritt 1 von 3
      - paragraph: Zwiebel im Öl anschwitzen.
    - button "Zurück" [disabled]
    - button "Weiter"
  `);
  // No navigation of the app while cooking: the step has the screen
  await expect(page.getByRole('navigation', { name: 'Bereiche' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Weiter' }).click();
  const step = page.getByRole('region', { name: 'Aktueller Schritt' });
  await expect(step).toMatchAriaSnapshot(`
    - region "Aktueller Schritt":
      - paragraph: Schritt 2 von 3
      - paragraph: Tomaten zugeben und 15 Minuten köcheln lassen.
      - button "Timer 15 Minuten"
  `);
  expect(await step.evaluate((region) => region.contains(document.activeElement))).toBe(true);
});

test('planning: day, meal and kind are groups of buttons that say which is chosen', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await createRecipe(request, group.id);
  await page.goto(`/g/${group.id}/plan`);
  await page.getByRole('button', { name: /planen$/ }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Einplanen' });
  await expect(sheet).toMatchAriaSnapshot(`
    - dialog "Einplanen":
      - heading "Einplanen" [level=2]
      - group "Tag":
        - button "Heute" [pressed]
        - button "Morgen" [pressed=false]
        - button "Anderer Tag" [pressed=false]
      - group "Mahlzeit":
        - button "Frühstück"
        - button "Abendessen"
        - button "ohne Mahlzeit"
      - group "Was gibt es?":
        - button "Rezept" [pressed]
        - button "Vorrat" [pressed=false]
        - button "Reste" [pressed=false]
        - button "Frei" [pressed=false]
      - searchbox "Rezept suchen"
      - button "Einplanen"
      - button "Abbrechen"
  `);
  await sheet.getByRole('button', { name: 'Morgen' }).click();
  await expect(sheet.getByRole('button', { name: 'Morgen' })).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet.getByRole('button', { name: 'Heute' })).toHaveAttribute('aria-pressed', 'false');
});

test('the recipe list: one link per recipe that says whom it does not suit, after a pause', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await createRecipe(request, group.id);
  const eaters = (await (await request.get(`/api/v1/groups/${group.id}/eaters`)).json()) as { id: number; name: string }[];
  await request.put(`/api/v1/groups/${group.id}/eaters/${eaters[0].id}/dislikes`, { data: { items: [{ food_group: 'eggs' }] } });
  await page.goto(`/g/${group.id}/recipes`);
  await expect(page.getByRole('list', { name: 'Rezepte' })).toMatchAriaSnapshot(`
    - list "Rezepte":
      - listitem:
        - link /^Shakshuka 35 Min · Pfanne, vegetarisch ?, nicht für ${eaters[0].name}$/
  `);
  await expect(page.getByRole('navigation', { name: 'Bereiche' })).toMatchAriaSnapshot(`
    - navigation "Bereiche":
      - link "Plan"
      - link "Rezepte"
      - link "Einkauf"
      - link "Vorrat"
      - link "Mehr"
  `);
});
