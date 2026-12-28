import { createHash, randomBytes } from 'node:crypto';
import { expect, request as newRequest, test, type Page } from '@playwright/test';
import { axeViolations, createHousehold, uniqueName } from './helpers';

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
