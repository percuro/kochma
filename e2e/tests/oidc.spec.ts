import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import {
  anonymousPage, closeSheet, confirmDialog, createHousehold, groupInvite, joinByInvite, openSetting, OTHER_PASSWORD, sheet, uniqueUsername,
} from './helpers';

/** Set by CI (and local runs) when Dex runs next to the instance; see e2e/oidc/dex.yaml. */
const OIDC = process.env.E2E_OIDC === '1';
const ADMIN_PASSWORD = process.env.E2E_PASSWORD ?? 'e2e-password-123';
const DEX_PASSWORD = 'password';

/** Log in on Dex's own page; the browser then returns to the app. */
async function dexLogin(page: Page, email: string) {
  // Dex's page may still be loading or redirecting (WebKit once typed the password into the
  // address field): wait until it has settled, and check what each field holds before sending
  await page.locator('#submit-login').waitFor();
  await page.waitForLoadState('load');
  await expect(async () => {
    await page.locator('#login').fill(email);
    await page.locator('#password').fill(DEX_PASSWORD);
    await expect(page.locator('#login')).toHaveValue(email, { timeout: 1000 });
    await expect(page.locator('#password')).toHaveValue(DEX_PASSWORD, { timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await page.locator('#submit-login').click();
}

/**
 * Both projects (chromium, webkit) run the same tests against the same Dex users:
 * remove accounts that earlier runs linked, and the e2e account's own link.
 */
async function forgetProviderAccounts(admin: APIRequestContext) {
  const me = (await (await admin.get('/api/v1/auth/me')).json()) as { id: number };
  const users = (await (await admin.get('/api/v1/admin/users')).json()) as { id: number; oidc_linked?: boolean }[];
  for (const user of users.filter((u) => u.oidc_linked)) {
    const response = user.id === me.id
      ? await admin.delete('/api/v1/account/oidc', { data: { password: ADMIN_PASSWORD } })
      : await admin.delete(`/api/v1/admin/users/${user.id}`);
    expect(response.status(), await response.text()).toBe(204);
  }
}

async function joinWithDex(browser: Browser, request: APIRequestContext, email: string) {
  const { group } = await createHousehold(request);
  const invite = await groupInvite(request, group.id);
  const { context, page } = await anonymousPage(browser);
  const username = uniqueUsername();
  await page.goto(invite.url);
  await page.getByLabel('Dein Name').fill('Anna');
  await page.getByLabel('Benutzername').fill(username);
  await page.getByRole('button', { name: 'Weiter mit Dex' }).click();
  await dexLogin(page, email);
  await expect(page.getByRole('navigation', { name: 'Bereiche' })).toBeVisible();
  return { context, page, username, group };
}

/** Dex's login page is on screen (the app sent the browser there). */
async function atDex(page: Page) {
  await expect(page).toHaveURL(/localhost:5556\/dex\//);
  await page.locator('#submit-login').waitFor();
}

test.describe('login through OIDC (Dex)', () => {
  test.skip(!OIDC, 'needs Dex: set E2E_OIDC=1');

  test.beforeEach(async ({ request }) => {
    await forgetProviderAccounts(request);
  });

  test('an invited person joins and logs in again with the provider', async ({ browser, request }) => {
    const { context, page, username } = await joinWithDex(browser, request, 'anna@example.org');
    await page.goto('/profile');
    await expect(page.getByText(`Angemeldet als @${username}`)).toBeVisible();
    const signIn = await openSetting(page, 'Anmeldung mit Dex Verknüpft als anna@example.org');
    await expect(signIn.getByText('Verknüpft mit Dex als anna@example.org.')).toBeVisible();
    await closeSheet(page);
    // No password yet: the account can set one, without a current password
    const password = await openSetting(page, 'Passwort Keines, nur mit Dex');
    await expect(password.getByText('Passwort festlegen', { exact: true })).toBeVisible();
    await expect(password.getByLabel('Aktuelles Passwort')).toHaveCount(0);
    await closeSheet(page);

    await page.getByRole('button', { name: 'Abmelden', exact: true }).click();
    await confirmDialog(page, 'Abmelden');
    await page.getByRole('button', { name: 'Anmelden mit Dex' }).click();
    await dexLogin(page, 'anna@example.org');
    // Signed in, in the household: the profile is under "More"
    await expect(page.getByRole('navigation', { name: 'Bereiche' }).getByRole('link', { name: 'Mehr' })).toBeVisible();
    await context.close();
  });

  test('opened from another app with ?via=provider, it logs in at the provider at once', async ({ browser, request }) => {
    const joined = await joinWithDex(browser, request, 'anna@example.org');
    // Signed in already: the parameter just leaves the address
    await joined.page.goto(`/g/${joined.group.id}/shopping?via=provider`);
    await expect(joined.page).toHaveURL(new RegExp(`/g/${joined.group.id}/shopping$`));
    await expect(joined.page.getByRole('navigation', { name: 'Bereiche' })).toBeVisible();
    await joined.context.close();

    // A new device without a session: straight to the provider, then back to the same page; the
    // way back to vorzimma survives the trip to the provider
    const { context, page } = await anonymousPage(browser);
    await page.goto(`/g/${joined.group.id}/shopping?via=provider&from=home`);
    await atDex(page);
    await dexLogin(page, 'anna@example.org');
    await expect(page).toHaveURL(new RegExp(`/g/${joined.group.id}/shopping$`));
    await expect(page.getByRole('navigation', { name: 'Bereiche' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Zurück zu vorzimma' })).toHaveAttribute('href', 'https://home.example.org');
    await context.close();
  });

  test('opened from vorzimma while signed in: the start leads on, and a link leads back', async ({ browser, request }) => {
    const { context, page, group } = await joinWithDex(browser, request, 'anna@example.org');
    // Up to the release before, taking the marks off undid the start's redirect: the page stayed blank
    await page.goto('/?via=provider&from=home');
    await expect(page).toHaveURL(new RegExp(`/g/${group.id}/plan$`));
    await expect(page.getByRole('navigation', { name: 'Bereiche' })).toBeVisible();
    const back = page.getByRole('link', { name: 'Zurück zu vorzimma' });
    await expect(back).toHaveAttribute('href', 'https://home.example.org');
    // It stays while the tab stays in the app
    await page.getByRole('navigation', { name: 'Bereiche' }).getByRole('link', { name: 'Rezepte' }).click();
    await expect(page).toHaveURL(new RegExp(`/g/${group.id}/recipes$`));
    await expect(back).toBeVisible();

    // Opened on its own, in another tab: no way back
    const alone = await context.newPage();
    await alone.goto('/');
    await expect(alone.getByRole('navigation', { name: 'Bereiche' })).toBeVisible();
    await expect(alone.getByRole('link', { name: 'Zurück zu vorzimma' })).toHaveCount(0);
    await context.close();
  });

  test('?via=provider without an account here ends on the login page, once', async ({ browser }) => {
    const { context, page } = await anonymousPage(browser);
    await page.goto('/?via=provider');
    await atDex(page);
    await dexLogin(page, 'carla@example.org');
    await expect(page.getByRole('alert')).toContainText('gibt es hier noch keinen Zugang');
    // The way back carries no ?via=provider: the login page stays, no second trip to the provider
    await expect(page.getByRole('button', { name: 'Anmelden mit Dex' })).toBeVisible();
    expect(new URL(page.url()).search).toBe('');
    expect(new URL(page.url()).host).not.toContain('5556');
    await context.close();
  });

  test('the e2e account links and unlinks the provider', async ({ page }) => {
    await page.goto('/profile');
    const section = await openSetting(page, 'Anmeldung mit Dex Nicht verknüpft');
    await section.getByLabel('Dein Passwort zum Verknüpfen').fill(ADMIN_PASSWORD);
    await section.getByRole('button', { name: 'Mit Dex verknüpfen' }).click();
    await dexLogin(page, 'ben@example.org');
    await expect(page.getByRole('status').filter({ hasText: 'jetzt mit Dex verknüpft' })).toBeVisible();
    // Back from the provider, the sheet it left from is open again
    await expect(section.getByText('Verknüpft mit Dex als ben@example.org.')).toBeVisible();

    await page.goto('/admin');
    const account = await openSetting(page, new RegExp(`@${process.env.E2E_USERNAME ?? 'e2e'} `));
    await expect(account.getByText('mit Passwort, mit Dex')).toBeVisible();

    await page.goto('/profile');
    await openSetting(page, 'Anmeldung mit Dex Verknüpft als ben@example.org');
    await section.getByLabel('Dein Passwort zur Bestätigung').fill(ADMIN_PASSWORD);
    await section.getByRole('button', { name: 'Verknüpfung entfernen' }).click();
    await confirmDialog(page, 'Verknüpfung entfernen');
    await expect(section.getByText('dann kannst du dich auch dort anmelden')).toBeVisible();
  });

  test('a provider account without an account here gets a clear message', async ({ browser }) => {
    const { context, page } = await anonymousPage(browser);
    await page.goto('/');
    await page.getByRole('button', { name: 'Anmelden mit Dex' }).click();
    await dexLogin(page, 'carla@example.org');
    await expect(page.getByRole('alert')).toContainText('gibt es hier noch keinen Zugang');
    await context.close();
  });

  test('registering with the provider needs the terms', async ({ browser }) => {
    const { context, page } = await anonymousPage(browser);
    await page.goto('/register');
    await page.getByRole('button', { name: 'Registrieren mit Dex' }).click();
    await expect(page.getByRole('alert')).toContainText('Nutzungsbedingungen');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Registrieren mit Dex' }).click();
    await dexLogin(page, 'carla@example.org');
    await expect(page.getByRole('link', { name: 'Profil' })).toBeVisible();
    await context.close();
  });
  test('a linked account removes its password and then needs the provider', async ({ browser, request }) => {
    const { group } = await createHousehold(request);
    const { context, page, username } = await joinByInvite(browser, request, group.id, 'Ben');
    await page.goto('/profile');
    const section = await openSetting(page, 'Anmeldung mit Dex Nicht verknüpft');
    await section.getByLabel('Dein Passwort zum Verknüpfen').fill(OTHER_PASSWORD);
    await section.getByRole('button', { name: 'Mit Dex verknüpfen' }).click();
    await dexLogin(page, 'ben@example.org');
    await expect(section.getByText('Verknüpft mit Dex als ben@example.org.')).toBeVisible();

    await closeSheet(page);

    // Logged in with the password: the provider has to confirm first
    await openSetting(page, 'Passwort Festgelegt');
    await section.getByRole('button', { name: 'Passwort entfernen' }).click();
    await confirmDialog(page, 'Passwort entfernen');
    await section.getByRole('button', { name: 'Mit Dex bestätigen' }).click();
    await dexLogin(page, 'ben@example.org');
    await expect(page.getByRole('status').filter({ hasText: 'Bestätigt' })).toBeVisible();
    await section.getByRole('button', { name: 'Passwort entfernen' }).click();
    await confirmDialog(page, 'Passwort entfernen');
    await expect(page.getByRole('status').filter({ hasText: 'Passwort entfernt' })).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
    await openSetting(page, 'Passwort Keines, nur mit Dex');
    await expect(section.getByText('Passwort festlegen', { exact: true })).toBeVisible();

    // The password no longer opens the account
    const other = await anonymousPage(browser);
    await other.page.goto('/');
    await other.page.getByLabel('Benutzername').fill(username);
    await other.page.getByLabel('Passwort').fill(OTHER_PASSWORD);
    await other.page.getByRole('button', { name: 'Anmelden', exact: true }).click();
    await expect(other.page.getByRole('alert')).toContainText('falsch');
    await other.context.close();
    await context.close();
  });
});
