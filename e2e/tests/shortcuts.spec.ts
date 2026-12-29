import { expect, test, type Page } from '@playwright/test';
import { createHousehold, sheet } from './helpers';

// What a long press on the app's icon offers (vite.config.ts): the addresses start at "/", which knows the household

/** The addresses as the installed app gets them in German. */
async function shortcutUrl(page: Page, name: string): Promise<string> {
  const manifest = (await (await page.request.get('/manifest.de.webmanifest')).json()) as { shortcuts: { name: string; url: string }[] };
  return manifest.shortcuts.find((entry) => entry.name === name)!.url;
}

/** A household that was used last on this device. */
async function usedHousehold(page: Page, request: Parameters<typeof createHousehold>[0]) {
  const { group } = await createHousehold(request);
  await page.goto(`/g/${group.id}/plan`);
  // Remembered once the household is loaded (components/HouseholdFrame.tsx)
  await expect.poll(() => page.evaluate(() => localStorage.getItem('app:last-group'))).toBe(String(group.id));
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.de.webmanifest');
  return group;
}

test('the shortcut "Einkaufsliste" lands on the shopping list of the household used last', async ({ page, request }) => {
  const group = await usedHousehold(page, request);
  await page.goto(await shortcutUrl(page, 'Einkaufsliste'));
  await expect(page).toHaveURL(new RegExp(`/g/${group.id}/shopping$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Einkaufsliste' })).toBeVisible();
});

test('the shortcut "Rezept hinzufügen" opens the ways to add a recipe', async ({ page, request }) => {
  const group = await usedHousehold(page, request);
  await page.goto(await shortcutUrl(page, 'Rezept hinzufügen'));
  await expect(page).toHaveURL(new RegExp(`/g/${group.id}/recipes\\?open=add$`));
  await expect(sheet(page).getByRole('heading', { name: 'Rezept hinzufügen' })).toBeVisible();
});
