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

async function importFile(page: import('@playwright/test').Page, fixture: string) {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', fixture);
  await expect(page.getByTestId('import-dialog')).toBeVisible();
  await page.locator('input[name="import-identity"][value="mine"]').check({ force: true });
  await page.getByTestId('import-confirm').click();
  await page.waitForTimeout(500);
}

test('imports a routes-only file and exports rte beside trk', async ({ page }) => {
  await importFile(page, 'tests/fixtures/routes-only.gpx');
  await expect(page.getByTestId('path-row-0')).toBeVisible();
  await expect(page.getByTestId('path-row-1')).toBeVisible();

  await page.getByRole('button', { name: '导出', exact: true }).click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await expect(page.getByTestId('export-include-routes')).not.toBeChecked();
  await page.getByTestId('export-include-routes').check();
  const download = page.waitForEvent('download');
  await page.getByTestId('export-download').click();
  const warning = page.getByTestId('export-path-warning');
  if (await warning.isVisible().catch(() => false)) {
    await page.getByTestId('export-download').click();
  }
  const file = await download;
  const path = await file.path();
  if (!path) throw new Error('download missing');
  const content = await fs.readFile(path, 'utf8');
  expect((content.match(/<trk>/g) ?? []).length).toBe(1);
  expect((content.match(/<trkseg>/g) ?? []).length).toBe(2);
  expect((content.match(/<rte>/g) ?? []).length).toBe(2);
  expect((content.match(/<rtept/g) ?? []).length).toBe(4);
});

test('imports trk and rte together and groups routes in one split layer', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/trk-and-rte.gpx');
  await expect(page.getByTestId('import-dialog')).toBeVisible();
  await page.getByTestId('import-split').click();
  await page.getByTestId('import-confirm').click();
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(2);
  await expect(page.locator('[data-testid="layer-row-实际轨迹"]')).toContainText('2 点');
  await expect(page.locator('[data-testid="layer-row-计划路线"]')).toContainText('2 点');
});
