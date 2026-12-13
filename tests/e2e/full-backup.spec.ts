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

test('exports all documents, imports them back and resolves conflicts', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await page.getByTestId('import-confirm').click();
  await page.getByRole('button', { name: '← 文档列表' }).click();
  await page.locator('[data-testid="document-未命名文档"]').hover();
  await page.locator('[data-testid="document-未命名文档"]').getByRole('button', { name: '复制' }).click();
  await expect(page.locator('[data-testid^="document-"]')).toHaveCount(2);

  await page.getByTestId('export-all-backup').click();
  await expect(page.getByTestId('full-backup-dialog')).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('full-backup-confirm').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.tgbackup$/);
  const filePath = await download.path();
  if (!filePath) throw new Error('download missing');
  const archive = unzipSync(await fs.readFile(filePath));
  const manifest = JSON.parse(strFromU8(archive['manifest.json'])) as {
    format: string;
    version: number;
    documentCount: number;
  };
  expect(manifest.format).toBe('trail-guardian-studio-backup');
  expect(manifest.version).toBe(2);
  expect(manifest.documentCount).toBe(2);
  expect(Object.keys(archive).filter((name) => name.startsWith('documents/'))).toHaveLength(2);

  for (let index = 0; index < 2; index += 1) {
    await page.locator('[data-testid^="document-"]').first().hover();
    await page.locator('[data-testid^="document-"]').first().getByRole('button', { name: '删除' }).click();
  }
  await page.getByTestId('open-trash').click();
  await page.getByTestId('trash-empty').click();
  await page.getByRole('button', { name: '← 文档列表' }).click();
  await expect(page.locator('[data-testid^="document-"]')).toHaveCount(0);

  await page.setInputFiles('#full-backup-import-input', filePath);
  await expect(page.getByTestId('full-backup-import-dialog')).toBeVisible();
  await expect(page.getByTestId('full-backup-document')).toHaveCount(2);
  await page.getByTestId('full-backup-import-confirm').click();
  await expect(page.getByTestId('backup-message')).toContainText('已导入 2 个文档');
  await expect(page.locator('[data-testid^="document-"]')).toHaveCount(2);

  await page.setInputFiles('#full-backup-import-input', filePath);
  await expect(page.getByTestId('full-backup-import-dialog')).toBeVisible();
  await page.getByTestId('full-backup-all-copy').click();
  await page.getByTestId('full-backup-import-confirm').click();
  await expect(page.locator('[data-testid^="document-"]')).toHaveCount(4);
  await expect(page.locator('[data-testid="document-未命名文档（导入）"]').first()).toBeVisible();
});

test('optionally restores map and pace settings from a full backup', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await page.getByTestId('import-confirm').click();

  await page.getByTestId('contour-opacity').evaluate((element) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, '30');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.getByRole('button', { name: '← 文档列表' }).click();

  await page.getByTestId('export-all-backup').click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('full-backup-confirm').click();
  const download = await downloadPromise;
  const filePath = await download.path();
  if (!filePath) throw new Error('download missing');

  await page.locator('[data-testid^="document-"]').first().hover();
  await page.locator('[data-testid^="document-"]').first().getByRole('button', { name: '删除' }).click();
  await page.getByTestId('open-trash').click();
  await page.getByTestId('trash-empty').click();
  await page.getByRole('button', { name: '← 文档列表' }).click();

  await page.setInputFiles('#full-backup-import-input', filePath);
  await expect(page.getByTestId('full-backup-import-dialog')).toBeVisible();
  await page.getByTestId('full-backup-import-settings').check();
  await page.getByTestId('full-backup-import-confirm').click();
  await page.locator('[data-testid^="document-"]').first().click();
  await expect(page.getByTestId('contour-opacity')).toHaveValue('30');
});
