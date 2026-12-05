import { expect, test } from '@playwright/test';
import { confirmDialog, createHousehold, joinByInvite } from './helpers';

test('switch the interface to English and back', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await page.goto('/profile');
  await page.getByLabel('Sprache').selectOption('en');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  await page.goto(`/g/${group.id}/recipes`);
  await expect(page.getByRole('heading', { level: 1, name: 'Recipes' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Sections' }).getByRole('link')).toHaveText(['Plan', 'Recipes', 'Shopping', 'Pantry', 'More']);

  await page.goto('/profile');
  await page.getByLabel('Language').selectOption('');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Profil' })).toBeVisible();
  // Saved on the server, not only shown: the tests after this one read German
  await expect.poll(async () => ((await (await request.get('/api/v1/auth/me')).json()) as { locale: string | null }).locale).toBeNull();
});

test('household settings: name and time zone', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await page.goto(`/g/${group.id}/household`);
  await page.getByLabel('Name des Haushalts').fill(`${group.name} neu`);
  await page.getByLabel('Zeitzone').selectOption('Europe/Vienna');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: `${group.name} neu` })).toBeVisible();
  const saved = (await (await request.get(`/api/v1/groups/${group.id}`)).json()) as { timezone: string };
  expect(saved.timezone).toBe('Europe/Vienna');

  // The profile lists the household under its new name and leads back to its members
  await page.goto('/profile');
  const row = page.locator('li', { hasText: `${group.name} neu` });
  await row.getByRole('link', { name: 'Mitglieder' }).click();
  await expect(page.getByRole('heading', { name: 'Mitglieder' })).toBeVisible();
});

test('administration tabs work with the keyboard', async ({ page }) => {
  await page.goto('/admin');
  const accounts = page.getByRole('tab', { name: 'Zugänge' });
  await accounts.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Einladungen' })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Einladungen' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  // The last tab: the sites of WEB_SOURCES, when the instance has some (e2e/local.sh names one)
  const last = process.env.E2E_WEB ? 'Andere Seiten' : 'Sicherheit';
  await expect(page.getByRole('tab', { name: last })).toHaveAttribute('aria-selected', 'true');
});

test('removing a member asks for confirmation', async ({ page, request, browser }) => {
  const { group } = await createHousehold(request);
  const sam = await joinByInvite(browser, request, group.id, 'Sam');
  await sam.context.close();
  await page.goto(`/g/${group.id}/household`);
  const row = page.locator('li', { hasText: 'Sam' });
  await row.getByRole('button', { name: 'Austragen' }).click();
  await confirmDialog(page, 'Abbrechen');
  await expect(row).not.toContainText('ausgetreten');
  await row.getByRole('button', { name: 'Austragen' }).click();
  await confirmDialog(page, 'Austragen');
  await expect(row).toContainText('ausgetreten');
});

test('household settings: the language renames the meals the app named', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await request.patch(`/api/v1/groups/${group.id}`, { data: { language: 'en' } });
  await page.goto(`/g/${group.id}/household`);
  await expect(page.getByLabel('Sprache des Haushalts')).toHaveValue('en');
  await page.getByLabel('Sprache des Haushalts').selectOption('de');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  const slots = (await (await request.get(`/api/v1/groups/${group.id}/meal-slots`)).json()) as { name: string }[];
  expect(slots.map((slot) => slot.name)).toEqual(['Frühstück', 'Vormittagssnack', 'Mittagessen', 'Nachmittagssnack', 'Abendessen']);
});
