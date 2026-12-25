import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { anonymousPage, axeViolations, closeSheet, createHousehold, joinByInvite, MAIL_DIR, openSetting, sheet, type Group } from './helpers';

// design.spec.ts scans every page of a household as it loads; this covers what appears after a
// click, every sheet of the settings, the administration, the pages without an account, the English interface
// and the change of page.

async function heading(page: Page) {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForLoadState('networkidle');
}

/** The sheets of the profile; those for mail and the provider only where the instance has them. */
const PROFILE_SHEETS = [
  'name', 'language', 'appearance', 'household', 'household-import', 'notifications', 'calendar', 'keys', ...(MAIL_DIR ? ['email'] : []),
  ...(process.env.E2E_OIDC === '1' ? ['signin'] : []), 'password', 'devices', 'log', 'data', 'delete',
];
/** And of the administration that belong to nobody: the sites only with WEB_SOURCES. */
const ADMIN_SHEETS = ['invite', 'log', ...(process.env.E2E_WEB ? ['web'] : [])];

/** A household with a second member, and the addresses of all its sheets. */
async function householdWithSheets(browser: Browser, request: APIRequestContext) {
  const { group } = await createHousehold(request);
  const other = await joinByInvite(browser, request, group.id, 'Mika');
  await other.context.close();
  const { members } = (await (await request.get(`/api/v1/groups/${group.id}`)).json()) as Group;
  const sheets = [
    ...members.map((m) => `member-${m.user_id}`), 'invite', 'name', 'language', 'timezone', 'currency', 'budget', 'data', 'log', 'delete',
  ];
  const mika = members.find((m) => m.display_name === 'Mika')!.user_id;
  return { mika, page: `/g/${group.id}/household`, paths: sheets.map((name) => `/g/${group.id}/household?open=${name}`) };
}

async function openedSheet(page: Page, path: string) {
  await page.goto(path);
  await expect(sheet(page)).toBeVisible();
  await page.waitForLoadState('networkidle');
}

for (const scheme of ['light', 'dark'] as const) {
  test(`administration, forms and dialogs without violations in the ${scheme} scheme`, async ({ browser, page, request }) => {
    // Some twenty scans
    test.setTimeout(150_000);
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    const found: string[] = [];
    const { group } = await createHousehold(request);

    // The administration and its sheets: a person with a new link, that invitation, a new one, the log
    const other = await joinByInvite(browser, request, group.id, 'Mika');
    await other.context.close();
    await page.goto('/admin');
    await heading(page);
    found.push(...(await axeViolations(page, '/admin')));
    const person = await openSetting(page, new RegExp(`@${other.username} `));
    await person.getByRole('button', { name: 'Link zum Zurücksetzen' }).click();
    await expect(person.getByLabel('Link', { exact: true })).toBeVisible();
    found.push(...(await axeViolations(page, '/admin person')));
    await closeSheet(page);
    await openSetting(page, `Neues Passwort für @${other.username}`);
    found.push(...(await axeViolations(page, '/admin invitation')));
    for (const name of ADMIN_SHEETS) {
      await openedSheet(page, `/admin?open=${name}`);
      found.push(...(await axeViolations(page, `/admin ${name}`)));
      // With the link made as well
      if (name === 'invite') {
        await sheet(page).getByRole('button', { name: 'Einladungslink erstellen' }).click();
        await expect(sheet(page).getByLabel('Link', { exact: true })).toBeVisible();
        found.push(...(await axeViolations(page, '/admin invite with a link')));
      }
    }

    // Every setting of the profile, then the confirmation dialog before logging out
    for (const name of PROFILE_SHEETS) {
      await openedSheet(page, `/profile?open=${name}`);
      if (name === 'keys') await sheet(page).getByRole('button', { name: 'Neuen Schlüssel erstellen' }).click();
      if (name === 'log') await expect(sheet(page).getByRole('listitem').first()).toBeVisible();
      found.push(...(await axeViolations(page, `/profile ${name}`)));
    }
    await page.goto('/profile');
    await heading(page);
    found.push(...(await axeViolations(page, '/profile')));
    await page.getByRole('button', { name: 'Abmelden', exact: true }).click();
    const dialog = page.locator('dialog.dialog');
    await expect(dialog).toBeVisible();
    found.push(...(await axeViolations(page, 'confirmation dialog')));
    await dialog.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(dialog).toBeHidden();
    expect(found).toEqual([]);
  });

  test(`every sheet of the household without violations in the ${scheme} scheme`, async ({ browser, page, request }) => {
    test.setTimeout(150_000);
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    const found: string[] = [];
    const household = await householdWithSheets(browser, request);
    await page.goto(household.page);
    await heading(page);
    found.push(...(await axeViolations(page, household.page)));
    for (const path of household.paths) {
      await openedSheet(page, path);
      // With the link made as well
      if (path.endsWith('open=invite')) {
        await sheet(page).getByRole('button', { name: 'Einladungslink erstellen' }).click();
        await expect(sheet(page).locator('input[readonly]')).toBeVisible();
      }
      found.push(...(await axeViolations(page, path)));
    }
    expect(found).toEqual([]);
  });

  test(`pages without an account without violations in the ${scheme} scheme`, async ({ browser }) => {
    const { context, page } = await anonymousPage(browser);
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    const found: string[] = [];
    for (const path of ['/register', '/forgot-password', '/invite']) {
      await page.goto(path);
      await heading(page);
      found.push(...(await axeViolations(page, path)));
    }
    await context.close();
    expect(found).toEqual([]);
  });
}

