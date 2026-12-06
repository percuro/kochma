import { expect, test } from '@playwright/test';
import { createHousehold, createRecipe } from './helpers';

function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

test('cooked today for tomorrow and the freezer: the plan, cooking mode and the pantry agree', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const g = `/g/${group.id}`;
  const gulasch = await createRecipe(request, group.id, {
    title: 'Gulasch', servings: 4, ingredients: [{ text: '1 kg Rindfleisch' }], steps: ['Schmoren.'],
  });
  const { today, slots } = (await (await request.get(`/api/v1/groups/${group.id}/plan`)).json()) as { today: string; slots: { id: number; name: string }[] };
  const dinner = slots[1];
  const planned = await request.post(`/api/v1/groups/${group.id}/plan/entries`, {
    data: { day: today, slot_id: dinner.id, kind: 'recipe', recipe_id: gulasch.id, servings: 2 },
  });
  expect(planned.status()).toBe(201);

  await page.goto(`${g}/plan`);
  await page.getByRole('button', { name: /^Gulasch/ }).first().click();
  await page.getByRole('dialog', { name: 'Gulasch' }).getByRole('button', { name: 'Vorkochen …' }).click();
  const sheet = page.getByRole('dialog', { name: 'Vorkochen: Gulasch' });
  const tomorrow = addDays(today, 1);
  const day = new Date(`${tomorrow}T00:00:00Z`).getUTCDate();
  await sheet.getByRole('button', { name: new RegExp(` ${day}\\. ${slots[0].name}$`) }).click();
  await sheet.getByRole('group', { name: 'Zusätzlich einfrieren' }).getByRole('button', { name: 'Eine Portion mehr' }).click();
  await expect(sheet.getByText('Gekocht werden 5 Portionen.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(sheet).toBeHidden();
  // On a Sunday tomorrow's meal is in the next week
  const sunday = new Date(`${today}T00:00:00Z`).getUTCDay() === 0;
  if (sunday) await page.goto(`${g}/plan?week=${tomorrow}`);
  await expect(page.getByText(/wird am .* gekocht/).first()).toBeVisible();
  if (sunday) await page.goto(`${g}/plan`);

  // Cooking mode keeps three portions, one of them frozen
  const card = page.getByRole('region', { name: /^Heute/ });
  await expect(card.getByRole('link', { name: 'Kochen' })).toHaveAttribute('href', /servings=5&plan=\d+&left=3&freeze=1$/);
  await card.getByRole('link', { name: 'Kochen' }).click();
  await page.getByRole('button', { name: 'Fertig gekocht' }).click();
  await expect(page.getByRole('group', { name: 'Reste übrig' })).toContainText('3 Portionen');
  await expect(page.getByRole('group', { name: 'davon in den Tiefkühler' })).toContainText('1 Portion');
  await page.getByRole('button', { name: 'Fertig', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${g}/plan`));

  // Cooking is booked through the device's queue: it reaches the server a moment later
  const kept = async () => {
    const pantry = (await (await request.get(`/api/v1/groups/${group.id}/pantry`)).json()) as {
      locations: { id: number; frozen: boolean }[];
      products: { product: { name: string }; entries: { location_id: number; amount: string }[] }[];
    };
    const frozen = new Set(pantry.locations.filter((place) => place.frozen).map((place) => place.id));
    const held = pantry.products.find((item) => item.product.name === 'Reste: Gulasch');
    return (held?.entries ?? []).map((entry) => [frozen.has(entry.location_id), entry.amount]).sort();
  };
  await expect.poll(kept).toEqual([[false, '2'], [true, '1']]);
});
