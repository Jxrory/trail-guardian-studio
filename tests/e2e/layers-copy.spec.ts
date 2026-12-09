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

test('manages layers and copies a reference range into my layer', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await expect(page.getByTestId('import-dialog')).toBeVisible();
  await page.getByTestId('import-confirm').click();

  const referenceRow = page.locator('[data-testid="layer-row-reference-a"]');
  await expect(referenceRow).toContainText('9 点');
  await expect(referenceRow).toContainText('已锁定');
  await expect(page.getByText('山脊水源')).toBeVisible();
  await expect(page.getByText('松林营地')).toBeVisible();

  await referenceRow.getByRole('button', { name: '隐藏图层' }).click();
  await referenceRow.getByRole('button', { name: '显示图层' }).click();
  await referenceRow.getByRole('button', { name: '解锁图层' }).click();
  await expect(referenceRow).not.toContainText('已锁定');

  await referenceRow.getByRole('button', { name: '复制图层' }).click();
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(2);
  const copyRow = page.locator('[data-testid^="layer-row-"]').first();
  await expect(copyRow).toContainText('副本');
  await expect(copyRow).not.toContainText('已锁定');

  await page.getByRole('button', { name: '+ 新建图层' }).click();
  const myRow = page.locator('[data-testid^="layer-row-"]').first();
  await expect(myRow).toContainText('图层 3');
  await expect(myRow).toContainText('0 点');

  await page.locator('[data-testid="layer-row-reference-a"]').click();
  const p0 = await pointOnMap(page, 30.245, 120.125);
  const p2 = await pointOnMap(page, 30.246, 120.126);
  await page.mouse.click(p0.x, p0.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(p2.x, p2.y);
  await page.keyboard.up('Shift');
  await expect(page.getByText('已选 3 点')).toBeVisible();
  await page.keyboard.press('Control+c');

  await page.locator('[data-testid^="layer-row-"]').first().click();
  await page.keyboard.press('Control+v');
  await expect(page.locator('[data-testid^="layer-row-"]').first()).toContainText('3 点');

  await page.getByRole('button', { name: '导出', exact: true }).click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('export-download').click();
  const download = await downloadPromise;
  const file = await download.path();
  if (!file) throw new Error('no download path');
  const content = await fs.readFile(file, 'utf8');
  expect((content.match(/<trkpt/g) ?? []).length).toBe(3);

  await page.getByTestId('export-dialog').getByRole('button', { name: '取消' }).click();

  await page.getByRole('button', { name: '+ 新建图层' }).click();
  const toDelete = page.locator('[data-testid^="layer-row-"]').first();
  page.once('dialog', (dialog) => dialog.accept());
  await toDelete.getByRole('button', { name: '删除图层' }).click();
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(3);

  expect(errors).toEqual([]);
});
