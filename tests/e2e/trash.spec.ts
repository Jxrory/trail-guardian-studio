import { expect, test } from '@playwright/test';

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
  await expect(page.getByTestId('layer-row-reference-a')).toBeVisible();
  await page.waitForTimeout(600);
}

test('moves a document to trash, restores it with history, then deletes permanently', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await importMine(page);

  await page.getByTestId('editor-history').click();
  await page.getByTestId('version-note').fill('回收站前备份');
  await page.getByTestId('version-save').click();
  await expect(page.getByTestId('version-item').filter({ hasText: '回收站前备份' })).toBeVisible();
  await page.getByLabel('关闭历史版本').click();
  await page.getByRole('button', { name: '← 文档列表' }).click();

  const card = page.locator('[data-testid="document-未命名文档"]');
  await card.hover();
  await card.getByRole('button', { name: '删除' }).click();
  await expect(page.locator('[data-testid^="document-"]')).toHaveCount(0);

  await page.getByTestId('open-trash').click();
  await expect(page.getByTestId('trash-view')).toBeVisible();
  await expect(page.getByTestId('trash-item-未命名文档')).toBeVisible();
  await expect(page.getByTestId('trash-count')).toContainText('1');

  await page.getByTestId('trash-restore').click();
  await expect(page.getByTestId('trash-item-未命名文档')).toHaveCount(0);
  await page.getByRole('button', { name: '← 文档列表' }).click();
  await expect(card).toBeVisible();

  await card.click();
  await page.getByTestId('editor-history').click();
  await expect(page.getByTestId('version-item').filter({ hasText: '回收站前备份' })).toBeVisible();
  await page.getByLabel('关闭历史版本').click();
  await page.getByRole('button', { name: '← 文档列表' }).click();

  await card.hover();
  await card.getByRole('button', { name: '删除' }).click();
  await page.getByTestId('open-trash').click();
  await expect(page.getByTestId('trash-item-未命名文档')).toBeVisible();
  await page.getByTestId('trash-delete').click();
  await expect(page.getByTestId('trash-item-未命名文档')).toHaveCount(0);
  await expect(page.getByTestId('trash-count')).toContainText('0');
});
