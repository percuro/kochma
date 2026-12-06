import { expect, request as playwrightRequest, test } from '@playwright/test';
import { axeViolations, confirmDialog, createHousehold, shoppingList, uniqueName } from './helpers';

test('a key for Home Assistant: created once in the profile, reads the day, writes the list, revoked', async ({ page, request, baseURL }) => {
  const { group } = await createHousehold(request);
  const label = uniqueName('Home Assistant');
  await page.goto('/profile');
  const section = page.getByRole('region', { name: 'Schlüssel für andere Apps' });
  await section.getByText('Neuen Schlüssel erstellen').click();
  await section.getByLabel('Wofür?').fill(label);
  // The choice of household appears once the account is in more than one (the calendar address below has its own)
  const household = section.getByLabel('Haushalt').first();
  if (await household.count()) await household.selectOption({ label: group.name });
  await section.getByRole('button', { name: 'Schlüssel erstellen' }).click();
  const field = section.getByLabel('Der neue Schlüssel');
  await expect(field).toHaveValue(/^ak_/);
  const key = await field.inputValue();
  expect(await axeViolations(page, 'profile with a new key')).toEqual([]);

  // Another app: no cookie, no CSRF header, no Origin (the test runner would otherwise lend this
  // context the logged-in state of the config, and with a session the browser rules apply)
  const other = await playwrightRequest.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
    extraHTTPHeaders: { Authorization: `Bearer ${key}` },
  });
  const added = await other.post(`/api/v1/groups/${group.id}/shopping`, { data: { text: '2 l Milch' } });
  expect(added.status(), await added.text()).toBe(201);
  const today = await other.get(`/api/v1/groups/${group.id}/today`);
  expect(today.status()).toBe(200);
  expect((await today.json()).shopping.map((item: { text: string }) => item.text)).toEqual(['2 l Milch']);
  expect((await shoppingList(request, group.id)).map((item) => item.product.name)).toEqual(['Milch']);
  // Nothing beyond that
  expect((await other.get('/api/v1/auth/me')).status()).toBe(403);
  expect((await other.get(`/api/v1/groups/${group.id}/recipes`)).status()).toBe(403);

  await page.reload();
  const row = section.getByRole('listitem').filter({ hasText: label });
  await expect(row).toContainText('lesen, Einkaufsliste schreiben');
  await row.getByRole('button', { name: 'Widerrufen' }).click();
  await confirmDialog(page, 'Widerrufen');
  await expect(row).toBeHidden();
  expect((await other.get(`/api/v1/groups/${group.id}/today`)).status()).toBe(401);
  await other.dispose();
});
