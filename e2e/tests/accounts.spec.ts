import { expect, test } from '@playwright/test';
import {
  OTHER_PASSWORD,
  anonymousPage,
  closeSheet,
  confirmDialog,
  createHousehold,
  fillAccount,
  joinByInvite,
  MAIL_DIR,
  nextMail,
  openSetting,
  sheet,
  uniqueEmail,
  uniqueName,
  uniqueUsername,
} from './helpers';

test('change the password, see the devices, log in with the new password', async ({ browser, request }) => {
  const { group } = await createHousehold(request);
  const { context, page, username } = await joinByInvite(browser, request, group.id, 'Kim');
  await page.goto('/profile');
  const devices = await openSetting(page, 'Geräte Nur dieses Gerät');
  await expect(devices.getByText('Angemeldete Geräte')).toBeVisible();
  await expect(devices.getByText('dieses Gerät')).toBeVisible();
  await closeSheet(page);

  const password = await openSetting(page, /^Passwort/);
  await password.getByLabel('Aktuelles Passwort').fill(OTHER_PASSWORD);
  await password.getByLabel('Neues Passwort (mind. 12 Zeichen)').fill('another-password-789');
  await password.getByLabel('Passwort wiederholen').fill('another-password-789');
  await password.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Passwort geändert' })).toBeVisible();
  await context.close();

  const fresh = await anonymousPage(browser);
  await fresh.page.goto('/');
  await fresh.page.getByLabel('Benutzername').fill(username);
  await fresh.page.getByLabel('Passwort').fill('another-password-789');
  await fresh.page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(fresh.page.getByRole('navigation', { name: 'Bereiche' })).toBeVisible();

  // The own security log shows the change and the logins
  await fresh.page.goto('/profile');
  const log = await openSetting(fresh.page, /^Sicherheitsereignisse Angemeldet/);
  await expect(log.getByText('Letzte Sicherheitsereignisse')).toBeVisible();
  await expect(log.getByText('Passwort geändert', { exact: true })).toBeVisible();
  await expect(log.getByText('Angemeldet', { exact: true }).first()).toBeVisible();
  await fresh.context.close();
});

test('delete the own account: the member stays anonymously', async ({ browser, page, request }) => {
  const { group } = await createHousehold(request);
  const other = await joinByInvite(browser, request, group.id, 'Sam');
  await other.page.goto('/profile');
  const zone = await openSetting(other.page, 'Zugang löschen');
  await zone.getByLabel('Zur Bestätigung dein Passwort').fill(OTHER_PASSWORD);
  await zone.getByRole('button', { name: 'Zugang endgültig löschen' }).click();
  await confirmDialog(other.page, 'Zugang endgültig löschen');
  await expect(other.page.getByRole('button', { name: 'Anmelden', exact: true })).toBeVisible();
  await other.context.close();

  await page.goto(`/g/${group.id}/household`);
  await expect(page.getByText('Zugang gelöscht')).toBeVisible();
  await expect(page.getByText('Sam', { exact: true })).toHaveCount(0);
});

test('the login after an expired session lies in front of an open sheet', async ({ browser, request }) => {
  const { group } = await createHousehold(request);
  // A person of their own: the shared account keeps its session
  const { context, page, username } = await joinByInvite(browser, request, group.id, 'Lou');
  await page.goto('/profile?open=name');
  const name = sheet(page).getByLabel('Dein Anzeigename');
  await expect(name).toHaveValue('Lou');
  // Only saving may meet the end of the session, not what the page is still loading
  await page.waitForLoadState('networkidle');
  await context.clearCookies();
  await name.fill('Lou Neu');
  await sheet(page).getByRole('button', { name: 'Speichern' }).click();

  const login = page.getByRole('dialog', { name: /Sitzung ist abgelaufen/ });
  await expect(login).toBeVisible();
  await login.getByLabel('Benutzername').fill(username);
  await login.getByLabel('Passwort').fill(OTHER_PASSWORD);
  await login.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page.locator('dialog.overlay')).toHaveCount(0);

  // The sheet is still there with what was typed, and works again
  await expect(name).toHaveValue('Lou Neu');
  await sheet(page).getByRole('button', { name: 'Speichern' }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Name Lou Neu' })).toBeVisible();
  await context.close();
});

