import { expect, test } from '@playwright/test';
import { axeViolations, sheet } from './helpers';

/**
 * DEMO_MODE, against an instance of its own (E2E_DEMO_URL; e2e/local.sh starts one next to the
 * main instance): the login page names the shared account, every page says it is a demo, the
 * sample households work, and what would spoil the account is neither offered nor accepted.
 */
const demoUrl = process.env.E2E_DEMO_URL;
test.skip(!demoUrl, 'needs a demo instance (E2E_DEMO_URL)');
test.use({
  baseURL: demoUrl,
  storageState: { cookies: [], origins: [] },
  extraHTTPHeaders: { 'X-App-CSRF': '1', Origin: demoUrl ?? '' },
});

test('a visitor logs in with the account the page names and tries the sample household', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Zum Ausprobieren: Benutzername demo, Passwort try-it-out-now.')).toBeVisible();
  await expect(page.getByLabel('Benutzername')).toHaveValue('demo');
  expect(await axeViolations(page, 'demo login')).toEqual([]);
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page.getByRole('note').filter({ hasText: 'Demo – alle teilen sich diesen Zugang' })).toBeVisible();

  const me = await (await page.request.get('/api/v1/auth/me')).json();
  const groups = new Map<string, number>(me.groups.map((g: { name: string; id: number }) => [g.name, g.id]));
  const gid = groups.get('Familie Beispiel');
  expect(gid).toBeDefined();

  // The week, the recipes and the list are there
  await page.goto(`/g/${gid}/plan`);
  await expect(page.getByText('Rotes Linsen-Dal').first()).toBeVisible();
  await page.goto(`/g/${gid}/recipes`);
  await expect(page.getByRole('link', { name: /Rindsgulasch/ })).toBeVisible();
  expect(await axeViolations(page, 'demo recipes')).toEqual([]);
  await page.goto(`/g/${gid}/shopping`);
  const line = page.getByLabel('Auf die Liste setzen');
  const text = `Kekse ${Date.now()}`;
  await line.fill(text);
  await line.press('Enter');
  await page.getByRole('checkbox', { name: new RegExp(text) }).check();
  await expect(page.getByRole('checkbox', { name: new RegExp(text) })).toBeChecked();

  // Cooking needs no photo and no account of one's own
  await page.goto(`/g/${gid}/recipes`);
  await page.getByRole('link', { name: /Palatschinken/ }).click();
  await page.getByRole('link', { name: 'Kochen' }).first().click();
  await expect(page.getByRole('link', { name: 'Kochen beenden' })).toBeVisible();
  // No demo line while cooking: the step has the whole screen
  await expect(page.getByRole('note').filter({ hasText: 'Demo' })).toHaveCount(0);
});

test('what would spoil the shared account is not offered, and refused when asked for', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page.getByRole('note').filter({ hasText: 'Demo' })).toBeVisible();
  const me = await (await page.request.get('/api/v1/auth/me')).json();
  const gid = me.groups[0].id as number;

  await page.goto('/profile');
  await expect(page.getByRole('heading', { level: 1, name: 'Profil' })).toBeVisible();
  const row = (name: RegExp) => page.getByRole('main').getByRole('button', { name });
  await expect(row(/^Sprache/)).toBeVisible();
  for (const name of [/^Name/, /^Passwort/, /^Schlüssel für andere Apps/, /^Zugang löschen/]) {
    await expect(row(name)).toHaveCount(0);
  }
  // Nor by the address of its sheet
  for (const name of ['name', 'password', 'keys', 'delete']) {
    await page.goto(`/profile?open=${name}`);
    await expect(row(/^Sprache/)).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
  }

  await page.goto(`/g/${gid}/household`);
  await expect(row(/^Änderungsprotokoll/)).toBeVisible();
  await expect(row(/^Jemanden einladen/)).toHaveCount(0);
  await expect(row(/^Haushalt löschen/)).toHaveCount(0);
  for (const name of ['invite', 'delete']) {
    await page.goto(`/g/${gid}/household?open=${name}`);
    await expect(row(/^Änderungsprotokoll/)).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
  }
  await page.goto(`/g/${gid}/more`);
  await expect(page.getByRole('link', { name: /^Rezepte aus einer anderen App/ })).toHaveCount(0);

  const refused = await page.request.post('/api/v1/groups', { data: { name: 'Meins' } });
  expect(refused.status()).toBe(403);
  expect((await refused.json()).detail.code).toBe('demo_not_allowed');
  const password = await page.request.post('/api/v1/account/password', {
    data: { current_password: 'try-it-out-now', new_password: 'something-else-entirely' },
  });
  expect(password.status()).toBe(403);
});
