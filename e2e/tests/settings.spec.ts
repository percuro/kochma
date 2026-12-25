import { expect, test } from '@playwright/test';
import { closeSheet, confirmDialog, createHousehold, joinByInvite, openSetting, sheet } from './helpers';

test('switch the interface to English and back', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const saved = async () => ((await (await request.get('/api/v1/auth/me')).json()) as { locale: string | null }).locale;
  await page.goto('/profile');
  const language = await openSetting(page, /^Sprache/);
  // Chosen is saved: no button to press
  await language.getByRole('radio', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect.poll(saved).toBe('en');
  await language.getByRole('button', { name: 'Close' }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();

  await page.goto(`/g/${group.id}/recipes`);
  await expect(page.getByRole('heading', { level: 1, name: 'Recipes' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Sections' }).getByRole('link')).toHaveText(['Plan', 'Recipes', 'Shopping', 'Pantry', 'More']);

  await page.goto('/profile');
  await (await openSetting(page, /^Language/)).getByRole('radio', { name: 'Same as the browser' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await closeSheet(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Profil' })).toBeVisible();
  // Saved on the server, not only shown: the tests after this one read German
  await expect.poll(saved).toBeNull();
});

test('household settings: name and time zone', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const toast = page.getByRole('status').filter({ hasText: 'Gespeichert' });
  await page.goto(`/g/${group.id}/household`);
  const name = await openSetting(page, /^Name des Haushalts/);
  await name.getByLabel('Name des Haushalts').fill(`${group.name} neu`);
  await name.getByRole('button', { name: 'Speichern' }).click();
  await expect(toast).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: `${group.name} neu` })).toBeVisible();

  const zone = await openSetting(page, /^Zeitzone/);
  await zone.getByRole('combobox', { name: /^Zeitzone/ }).selectOption('Europe/Vienna');
  await zone.getByRole('button', { name: 'Speichern' }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(toast.first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zeitzone Europe/Vienna' })).toBeVisible();
  const saved = (await (await request.get(`/api/v1/groups/${group.id}`)).json()) as { timezone: string };
  expect(saved.timezone).toBe('Europe/Vienna');

  // The profile lists the household under its new name and leads back to its members
  await page.goto('/profile');
  await page.getByRole('link', { name: `${group.name} neu Du verwaltest ihn` }).click();
  await expect(page.getByRole('heading', { name: 'Mitglieder' })).toBeVisible();
});

test('a setting opens and closes with the keyboard, and has an address', async ({ page }) => {
  await page.goto('/profile');
  const row = page.getByRole('button', { name: /^Geräte/ });
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(sheet(page).getByText('dieses Gerät')).toBeVisible();
  await expect(page).toHaveURL(/\?open=devices$/);
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(row).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(sheet(page)).toBeVisible();
  await page.reload();
  await expect(sheet(page).getByText('dieses Gerät')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/profile$/);
  // An address that leads nowhere opens nothing
  await page.goto('/profile?open=nothing');
  await expect(row).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
});

test('the administration works with the keyboard', async ({ page }) => {
  await page.goto('/admin');
  const log = page.getByRole('button', { name: /^Sicherheitsprotokoll/ });
  await log.focus();
  await page.keyboard.press('Enter');
  await expect(sheet(page).getByRole('combobox', { name: 'Zugang' })).toBeVisible();
  await expect(page).toHaveURL(/\?open=log$/);
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(log).toBeFocused();
  // The sites of WEB_SOURCES, when the instance has some (e2e/local.sh names one)
  if (process.env.E2E_WEB) {
    await page.getByRole('button', { name: /^Andere Seiten/ }).focus();
    await page.keyboard.press('Enter');
    await expect(sheet(page).getByText('Testseite', { exact: true })).toBeVisible();
    await expect(sheet(page).getByRole('button', { name: 'Jetzt abrufen' })).toBeVisible();
  }
});

test('removing a member asks for confirmation', async ({ page, request, browser }) => {
  const { group } = await createHousehold(request);
  const sam = await joinByInvite(browser, request, group.id, 'Sam');
  await sam.context.close();
  await page.goto(`/g/${group.id}/household`);
  const row = page.getByRole('main').locator('li', { hasText: 'Sam' });
  const member = await openSetting(page, /^Sam/);
  await member.getByRole('button', { name: /^Austragen/ }).click();
  await confirmDialog(page, 'Abbrechen');
  await expect(row).not.toContainText('ausgetreten');
  await member.getByRole('button', { name: /^Austragen/ }).click();
  await confirmDialog(page, 'Austragen');
  await expect(row).toContainText('ausgetreten');
});

test('household settings: the language renames the meals the app named', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await request.patch(`/api/v1/groups/${group.id}`, { data: { language: 'en' } });
  await page.goto(`/g/${group.id}/household`);
  const language = await openSetting(page, 'Sprache des Haushalts English');
  await expect(language.getByRole('radio', { name: 'English' })).toBeChecked();
  // A choice among a few is saved as it is tapped
  await language.getByRole('radio', { name: 'Deutsch' }).click();
  const slots = async () =>
    ((await (await request.get(`/api/v1/groups/${group.id}/meal-slots`)).json()) as { name: string }[]).map((slot) => slot.name);
  await expect.poll(slots).toEqual(['Frühstück', 'Vormittagssnack', 'Mittagessen', 'Nachmittagssnack', 'Abendessen']);
  await expect(language.getByRole('radio', { name: 'Deutsch' })).toBeChecked();
  await closeSheet(page);
  await expect(page.getByRole('button', { name: 'Sprache des Haushalts Deutsch' })).toBeVisible();
});