test('admin: invitation link, password reset link, deactivate', async ({ browser, page, request }) => {
  const { group } = await createHousehold(request);
  const other = await joinByInvite(browser, request, group.id, 'Alex');
  await other.context.close();

  await page.goto('/profile');
  await page.getByRole('link', { name: 'Verwaltung der Instanz' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Verwaltung der Instanz' })).toBeVisible();

  // Invitation to the instance: create, use in a fresh browser
  await page.getByRole('button', { name: 'Einladen', exact: true }).click();
  const invite = sheet(page);
  const note = uniqueName('für');
  await invite.getByLabel('Notiz (z. B. für wen)').fill(note);
  await invite.getByRole('button', { name: 'Einladungslink erstellen' }).click();
  const url = await invite.getByLabel('Link', { exact: true }).inputValue();
  await closeSheet(page);
  await expect(page.getByRole('main').getByText(note)).toBeVisible();
  const invited = await anonymousPage(browser);
  await invited.page.goto(url);
  await expect(invited.page.getByRole('heading', { name: 'Zugang anlegen' })).toBeVisible();
  await fillAccount(invited.page, 'Robin', uniqueUsername());
  await invited.page.getByRole('button', { name: 'Zugang anlegen' }).click();
  await expect(invited.page.getByRole('heading', { name: 'Willkommen' })).toBeVisible();
  await invited.context.close();

  // Password reset for Alex
  const person = await openSetting(page, new RegExp(`@${other.username} `));
  await person.getByRole('button', { name: 'Link zum Zurücksetzen' }).click();
  await expect(person.getByText(`Link für @${other.username}`)).toBeVisible();
  const resetUrl = await person.getByLabel('Link', { exact: true }).inputValue();
  const reset = await anonymousPage(browser);
  await reset.page.goto(resetUrl);
  await reset.page.getByLabel('Neues Passwort (mind. 12 Zeichen)').fill('reset-password-321');
  await reset.page.getByLabel('Passwort wiederholen').fill('reset-password-321');
  await reset.page.getByRole('button', { name: 'Passwort setzen' }).click();
  await expect(reset.page.getByRole('navigation', { name: 'Bereiche' })).toBeVisible();

  // Deactivating logs Alex out everywhere
  await person.getByRole('button', { name: /^Deaktivieren/ }).click();
  await confirmDialog(page, 'Deaktivieren');
  await expect(person.getByText('deaktiviert', { exact: true })).toBeVisible();
  await closeSheet(page);
  await expect(page.getByRole('main').getByRole('button', { name: new RegExp(`@${other.username} `) })).toContainText('deaktiviert');
  await reset.page.reload();
  await expect(reset.page.getByRole('button', { name: 'Anmelden', exact: true })).toBeVisible();
  await reset.context.close();

  // All of it is in the security log, filtered to Alex
  const log = await openSetting(page, /^Sicherheitsprotokoll/);
  await log.getByRole('combobox', { name: 'Zugang' }).selectOption({ label: `@${other.username}` });
  await expect(log.getByText('Zugang deaktiviert')).toBeVisible();
  await expect(log.getByText('Link zum Zurücksetzen verwendet')).toBeVisible();
  await expect(log.getByText('Link zum Zurücksetzen erstellt')).toBeVisible();
});

test('delete a household after typing its name', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await page.goto(`/g/${group.id}/household`);
  const zone = await openSetting(page, 'Haushalt löschen');
  const submit = zone.getByRole('button', { name: 'Haushalt endgültig löschen' });
  await expect(submit).toBeDisabled();
  await zone.getByLabel(/Zur Bestätigung den Namen eingeben/).fill(group.name);
  await submit.click();
  await expect(page.getByText('Haushalt gelöscht')).toBeVisible();
  expect((await request.get(`/api/v1/groups/${group.id}`)).status()).toBe(404);
});

test('open registration with terms, operator links on the login page', async ({ browser, request }) => {
  const meta = (await (await request.get('/api/v1/meta')).json()) as {
    registration: string;
    mail: boolean;
    links: { terms_url: string | null };
  };
  test.skip(meta.registration !== 'open', 'instance runs with REGISTRATION=invite');
  test.skip(meta.mail && !MAIL_DIR, 'the instance sends mail, but E2E_MAIL_DIR is not set');
  const { context, page } = await anonymousPage(browser);
  await page.goto('/');
  if (meta.links.terms_url) await expect(page.getByRole('link', { name: 'Nutzungsbedingungen' })).toBeVisible();
  await page.getByRole('link', { name: 'Registrieren' }).click();
  await fillAccount(page, 'Neu', uniqueUsername());
  const email = uniqueEmail();
  if (meta.mail) await page.getByLabel(/E-Mail-Adresse/).fill(email);
  if (meta.links.terms_url) await page.getByLabel(/Ich akzeptiere/).check();
  await page.getByRole('button', { name: 'Zugang anlegen' }).click();
  if (meta.mail) {
    // The account only exists once the link in the mail is used
    await expect(page.getByRole('heading', { name: 'Fast geschafft' })).toBeVisible();
    const mail = await nextMail(email);
    await page.goto(mail.link!);
    await page.getByRole('button', { name: 'Zugang anlegen' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Willkommen' })).toBeVisible();
  await context.close();
});