test('the settings, the administration and the pages without an account fit 320 px', async ({ page, browser, request }) => {
  // Every sheet once
  test.setTimeout(150_000);
  const household = await householdWithSheets(browser, request);
  const invited = await request.post('/api/v1/admin/invitations', { data: { role: 'user', note: 'Nachbarin aus dem dritten Stock' } });
  expect(invited.status(), await invited.text()).toBe(201);
  const invitation = ((await invited.json()) as { id: number }).id;
  await page.setViewportSize({ width: 320, height: 640 });
  const overflow = (target: Page) =>
    target.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  // The sheet scrolls by itself: its own width counts too
  const sheetOverflow = () => sheet(page).locator('.panel').evaluate((panel) => panel.scrollWidth - panel.clientWidth);
  for (const path of ['/admin', '/profile', household.page]) {
    await page.goto(path);
    await heading(page);
    expect(await overflow(page), path).toBeLessThanOrEqual(0);
  }
  const admin = [`person-${household.mika}`, `invitation-${invitation}`, ...ADMIN_SHEETS].map((name) => `/admin?open=${name}`);
  for (const path of [...admin, ...PROFILE_SHEETS.map((name) => `/profile?open=${name}`), ...household.paths]) {
    await openedSheet(page, path);
    expect(await sheetOverflow(), path).toBeLessThanOrEqual(0);
  }

  const { context, page: anonymous } = await anonymousPage(browser);
  await anonymous.setViewportSize({ width: 320, height: 640 });
  for (const path of ['/register', '/forgot-password', '/invite']) {
    await anonymous.goto(path);
    await heading(anonymous);
    expect(await overflow(anonymous), path).toBeLessThanOrEqual(0);
  }
  await context.close();
});

test('the English interface without violations', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  expect((await request.patch('/api/v1/auth/me', { data: { locale: 'en' } })).status()).toBe(200);
  try {
    const found: string[] = [];
    for (const path of [`/g/${group.id}/recipes`, `/g/${group.id}/shopping`, `/g/${group.id}/household`, '/profile', '/admin']) {
      await page.goto(path);
      await heading(page);
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      found.push(...(await axeViolations(page, `en ${path}`)));
    }
    expect(found).toEqual([]);
  } finally {
    await request.patch('/api/v1/auth/me', { data: { locale: null } });
  }
});

test('after a change of page the focus is at the content and the page is announced', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  await page.goto(`/g/${group.id}/recipes`);
  await heading(page);
  // Not on the first load: the browser announces the page itself
  await expect(page.locator('#page-announcer')).toHaveText('');

  await page.getByRole('navigation', { name: 'Bereiche' }).getByRole('link', { name: 'Einkauf' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Einkaufsliste' })).toBeVisible();
  await expect(page.locator('main#content')).toBeFocused();
  await expect(page.locator('#page-announcer')).toHaveText('Einkaufsliste');

  // A page loaded on first use (its own chunk) is announced too
  await page.goto('/profile');
  await heading(page);
  await page.getByRole('link', { name: 'Verwaltung der Instanz' }).click();
  await expect(page.locator('#page-announcer')).toHaveText('Verwaltung der Instanz');
  await expect(page.locator('main#content')).toBeFocused();
  // The next Tab goes to the first control of the page (there once the people are loaded), not back to the navigation
  await expect(page.getByRole('button', { name: 'Einladen' })).toBeVisible();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.getElementById('content')?.contains(document.activeElement))).toBe(true);
});
