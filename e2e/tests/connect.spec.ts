import { createHash, randomBytes } from 'node:crypto';
import { expect, request as newRequest, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import {
  anonymousPage, axeViolations, createHousehold, dexLogin, forgetProviderAccounts, OIDC, OTHER_PASSWORD, uniqueName, uniqueUsername,
} from './helpers';

// VORZIMMA_URL of the E2E instance (local.sh); nothing answers there, the browser only goes there
const HOME = 'https://home.example.org';

/** What the overview would open: its secret stays with it, only the hash travels. */
function ask(scopes: string) {
  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(24).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, state, address: `/connect?via=provider#state=${state}&code_challenge=${challenge}&scopes=${scopes}` };
}

/** Where the page sends the browser, without going there. */
async function wayBack(page: Page, press: () => Promise<void>) {
  await page.route(`${HOME}/**`, (route) => route.fulfill({ contentType: 'text/html', body: '<h1>vorzimma</h1>' }));
  await press();
  await page.waitForURL(`${HOME}/connected**`);
  return new URLSearchParams(new URL(page.url()).hash.slice(1));
}

test('the overview is connected once and may then plan a meal', async ({ page, request, baseURL }) => {
  const { group } = await createHousehold(request);
  const { verifier, state, address } = ask('read,shopping,kitchen,unknown');

  await page.goto(address);
  await expect(page.getByRole('heading', { level: 1, name: 'Mit vorzimma verbinden' })).toBeVisible();
  await expect(page.getByText('vorzimma (home.example.org) möchte')).toBeVisible();
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(3);
  // The request is off the address, and a reload keeps it
  expect(new URL(page.url()).hash).toBe('');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Verbinden' })).toBeVisible();
  if (await page.getByLabel('Haushalt').count()) await page.getByLabel('Haushalt').selectOption({ label: group.name });
  expect(await axeViolations(page, 'connect')).toEqual([]);
  const back = await wayBack(page, () => page.getByRole('button', { name: 'Verbinden' }).click());
  expect(back.get('state')).toBe(state);

  // The overview's server: no cookie, no CSRF header
  const server = await newRequest.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: {} });
  const answer = await server.post('/api/v1/connect/token', { data: { code: back.get('code'), code_verifier: verifier } });
  expect(answer.status(), await answer.text()).toBe(201);
  const key = (await answer.json()) as { token: string; group_name: string };
  expect(key.group_name).toBe(group.name);
  const headers = { Authorization: `Bearer ${key.token}` };
  const base = `/api/v1/groups/${group.id}`;
  const week = (await (await server.get(`${base}/plan`, { headers })).json()) as { today: string; slots: { id: number }[] };
  const note = uniqueName('Auswärts essen');
  const meal = await server.post(`${base}/plan/entries`, { headers, data: { day: week.today, slot_id: week.slots.at(-1)?.id, kind: 'note', note } });
  expect(meal.status(), await meal.text()).toBe(201);
  await page.goto(`/g/${group.id}/plan`);
  await expect(page.getByText(note).first()).toBeVisible();

  // Answered: opening the page again has nothing to confirm
  await page.goto('/connect');
  await expect(page.getByText('Hier ist gerade nichts zu bestätigen')).toBeVisible();
  expect((await server.delete('/api/v1/connect/token', { headers })).status()).toBe(204);
  expect((await server.get(`/api/v1/groups/${group.id}/today`, { headers })).status()).toBe(401);
  await server.dispose();
});

test('a household made since the last visit is found', async ({ page, request }) => {
  // What this device remembers is from before: an account without a household
  await page.route('**/api/v1/auth/me', async (route) => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, json: { ...(await answer.json()), groups: [] } });
  });
  await page.goto('/profile');
  const kept = () => page.evaluate(() => localStorage.getItem('app:cache') ?? '');
  await expect.poll(kept).toContain('"groups":[]');
  await page.unroute('**/api/v1/auth/me');
  await createHousehold(request);

  await page.goto(ask('read').address);
  const back = await wayBack(page, () => page.getByRole('button', { name: 'Verbinden' }).click());
  expect(back.get('code')).toBeTruthy();
});

