import { createServer, type Server } from 'node:http';
import { expect, test } from '@playwright/test';
import { createHousehold, shoppingList, stockOf } from './helpers';

// Open Food Facts is replaced by a stand-in on localhost:8767: the instance is started with
// BARCODE_LOOKUP_URL=http://localhost:8767 and IMPORT_ALLOWED_HOSTS=localhost (e2e/local.sh).
// The camera is not used: the number under the barcode is typed, which takes the same way.
test.describe('barcodes', () => {
  test.skip(!process.env.E2E_BARCODE, 'set E2E_BARCODE=1 for an instance that looks barcodes up on localhost:8767');
  const PORT = 8767;
  const BUTTER = '4000000000105';
  let server: Server;
  let asked: string[] = [];

  test.beforeAll(async () => {
    server = createServer((incoming, response) => {
      asked.push(incoming.url ?? '');
      if (incoming.url?.startsWith(`/api/v2/product/${BUTTER}.json`)) {
        const product = { product_name: 'Butter', product_name_de: 'Markenbutter', brands: 'Testhof', product_quantity: '250', product_quantity_unit: 'g' };
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ status: 1, product }));
      } else {
        response.writeHead(404, { 'Content-Type': 'application/json' }).end(JSON.stringify({ status: 0 }));
      }
    });
    await new Promise<void>((resolve) => server.listen(PORT, resolve));
  });

  test.beforeEach(() => {
    asked = [];
  });

  test.afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  test('a new pack is taught once, then booked in at once', async ({ page, request }) => {
    const { group } = await createHousehold(request);
    await page.goto(`/g/${group.id}/pantry`);
    await page.getByRole('button', { name: 'Barcode scannen' }).click();
    const sheet = page.getByRole('dialog', { name: 'Barcode scannen' });
    await sheet.getByLabel('Nummer unter dem Strichcode').fill('4000000000106');
    await sheet.getByRole('button', { name: 'Übernehmen' }).click();
    await expect(sheet.getByRole('alert')).toContainText('keine gültige Barcode-Nummer');

    await sheet.getByLabel('Nummer unter dem Strichcode').fill(BUTTER);
    await sheet.getByRole('button', { name: 'Übernehmen' }).click();
    await expect(sheet).toContainText('Open Food Facts kennt ihn als: Markenbutter · Testhof');
    await expect(sheet.getByLabel('Eine Packung enthält')).toHaveValue('250 g');
    await sheet.getByLabel('Was ist das?').fill('Butter');
    await sheet.getByRole('button', { name: 'Merken' }).click();

    await expect(sheet).toContainText('250 g je Packung');
    await sheet.getByRole('button', { name: 'Eine Packung mehr' }).click();
    await sheet.getByRole('button', { name: 'Einbuchen' }).click();
    // Back to scanning; the second time the household knows the code
    await sheet.getByLabel('Nummer unter dem Strichcode').fill(BUTTER);
    await sheet.getByRole('button', { name: 'Übernehmen' }).click();
    await expect(sheet.getByText('Butter', { exact: true })).toBeVisible();
    await sheet.getByRole('button', { name: 'Einbuchen' }).click();
    await sheet.getByRole('button', { name: 'Fertig' }).click();
    await expect(sheet).toBeHidden();
    expect(asked).toHaveLength(1);

    const codes = (await (await request.get(`/api/v1/groups/${group.id}/barcodes`)).json()) as { product: { id: number } }[];
    const butter = codes[0].product.id;
    await expect.poll(async () => (await stockOf(request, group.id, butter)).total).toBe('750');

    // The product shows its code, which can be removed
    await page.goto(`/g/${group.id}/pantry/${butter}`);
    const section = page.getByRole('region', { name: 'Barcodes' });
    await expect(section).toContainText(BUTTER);
    await section.getByRole('button', { name: `Code ${BUTTER} entfernen` }).click();
    await expect(section).toBeHidden();
  });

  test('a known pack goes onto the shopping list', async ({ page, request }) => {
    const { group } = await createHousehold(request);
    const taught = await request.put(`/api/v1/groups/${group.id}/barcodes/${BUTTER}`, { data: { name: 'Butter', pack: '250 g' } });
    expect(taught.status(), await taught.text()).toBe(200);
    await page.goto(`/g/${group.id}/shopping`);
    await page.getByRole('button', { name: 'Auf die Liste scannen' }).click();
    const sheet = page.getByRole('dialog', { name: 'Auf die Liste scannen' });
    await sheet.getByLabel('Nummer unter dem Strichcode').fill(BUTTER);
    await sheet.getByRole('button', { name: 'Übernehmen' }).click();
    await sheet.getByRole('button', { name: 'Auf die Liste' }).click();
    await sheet.getByRole('button', { name: 'Fertig' }).click();
    await expect.poll(async () => (await shoppingList(request, group.id)).map((item) => item.product.name)).toContain('Butter');
    expect(asked).toEqual([]);
  });
});
