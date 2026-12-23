import { expect, test } from '@playwright/test';
import { createHousehold, fakePushSubscription, joinByInvite, openSetting, PUSH_DIR, pushesTo } from './helpers';

const NO_PUSH_HERE = /Home-Bildschirm|keine Mitteilungen empfangen/;

test('the profile offers notifications for this device', async ({ page }) => {
  await page.goto('/profile');
  const section = await openSetting(page, /^Benachrichtigungen/);
  // Browsers with Web Push show the switch; iPhone outside the home-screen app explains how to get it
  await expect(section.getByLabel('Auf diesem Gerät').or(section.getByText(NO_PUSH_HERE))).toBeVisible();
});

test('a test message reaches the device that asked for it', async ({ browser, request }) => {
  test.skip(!PUSH_DIR, 'needs an instance with PUSH_DIR (E2E_PUSH_DIR)');
  const { group } = await createHousehold(request);
  const bea = await joinByInvite(browser, request, group.id, 'Bea');
  const device = fakePushSubscription('bea');
  const base = process.env.E2E_BASE_URL ?? 'http://localhost:8000';
  const headers = { 'X-App-CSRF': '1', Origin: base };
  const subscribed = await bea.context.request.post(`${base}/api/v1/account/push-subscription`, { data: device, headers });
  expect(subscribed.status(), await subscribed.text()).toBe(200);

  // Bea sees this device switched on and can send a test
  await bea.page.goto('/profile');
  const section = await openSetting(bea.page, /^Benachrichtigungen/);
  const toggle = section.getByLabel('Auf diesem Gerät');
  await expect(toggle.or(bea.page.getByText(NO_PUSH_HERE))).toBeVisible();
  if (await toggle.isVisible()) await expect(toggle).toBeChecked();
  await bea.page.getByRole('button', { name: 'Test senden' }).click();
  await expect.poll(() => pushesTo(device.endpoint).length, { timeout: 10_000 }).toBe(1);
  expect(pushesTo(device.endpoint)[0].title).toBe('Benachrichtigungen funktionieren');

  // Which reminders, and when: for every device of the account
  const reminders = bea.page.getByRole('group', { name: 'Welche Erinnerungen' });
  await reminders.getByLabel('Abends: was für morgen noch fehlt').uncheck();
  await expect(bea.page.getByText('Gespeichert', { exact: true })).toBeVisible();
  await reminders.getByLabel('Uhrzeit am Morgen').selectOption('7');
  await expect.poll(async () => (await (await bea.context.request.get(`${base}/api/v1/account/notifications`)).json()).settings).toMatchObject({
    missing: false,
    morning_hour: 7,
    expiring: true,
  });
  await bea.context.close();
});
