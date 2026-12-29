import { readdirSync, readFileSync } from 'node:fs';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';

/** The product name, from the same file the app is built with. */
export const APP_NAME = (JSON.parse(readFileSync(join(import.meta.dirname, '../../brand.json'), 'utf8')) as { name: string }).name;

export interface Group {
  id: number;
  name: string;
  members: { user_id: number; display_name: string }[];
}

let counter = 0;

/** Unique name per test run, so tests never see each other's data. */
export function uniqueName(prefix: string): string {
  counter += 1;
  return `${prefix} ${Date.now().toString(36)}${counter}`;
}

async function created<T>(response: Awaited<ReturnType<APIRequestContext['post']>>): Promise<T> {
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as T;
}

/** What a household may use beside plan, recipes and the shopping list; off in a new one. */
export const ALL_PARTS = { uses_pantry: true, uses_costs: true, uses_nutrition: true };

/** A new household; the e2e account is its admin. With all parts, unless told otherwise. */
export async function createHousehold(request: APIRequestContext, parts: Partial<typeof ALL_PARTS> = ALL_PARTS) {
  const group = await created<Group>(await request.post('/api/v1/groups', { data: { name: uniqueName('Haushalt'), language: 'de' } }));
  if (Object.keys(parts).length > 0) expect((await request.patch(`/api/v1/groups/${group.id}`, { data: parts })).ok()).toBe(true);
  return { group, me: group.members[0].user_id };
}

export const OTHER_PASSWORD = 'e2e-password-456';

/** A one-time link of the household (PUBLIC_URL/invite#<token>). */
export async function groupInvite(request: APIRequestContext, groupId: number) {
  return created<{ url: string; expires_at: string }>(await request.post(`/api/v1/groups/${groupId}/invites`));
}

/** A fresh browser without the e2e account's session. */
export async function anonymousPage(browser: Browser) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, locale: 'de-AT' });
  return { context, page: await context.newPage() };
}

/** Fills the account form of the invitation and registration pages. */
export async function fillAccount(page: Page, name: string, username: string) {
  await page.getByLabel('Dein Name').fill(name);
  await page.getByLabel('Benutzername').fill(username);
  await page.getByLabel('Passwort (mind. 12 Zeichen)').fill(OTHER_PASSWORD);
  await page.getByLabel('Passwort wiederholen').fill(OTHER_PASSWORD);
}

export function uniqueUsername(): string {
  return uniqueName('user').replace(' ', '-').toLowerCase();
}

/** Registers a second person through the invitation page in a separate browser context. */
export async function joinByInvite(browser: Browser, request: APIRequestContext, groupId: number, name: string) {
  const invite = await groupInvite(request, groupId);
  const { context, page } = await anonymousPage(browser);
  const username = uniqueUsername();
  await page.goto(invite.url);
  await fillAccount(page, name, username);
  await page.getByRole('button', { name: 'Zugang anlegen und beitreten' }).click();
  await expect(page.getByRole('navigation', { name: 'Seiten' })).toBeVisible();
  return { context, page, username };
}

