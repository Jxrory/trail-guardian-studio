import { expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';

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

async function importMine(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await page.locator('input[name="import-identity"][value="mine"]').check({ force: true });
  await page.getByTestId('import-confirm').click();
  await expect(page.getByTestId('path-row-0')).toBeVisible();
  await page.waitForTimeout(500);
}

async function openExport(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: '导出', exact: true }).click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
}

async function downloadWithConfirm(page: import('@playwright/test').Page) {
  const download = page.waitForEvent('download');
  await page.getByTestId('export-download').click();
  const warning = page.getByTestId('export-path-warning');
  if (await warning.isVisible().catch(() => false)) {
    await page.getByTestId('export-download').click();
  }
  return download;
}

test('selects paths, orders trkseg and renders filename templates', async ({ page }) => {
  await importMine(page);
  await openExport(page);

  await page.getByTestId('export-path-reference-a-路径 2').uncheck();
  const single = await downloadWithConfirm(page);
  const singlePath = await single.path();
  if (!singlePath) throw new Error('download missing');
  const singleContent = await fs.readFile(singlePath, 'utf8');
  expect((singleContent.match(/<trkpt/g) ?? []).length).toBe(5);
  expect((singleContent.match(/<trkseg>/g) ?? []).length).toBe(1);

  await page.getByTestId('export-path-reference-a-路径 2').check();
  await page.getByTestId('export-down-0').click();
  const reordered = await downloadWithConfirm(page);
  const reorderedPath = await reordered.path();
  if (!reorderedPath) throw new Error('download missing');
  const reorderedContent = await fs.readFile(reorderedPath, 'utf8');
  expect((reorderedContent.match(/<trkseg>/g) ?? []).length).toBe(2);
  expect(reorderedContent.indexOf('lat="30.2470000"')).toBeLessThan(
    reorderedContent.indexOf('lat="30.2450000"'),
  );

  await page.getByTestId('export-mode-zip').click();
  await expect(page.getByText(/Android 导入时会把所有 trkpt/)).toHaveCount(0);
  await page.getByTestId('export-template').fill('{doc}-{path}-{date}');
  const zip = await downloadWithConfirm(page);
  expect(zip.suggestedFilename()).toMatch(/\.zip$/);
  const zipPath = await zip.path();
  if (!zipPath) throw new Error('download missing');
  const archive = unzipSync(await fs.readFile(zipPath));
  const names = Object.keys(archive).sort();
  expect(names).toHaveLength(2);
  for (const name of names) expect(name).toMatch(/^未命名文档-路径 [12]-\d{8}\.gpx$/);
  expect(strFromU8(archive[names.find((name) => name.includes('路径 2'))!])).toContain('<wpt');
  expect(strFromU8(archive[names.find((name) => name.includes('路径 1'))!])).not.toContain('<wpt');
});

test('exports by leg and includes hidden selected paths', async ({ page }) => {
  await importMine(page);
  await page.getByTestId('add-leg').click();
  await page.getByTestId('path-leg-0').selectOption({ label: '行程段 1' });
  await page.getByTestId('path-visible-1').click();

  await openExport(page);
  await expect(page.getByTestId('export-path-reference-a-路径 2')).toBeChecked();
  await expect(page.getByTestId('export-path-reference-a-路径 2')).toContainText('已隐藏');
  await page.getByTestId('export-mode-by-leg').click();
  const download = await downloadWithConfirm(page);
  const filePath = await download.path();
  if (!filePath) throw new Error('download missing');
  const archive = unzipSync(await fs.readFile(filePath));
  const names = Object.keys(archive).sort();
  expect(names).toEqual(['未命名文档-未分配.gpx', '未命名文档-行程段 1.gpx'].sort());
});
