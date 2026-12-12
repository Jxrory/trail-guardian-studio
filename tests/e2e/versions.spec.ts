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

async function importReference(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await expect(page.getByTestId('import-dialog')).toBeVisible();
  await page.getByTestId('import-confirm').click();
  await expect(page.getByTestId('layer-row-reference-a')).toBeVisible();
  await page.waitForTimeout(700);
}

test('saves a manual version and restores it with a safety snapshot', async ({ page }) => {
  await importReference(page);

  await page.getByTestId('editor-history').click();
  await expect(page.getByTestId('version-dialog')).toBeVisible();
  await page.getByTestId('version-note').fill('出发前计划');
  await page.getByTestId('version-save').click();
  await expect(page.getByTestId('version-message')).toContainText('已保存当前版本');
  const manual = page.getByTestId('version-item').filter({ hasText: '出发前计划' });
  await expect(manual).toBeVisible();
  await page.getByLabel('关闭历史版本').click();

  const nameInput = page.locator('header input').first();
  await nameInput.fill('改乱后的名字');
  await nameInput.press('Enter');
  await expect(nameInput).toHaveValue('改乱后的名字');
  await page.waitForTimeout(700);

  await page.getByTestId('editor-history').click();
  page.on('dialog', (dialog) => void dialog.accept());
  await manual.getByTestId('version-restore').click();
  await expect(page.getByTestId('version-message')).toContainText('已恢复');
  await expect(nameInput).toHaveValue('未命名文档');
  await expect(
    page.getByTestId('version-item').filter({ hasText: '恢复前自动备份' }),
  ).toBeVisible();
  await page.getByLabel('关闭历史版本').click();
  await expect(page.getByTestId('layer-row-reference-a')).toBeVisible();
});

test('auto snapshot keeps the pre-edit state and can be exported alone', async ({ page }) => {
  await importReference(page);

  const nameInput = page.locator('header input').first();
  await nameInput.fill('改名触发自动快照');
  await nameInput.press('Enter');
  await page.waitForTimeout(700);

  await page.getByTestId('editor-history').click();
  const auto = page.getByTestId('version-item').filter({ hasText: '自动' }).first();
  await expect(auto).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await auto.getByRole('button', { name: '导出备份' }).click();
  const download = await downloadPromise;
  const filePath = await download.path();
  if (!filePath) throw new Error('download missing');
  const payload = JSON.parse(await fs.readFile(filePath, 'utf8')) as {
    format: string;
    version: number;
    document: { name: string; layers: unknown[] };
  };
  expect(payload.format).toBe('trail-guardian-studio-document');
  expect(payload.version).toBe(1);
  expect(payload.document.name).toBe('未命名文档');
  expect(payload.document.layers).toHaveLength(1);
});