/** Confirms the app's own confirmation dialog (it replaces window.confirm). */
export async function confirmDialog(page: Page, button: string | RegExp) {
  // A sheet below it is a dialog too
  const dialog = page.locator('dialog.dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: button }).click();
  await expect(dialog).toBeHidden();
}

/** The sheet that is open over the page: a setting, a person of the household. */
export const sheet = (page: Page) => page.locator('dialog.sheet');

/** Taps a row of the profile, the household or the administration, found by its name; the sheet it opens. */
export async function openSetting(page: Page, name: string | RegExp) {
  await page.getByRole('main').getByRole('listitem').getByRole('button', { name }).first().click();
  await expect(sheet(page)).toBeVisible();
  return sheet(page);
}

export async function closeSheet(page: Page) {
  await sheet(page).getByRole('button', { name: 'Schließen' }).click();
  await expect(sheet(page)).toHaveCount(0);
}

/**
 * Mails of the instance, written as files when it runs with MAIL_DIR (see docs/development.md).
 * E2E_MAIL_DIR is that directory as seen from the tests; without it, mail tests are skipped.
 */
export const MAIL_DIR = process.env.E2E_MAIL_DIR;

export interface Mail {
  to: string;
  subject: string;
  body: string;
  link: string | null;
}

function decodeQuotedPrintable(text: string): string {
  const bytes = text.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  return Buffer.from(bytes, 'latin1').toString('utf8');
}

/** Header values like "=?utf-8?q?f=C3=BCr?=" (RFC 2047). */
function decodeHeader(value: string): string {
  return value
    .replace(/\?=\s+=\?/g, '?==?')
    .replace(/=\?utf-8\?([qb])\?(.*?)\?=/gi, (_, kind: string, text: string) =>
      kind.toLowerCase() === 'b'
        ? Buffer.from(text, 'base64').toString('utf8')
        : decodeQuotedPrintable(text.replace(/_/g, ' ')),
    );
}

export function mailsTo(address: string): Mail[] {
  if (!MAIL_DIR) return [];
  return readdirSync(MAIL_DIR)
    .filter((name) => name.endsWith('.eml'))
    .sort()
    .map((name) => {
      const raw = readFileSync(join(MAIL_DIR, name), 'utf8');
      const [folded, ...rest] = raw.split(/\r?\n\r?\n/);
      const head = folded.replace(/\r?\n[ \t]+/g, ' ');
      const header = (key: string) => decodeHeader(head.match(new RegExp(`^${key}: (.*)$`, 'mi'))?.[1].trim() ?? '');
      const body = decodeQuotedPrintable(rest.join('\n\n'));
      return { to: header('To'), subject: header('Subject'), body, link: body.match(/https?:\/\/\S+\/invite#[A-Za-z0-9_-]+/)?.[0] ?? null };
    })
    .filter((mail) => mail.to === address);
}

/** Waits for the next mail to an address (after `seen` earlier ones). */
export async function nextMail(address: string, seen = 0): Promise<Mail> {
  await expect.poll(() => mailsTo(address).length, { timeout: 10_000 }).toBeGreaterThan(seen);
  return mailsTo(address)[seen];
}

export function uniqueEmail(): string {
  return `${uniqueUsername()}@example.org`;
}

/**
 * Push notifications of the instance, written as JSON files when it runs with PUSH_DIR.
 * E2E_PUSH_DIR is that directory as seen from the tests; without it, those tests are skipped.
 */
export const PUSH_DIR = process.env.E2E_PUSH_DIR;

export interface PushMessage {
  endpoint: string;
  title: string;
  body: string;
  url: string;
  tag: string;
}

export function pushesTo(endpoint: string): PushMessage[] {
  if (!PUSH_DIR) return [];
  return readdirSync(PUSH_DIR)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => readFileSync(join(PUSH_DIR, name), 'utf8'))
    // The server may still be writing the newest one: the next look finds it whole
    .filter((text) => text.trimEnd().endsWith('}'))
    .map((text) => JSON.parse(text) as PushMessage)
    .filter((message) => message.endpoint === endpoint);
}

/** What a browser hands to the server when subscribing, with keys that encrypt correctly. */
export function fakePushSubscription(name: string) {
  const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, 'base64url'), Buffer.from(jwk.y!, 'base64url')]);
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/e2e-${name}-${Date.now().toString(36)}`,
    keys: { p256dh: point.toString('base64url'), auth: randomBytes(16).toString('base64url') },
    locale: 'de',
  };
}

export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** WCAG 2.2 AA violations of what the page shows now, as "label: rule (count) first element". */
export async function axeViolations(page: Page, label: string): Promise<string[]> {
  const result = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  return result.violations.map((v) => `${label}: ${v.id} (${v.nodes.length}) ${v.nodes[0].target.join(' ')}`);
}

/**
 * axe judges a target by what covers it, and wherever a long list is scrolled to, one of its rows
 * lies half under the header: so the whole page is put in view for the check.
 */
export async function axeOfWholePage(page: Page, label: string): Promise<string[]> {
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height: 3000 });
  // Up to its start: WebKit keeps the place it was scrolled to for a moment
  await page.evaluate(async () => {
    window.scrollTo(0, 0);
    for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
  });
  try {
    return await axeViolations(page, label);
  } finally {
    await page.setViewportSize(size);
  }
}

export interface Recipe {
  id: number;
  title: string;
  ingredients: { id: number; product: { id: number; name: string } }[];
}

export const SHAKSHUKA = {
  title: 'Shakshuka',
  description: 'Eier in würziger Tomatensauce.',
  servings: 4,
  prep_minutes: 10,
  cook_minutes: 25,
  tags: ['vegetarisch', 'Pfanne'],
  ingredients: [
    { text: '2 EL Olivenöl' },
    { text: '1 Zwiebel, gewürfelt' },
    { text: '800 g Tomaten' },
    { text: '1/3 Tasse Reis' },
    { text: '4 Eier', section: 'Zum Schluss' },
  ],
  steps: ['Zwiebel im Öl anschwitzen.', 'Tomaten zugeben und 15 Minuten köcheln lassen.', 'Eier hineinschlagen und stocken lassen.'],
};

export async function createRecipe(request: APIRequestContext, groupId: number, data: object = SHAKSHUKA) {
  return created<Recipe>(await request.post(`/api/v1/groups/${groupId}/recipes`, { data }));
}

export interface ShoppingItem {
  id: number;
  product: { id: number; name: string };
  amount: string | null;
  checked: boolean;
  version: number;
  aisle_id: number | null;
  stocked: boolean;
  picture?: { photo: string | null } | null;
}

export async function addToList(request: APIRequestContext, groupId: number, text: string) {
  return created<ShoppingItem>(await request.post(`/api/v1/groups/${groupId}/shopping`, { data: { text } }));
}

export async function shoppingList(request: APIRequestContext, groupId: number): Promise<ShoppingItem[]> {
  const response = await request.get(`/api/v1/groups/${groupId}/shopping`);
  return ((await response.json()) as { items: ShoppingItem[] }).items;
}

/** A PNG to use as a photo: a picture of a coloured page, made by the browser under test. */
export async function samplePhoto(browser: Browser): Promise<Buffer> {
  // One pixel per point, whatever device the project emulates: the photo is 640 × 480
  const context = await browser.newContext({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.setContent('<body style="margin:0;background:linear-gradient(135deg,#b5432a,#f6cf7a)"></body>');
  const png = await page.screenshot();
  await context.close();
  return png;
}

export interface PantryProduct {
  product: { id: number; name: string };
  total: string | null;
  present: boolean;
  version: number;
  entries: { id: number; amount: string | null; best_before: string | null; location_id: number | null }[];
}

/** Book something into the pantry ("1 kg Mehl"); returns the product's id. */
export async function stockUp(request: APIRequestContext, groupId: number, text: string, fields: object = {}): Promise<number> {
  const response = await request.post(`/api/v1/groups/${groupId}/pantry/purchase`, { data: { text, ...fields } });
  expect(response.status(), await response.text()).toBe(200);
  return ((await response.json()) as { product_id: number }).product_id;
}

export async function stockOf(request: APIRequestContext, groupId: number, productId: number): Promise<PantryProduct> {
  const response = await request.get(`/api/v1/groups/${groupId}/pantry/products/${productId}`);
  return (await response.json()) as PantryProduct;
}

/** Set by CI (and local runs) when Dex runs next to the instance; see e2e/oidc/dex.yaml. */
export const OIDC = process.env.E2E_OIDC === '1';

/** Log in on Dex's own page; the browser then returns to the app. */
export async function dexLogin(page: Page, email: string) {
  // Dex's page may still be loading or redirecting (WebKit once typed the password into the
  // address field): wait until it has settled, and check what each field holds before sending
  await page.locator('#submit-login').waitFor();
  await page.waitForLoadState('load');
  await expect(async () => {
    await page.locator('#login').fill(email);
    await page.locator('#password').fill('password');
    await expect(page.locator('#login')).toHaveValue(email, { timeout: 1000 });
    await expect(page.locator('#password')).toHaveValue('password', { timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await page.locator('#submit-login').click();
}

/**
 * Both projects (chromium, webkit) run the same tests against the same Dex users:
 * remove accounts that earlier runs linked, and the e2e account's own link.
 */
export async function forgetProviderAccounts(admin: APIRequestContext) {
  const me = (await (await admin.get('/api/v1/auth/me')).json()) as { id: number };
  const users = (await (await admin.get('/api/v1/admin/users')).json()) as { id: number; oidc_linked?: boolean }[];
  for (const user of users.filter((u) => u.oidc_linked)) {
    const response = user.id === me.id
      ? await admin.delete('/api/v1/account/oidc', { data: { password: process.env.E2E_PASSWORD ?? 'e2e-password-123' } })
      : await admin.delete(`/api/v1/admin/users/${user.id}`);
    expect(response.status(), await response.text()).toBe(204);
  }
}
