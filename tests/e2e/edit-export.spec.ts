import { expect, test } from '@playwright/test';
import fs from 'node:fs/promises';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

test.beforeEach(async ({ page }) => {
  await page.route('**/server.arcgisonline.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG }),
  );
  await page.route('**/s3.amazonaws.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG }),
  );
});

async function pointOnMap(page: import('@playwright/test').Page, lat: number, lng: number) {
  const box = await page.getByTestId('map-canvas').boundingBox();
  if (!box) throw new Error('map not found');
  const point = await page.evaluate(
    ([latitude, longitude]) => {
      const map = (window as unknown as { __tgMap?: { latLngToContainerPoint: (value: [number, number]) => { x: number; y: number } } }).__tgMap;
      if (!map) throw new Error('map missing');
      return map.latLngToContainerPoint([latitude, longitude]);
    },
    [lat, lng],
  );
  return { x: box.x + point.x, y: box.y + point.y };
}

test('imports my track, deletes a range, undoes it and exports GPX', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/recorded-with-detour.gpx');
  await expect(page.getByTestId('import-dialog')).toBeVisible();
  await page.locator('input[name="import-identity"][value="mine"]').check({ force: true });
  await page.getByTestId('import-confirm').click();
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(1);
  await expect(page.getByText('6', { exact: true })).toBeVisible();
  await expect(page.locator('[data-testid^="layer-row-"]').first()).toContainText('6 点');

  const p2 = await pointOnMap(page, 30.2454, 120.1254);
  const p4 = await pointOnMap(page, 30.2458, 120.1258);
  await page.mouse.click(p2.x, p2.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(p4.x, p4.y);
  await page.keyboard.up('Shift');
  await expect(page.getByText('已选 3 点')).toBeVisible();
  await page.keyboard.press('Delete');
  await expect(page.locator('[data-testid^="layer-row-"]').first()).toContainText('3 点');
  await expect(page.getByText('3', { exact: true })).toBeVisible();

  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-testid^="layer-row-"]').first()).toContainText('6 点');

  await page.getByRole('button', { name: '导出', exact: true }).click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('export-download').click();
  const download = await downloadPromise;
  const file = await download.path();
  if (!file) throw new Error('no download path');
  const content = await fs.readFile(file, 'utf8');
  expect(content).toContain('creator="TrailGuardian"');
  expect(content).toContain('<trkpt');
  expect(content).not.toContain('<wpt');
  expect((content.match(/<trkpt/g) ?? []).length).toBe(6);

  expect(errors).toEqual([]);
});
