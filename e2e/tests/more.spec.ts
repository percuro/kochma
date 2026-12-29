import { expect, test } from '@playwright/test';
import { axeViolations, createHousehold } from './helpers';

test('"More" is the fifth tab; everything of the household is one tap from it', async ({ page, request }) => {
  const { group } = await createHousehold(request);
  const g = `/g/${group.id}`;
  await page.goto(`${g}/plan`);
  const navigation = page.getByRole('navigation', { name: 'Seiten' });
  await navigation.getByRole('link', { name: 'Mehr' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mehr' })).toBeVisible();
  expect(await axeViolations(page, 'more')).toEqual([]);

  // Each line leads to its page, and the page leads back
  const places: [RegExp, string, string][] = [
    [/^Wer isst mit/, 'Wer isst mit', `${g}/household/eaters`],
    [/^Mahlzeiten/, 'Mahlzeiten', `${g}/plan/meals`],
    [/^Produkte und Einheiten/, 'Produkte und Einheiten', `${g}/household/kitchen`],
    [/^Geschäfte und Abteilungen/, 'Geschäfte und Abteilungen', `${g}/shopping/aisles`],
    [/^Feste Einkäufe/, 'Feste Einkäufe', `${g}/shopping/staples`],
    [/^Siri und Home Assistant/, 'Siri und Home Assistant', `${g}/household/assistants`],
    [/^Lagerorte/, 'Lagerorte', `${g}/pantry/places`],
    [/^Rezepte aus einer anderen App/, 'Weitere Wege zum Rezept', `${g}/recipes/import`],
    [/^Mitglieder und Einstellungen/, group.name, `${g}/household`],
  ];
  for (const [line, heading, path] of places) {
    await page.goto(`${g}/more`);
    await page.getByRole('link', { name: line }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
  await page.getByRole('link', { name: 'Mehr' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mehr' })).toBeVisible();

  // The account: profile and logging out are here, no longer behind an icon
  await expect(page.getByRole('link', { name: 'Profil', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: /^Profil Darstellung/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Profil' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Abmelden' })).toBeVisible();

  // The settings no longer sit in the corners of the other pages
  await page.goto(`${g}/shopping`);
  await expect(page.getByRole('heading', { level: 1, name: 'Einkaufsliste' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Abteilungen' })).toHaveCount(0);
});
