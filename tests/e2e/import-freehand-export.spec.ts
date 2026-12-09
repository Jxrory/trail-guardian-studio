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

test('imports split layers with waypoints on the first layer', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await expect(page.getByTestId('import-dialog')).toBeVisible();
  await page.locator('input[name="import-identity"][value="mine"]').check({ force: true });
  await page.getByTestId('import-split').click();
  await page.getByTestId('import-confirm').click();

  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(2);
  await expect(page.locator('[data-testid="layer-row-上午"]')).toBeVisible();
  await expect(page.locator('[data-testid="layer-row-下午"]')).toBeVisible();
  await page.locator('[data-testid="layer-row-上午"]').click();
  await expect(page.getByText('山脊水源')).toBeVisible();
  await page.locator('[data-testid="layer-row-下午"]').click();
  await expect(page.getByText('该图层还没有标注点')).toBeVisible();
});

test('draws with freehand and appends to the active track', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.getByRole('button', { name: '+ 新建图层' }).click();

  await page.getByTestId('tool-draw').click();
  await page.getByLabel('DEM 采样海拔').uncheck();
  const box = await page.getByTestId('map-canvas').boundingBox();
  if (!box) throw new Error('map missing');
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.5);
  await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.52);
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid^="layer-row-"]').first()).toContainText('2 点');

  await page.getByTestId('tool-freehand').click();
  await page.locator('select').selectOption('end');
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.52);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.52, box.y + box.height * 0.56, { steps: 20 });
  await page.mouse.up();
  await expect(page.locator('[data-testid^="layer-row-"]').first()).not.toContainText('2 点');
  const text = await page.locator('[data-testid^="layer-row-"]').first().innerText();
  const points = Number(text.match(/(\d+) 点/)?.[1] ?? 0);
  expect(points).toBeGreaterThan(2);

  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-testid^="layer-row-"]').first()).toContainText('2 点');
});

test('exports merged multi-track files, ZIP files and waypoints', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await page.getByTestId('import-confirm').click();
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(1);

  await page.locator('[data-testid="layer-row-reference-a"]').getByRole('button', { name: '复制图层' }).click();
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(2);

  await page.getByRole('button', { name: '导出', exact: true }).click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-layer-reference-a').click();
  await expect(page.getByText(/Android 导入时会把所有 trkpt/)).toBeVisible();

  const mergedDownload = page.waitForEvent('download');
  await page.getByTestId('export-download').click();
  const merged = await mergedDownload;
  const mergedFile = await merged.path();
  if (!mergedFile) throw new Error('no merged download');
  const mergedContent = await fs.readFile(mergedFile, 'utf8');
  expect((mergedContent.match(/<trk>/g) ?? []).length).toBe(2);

  await page.getByTestId('export-mode-zip').click();
  const zipDownload = page.waitForEvent('download');
  await page.getByTestId('export-download').click();
  const zip = await zipDownload;
  expect(zip.suggestedFilename()).toMatch(/\.zip$/);
  const zipFile = await zip.path();
  if (!zipFile) throw new Error('no zip download');
  const bytes = await fs.readFile(zipFile);
  expect(bytes.subarray(0, 2).toString()).toBe('PK');

  await page.getByTestId('export-layer-reference-a 副本').click();
  await page.getByTestId('export-mode-single').click();
  const singleDownload = page.waitForEvent('download');
  await page.getByTestId('export-download').click();
  const single = await singleDownload;
  const singleFile = await single.path();
  if (!singleFile) throw new Error('no single download');
  const singleContent = await fs.readFile(singleFile, 'utf8');
  expect(singleContent).toContain('<wpt');
});
