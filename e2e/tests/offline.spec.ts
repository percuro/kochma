import { expect, test } from '@playwright/test';
import { createHousehold } from './helpers';

test('without a connection the app starts with the household this device loaded last', async ({ page, request, context }) => {
  const { group } = await createHousehold(request);
  await page.goto(`/g/${group.id}/household`);
  await expect(page.getByRole('heading', { level: 1, name: group.name })).toBeVisible();
  // The service worker has the app's files (it takes over from the next page load on),
  // the offline cache has the account and the household
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect
    .poll(() => page.evaluate((name) => localStorage.getItem('kochma:cache')?.includes(name) ?? false, group.name))
    .toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Offline – du siehst den Stand')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: group.name })).toBeVisible();
  await page.getByRole('navigation', { name: 'Bereiche' }).getByRole('link', { name: 'Rezepte' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Rezepte' })).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText('Offline – du siehst den Stand')).toBeHidden();
});