test('declining goes back without a code', async ({ page, request }) => {
  await createHousehold(request);
  const { state, address } = ask('read');
  await page.goto(address);
  const back = await wayBack(page, () => page.getByRole('button', { name: 'Abbrechen' }).click());
  expect(Object.fromEntries(back)).toEqual({ error: 'declined', state });
});

test('the request survives the login', async ({ browser }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, locale: 'de-AT' });
  const page = await context.newPage();
  // Without via=provider: the login form of the app itself
  await page.goto(ask('read').address.replace('?via=provider', ''));
  await expect(page.getByLabel('Passwort', { exact: true })).toBeVisible();
  const kept = await page.evaluate(() => window.sessionStorage.getItem('connect-request'));
  expect(JSON.parse(kept ?? '{}')).toMatchObject({ scopes: ['read'] });
  await context.close();
});

test.describe('somebody the overview invited', () => {
  // One set of accounts at the provider, for all of these
  test.describe.configure({ mode: 'serial' });

  /** What the overview's server does: a key that may invite, and with it a one-time link. */
  async function invited(page: Page, request: APIRequestContext, baseURL: string | undefined) {
    const { group } = await createHousehold(request);
    const { verifier, address } = ask('read,invite');
    await page.goto(address);
    await expect(page.getByText('den du in vorzimma einlädst')).toBeVisible();
    if (await page.getByLabel('Haushalt').count()) await page.getByLabel('Haushalt').selectOption({ label: group.name });
    const back = await wayBack(page, () => page.getByRole('button', { name: 'Verbinden' }).click());
    const server = await newRequest.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: {} });
    const key = (await (await server.post('/api/v1/connect/token', { data: { code: back.get('code'), code_verifier: verifier } })).json()) as { token: string };
    const made = await server.post('/api/v1/connect/invitations', { headers: { Authorization: `Bearer ${key.token}` } });
    expect(made.status(), await made.text()).toBe(201);
    const { token } = (await made.json()) as { token: string };
    /** The overview's server again: the code becomes a key in the household */
    const collect = async (code: string | null, secret: string) => {
      const answer = await server.post('/api/v1/connect/token', { data: { code, code_verifier: secret } });
      expect(answer.status(), await answer.text()).toBe(201);
      return (await answer.json()) as { group_id: number; account: string; scopes: string[] };
    };
    return { group, invite: token, collect };
  }

  async function open(browser: Browser, invite: string, username: string) {
    const { context, page } = await anonymousPage(browser);
    const asked = ask('read,shopping');
    await page.goto(`${asked.address}&invite=${invite}&name=Mia&username=${username}`);
    return { context, page, asked };
  }

  test('makes the account with a password, joins and connects on one page', async ({ page: mine, browser, request, baseURL }) => {
    const { group, invite, collect } = await invited(mine, request, baseURL);
    const username = uniqueUsername();
    const { context, page, asked } = await open(browser, invite, username);
    await expect(page.getByRole('heading', { level: 1, name: `Einladung zu „${group.name}“` })).toBeVisible();
    await expect(page.getByText(`Du heißt hier Mia (@${username}).`)).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveCount(2);
    expect(new URL(page.url()).hash).toBe('');
    expect(await axeViolations(page, 'join and connect')).toEqual([]);
    if (OIDC) await page.getByRole('button', { name: 'Lieber mit einem Passwort' }).click();
    await page.getByLabel('Passwort (mind. 12 Zeichen)').fill(OTHER_PASSWORD);
    await page.getByLabel('Passwort wiederholen').fill(OTHER_PASSWORD);
    const back = await wayBack(page, () => page.getByRole('button', { name: 'Beitreten und verbinden' }).click());
    expect(back.get('state')).toBe(asked.state);
    expect(await collect(back.get('code'), asked.verifier)).toMatchObject({ group_id: group.id, account: 'Mia', scopes: ['read', 'shopping'] });

    // Used: the same link again leads nowhere, and says what to do
    const again = await open(browser, invite, uniqueUsername());
    await expect(again.page.getByRole('alert')).toContainText('abgelaufen oder schon benutzt');
    await expect(again.page.getByRole('link', { name: 'vorzimma öffnen' })).toHaveAttribute('href', HOME);
    await again.context.close();
    await context.close();
  });

  test('does it through the provider with one tap, also with an account that is there', async ({ page: mine, browser, request, baseURL }) => {
    test.skip(!OIDC, 'needs Dex: set E2E_OIDC=1');
    await forgetProviderAccounts(request);
    const username = uniqueUsername();
    // The first time it makes the account, the second time it finds it
    for (const taken of [false, true]) {
      const { group, invite, collect } = await invited(mine, request, baseURL);
      const { context, page, asked } = await open(browser, invite, taken ? uniqueUsername() : username);
      const back = await wayBack(page, async () => {
        await page.getByRole('button', { name: 'Weiter mit Dex' }).click();
        await dexLogin(page, 'anna@example.org');
      });
      expect(back.get('state')).toBe(asked.state);
      expect(await collect(back.get('code'), asked.verifier)).toMatchObject({ group_id: group.id, account: 'Mia' });
      await page.goto('/profile');
      await expect(page.getByText(`@${username}`).first()).toBeVisible();
      await context.close();
    }
    await forgetProviderAccounts(request);
  });

  test('joins with the account that is signed in already', async ({ page, request, browser, baseURL }) => {
    const { group, invite, collect } = await invited(page, request, baseURL);
    const { context, page: other } = await anonymousPage(browser);
    const username = uniqueUsername();
    const own = await invited(page, request, baseURL);
    const joined = await context.request.post('/api/v1/invites/accept', {
      data: { token: own.invite, username, display_name: 'Ben', password: OTHER_PASSWORD },
    });
    expect(joined.status(), await joined.text()).toBe(200);
    const asked = ask('read,shopping,invite');
    await other.goto(`${asked.address}&invite=${invite}`);
    await expect(other.getByText(`Du trittst damit auch dem Haushalt „${group.name}“ bei`)).toBeVisible();
    const back = await wayBack(other, () => other.getByRole('button', { name: 'Beitreten und verbinden' }).click());
    expect(await collect(back.get('code'), asked.verifier)).toMatchObject({ group_id: group.id, account: 'Ben', scopes: ['read', 'shopping'] });

    // The same link again: too late to join, but not to connect a household they are in
    const late = ask('read');
    await other.goto(`${late.address}&invite=${own.invite}`);
    await expect(other.getByText('abgelaufen oder schon benutzt')).toBeVisible();
    await expect(other.getByRole('button', { name: 'Beitreten und verbinden' })).toHaveCount(0);
    await other.getByLabel('Haushalt').selectOption({ label: own.group.name });
    const then = await wayBack(other, () => other.getByRole('button', { name: 'Verbinden', exact: true }).click());
    expect(await own.collect(then.get('code'), late.verifier)).toMatchObject({ group_id: own.group.id, account: 'Ben' });
    await context.close();
  });

  test('gets no more than the page said, also with an account that may invite', async ({ page, request, baseURL }) => {
    const { invite, collect } = await invited(page, request, baseURL);
    const asked = ask('read,shopping,invite');
    await page.goto(`${asked.address}&invite=${invite}`);
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(2);
    const back = await wayBack(page, () => page.getByRole('button', { name: 'Beitreten und verbinden' }).click());
    expect((await collect(back.get('code'), asked.verifier)).scopes).toEqual(['read', 'shopping']);
  });
});
