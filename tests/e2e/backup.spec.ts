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

async function importReferenceDoc(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await expect(page.getByTestId('import-dialog')).toBeVisible();
  await page.getByTestId('import-confirm').click();
  await expect(page.getByText('山脊水源')).toBeVisible();
  await page.getByRole('button', { name: '← 文档列表' }).click();
}

test('exports a whole document and restores it from the backup file', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await importReferenceDoc(page);

  const card = page.locator('[data-testid="document-未命名文档"]');
  await expect(card).toContainText('9 点');
  await card.hover();
  await card.getByRole('button', { name: '导出备份' }).click();
  await expect(page.getByTestId('backup-dialog')).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('backup-confirm').click();
  const download = await downloadPromise;
  const filePath = await download.path();
  if (!filePath) throw new Error('download missing');
  const text = await fs.readFile(filePath, 'utf8');
  const payload = JSON.parse(text) as {
    format: string;
    version: number;
    document: { name: string; layers: Array<{ locked: boolean; pois: unknown[]; track: { segments: unknown[][] } }> };
  };
  expect(payload.format).toBe('trail-guardian-studio-document');
  expect(payload.version).toBe(2);
  expect(download.suggestedFilename()).toMatch(/\.tgstudio$/);
  expect(payload.document.layers[0].locked).toBe(true);
  expect(payload.document.layers[0].pois).toHaveLength(2);
  const backupPoints = payload.document.layers[0].track.segments.reduce((total, segment) => total + segment.length, 0);
  expect(backupPoints).toBe(9);

  page.on('dialog', (dialog) => void dialog.accept());
  await card.getByRole('button', { name: '删除' }).click();
  await expect(page.locator('[data-testid^="document-"]')).toHaveCount(0);

  await page.setInputFiles('#backup-import-input', filePath);
  await expect(page.getByTestId('backup-message')).toContainText('已导入 1 个文档备份');
  const restored = page.locator('[data-testid="document-未命名文档"]');
  await expect(restored).toContainText('9 点');
  await expect(restored).toContainText('1 个图层');

  await restored.click();
  await expect(page.locator('[data-testid="layer-row-reference-a"]')).toContainText('9 点');
  await expect(page.getByText('山脊水源')).toBeVisible();
  expect(errors).toEqual([]);
});

test('re-importing an existing backup keeps both documents', async ({ page }) => {
  await importReferenceDoc(page);
  const card = page.locator('[data-testid="document-未命名文档"]');
  await card.hover();
  await card.getByRole('button', { name: '导出备份' }).click();
  await expect(page.getByTestId('backup-dialog')).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('backup-confirm').click();
  const download = await downloadPromise;
  const filePath = await download.path();
  if (!filePath) throw new Error('download missing');

  await page.setInputFiles('#backup-import-input', filePath);
  await expect(page.getByTestId('backup-message')).toContainText('已导入 1 个文档备份');
  await expect(page.locator('[data-testid^="document-"]')).toHaveCount(2);
  await expect(page.locator('[data-testid="document-未命名文档（导入）"]')).toContainText('9 点');
});

test('optionally includes versions and settings in a single-document backup', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await importReferenceDoc(page);

  const card = page.locator('[data-testid="document-未命名文档"]');
  await card.click();
  await page.getByTestId('editor-history').click();
  await page.getByTestId('version-note').fill('包含版本测试');
  await page.getByTestId('version-save').click();
  await expect(page.getByTestId('version-item').filter({ hasText: '包含版本测试' })).toBeVisible();
  await page.getByLabel('关闭历史版本').click();
  await page.getByRole('button', { name: '← 文档列表' }).click();

  await card.hover();
  await card.getByRole('button', { name: '导出备份' }).click();
  await page.getByTestId('backup-include-versions').check();
  await page.getByTestId('backup-include-settings').check();
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('backup-confirm').click();
  const download = await downloadPromise;
  const filePath = await download.path();
  if (!filePath) throw new Error('download missing');
  const payload = JSON.parse(await fs.readFile(filePath, 'utf8')) as {
    version: number;
    versions: unknown[];
    settings: { satelliteEnabled: boolean };
  };
  expect(payload.version).toBe(2);
  expect(payload.versions.length).toBeGreaterThan(0);
  expect(payload.settings).toBeTruthy();

  await card.getByRole('button', { name: '删除' }).click();
  await page.getByTestId('open-trash').click();
  await page.getByTestId('trash-delete').click();
  await page.getByRole('button', { name: '← 文档列表' }).click();
  await page.getByTestId('import-settings').check();
  await page.setInputFiles('#backup-import-input', filePath);
  await expect(page.locator('[data-testid^="document-"]')).toHaveCount(1);
  const restored = page.locator('[data-testid="document-未命名文档"]');
  await restored.click();
  await page.getByTestId('editor-history').click();
  await expect(page.getByTestId('version-item').filter({ hasText: '包含版本测试' })).toBeVisible();
});

test('shows an error instead of importing an invalid backup', async ({ page, }, testInfo) => {
  await page.goto('/');
  const badFile = testInfo.outputPath('broken.tgstudio');
  await fs.writeFile(badFile, '{"format":"trail-guardian-studio-document","version":1,"document":{"layers":"nope"}}');
  await page.setInputFiles('#backup-import-input', badFile);
  await expect(page.getByTestId('backup-message')).toContainText('未能导入');
  await expect(page.getByTestId('backup-message')).toContainText('图层列表');
  await expect(page.locator('[data-testid^="document-"]')).toHaveCount(0);
});
