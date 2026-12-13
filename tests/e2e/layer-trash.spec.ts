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
  await page.waitForTimeout(500);
}

test('layer deletion enters trash, undo removes the trash entry and redo restores it', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await importMine(page);

  await page.locator('[data-testid="layer-row-reference-a"]').getByRole('button', { name: '删除图层' }).click();
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('layer-row-reference-a')).toBeVisible();
  await page.waitForTimeout(500);
  await page.keyboard.press('Control+Shift+z');
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(0);
  await page.waitForTimeout(500);

  await page.getByRole('button', { name: '← 文档列表' }).click();
  await page.getByTestId('open-trash').click();
  await expect(page.getByTestId('trash-count')).toContainText('1');
  await expect(page.getByTestId('trash-item-reference-a')).toBeVisible();
});

test('restores a layer to its original document', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await importMine(page);
  await page.locator('[data-testid="layer-row-reference-a"]').getByRole('button', { name: '删除图层' }).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: '← 文档列表' }).click();
  await page.getByTestId('open-trash').click();
  await expect(page.getByTestId('trash-item-reference-a')).toBeVisible();
  await page.getByTestId('trash-restore').click();
  await expect(page.getByTestId('trash-item-reference-a')).toHaveCount(0);
  await page.getByRole('button', { name: '← 文档列表' }).click();
  await page.locator('[data-testid="document-未命名文档"]').click();
  await expect(page.getByTestId('layer-row-reference-a')).toContainText('9 点');
});

test('deleting a group can move its members to trash', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await importMine(page);
  await page.getByRole('button', { name: '+ 新建图层' }).click();
  await page.getByRole('button', { name: '+ 组' }).click();
  await page.getByLabel('选择图层 reference-a').check();
  await page.getByLabel('选择图层 图层 2').check();
  await page.getByTestId('batch-group').selectOption({ label: '分组 1' });
  await page.getByLabel('删除分组').click();
  await page.getByTestId('group-delete-members').check();
  await page.getByTestId('group-delete-confirm').click();
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(0);
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: '← 文档列表' }).click();
  await page.getByTestId('open-trash').click();
  await expect(page.getByTestId('trash-count')).toContainText('2');
});

test('layer restore is disabled while its parent document is in trash', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await importMine(page);
  await page.locator('[data-testid="layer-row-reference-a"]').getByRole('button', { name: '删除图层' }).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: '← 文档列表' }).click();
  await page.locator('[data-testid="document-未命名文档"]').hover();
  await page.locator('[data-testid="document-未命名文档"]').getByRole('button', { name: '删除' }).click();
  await page.getByTestId('open-trash').click();
  await expect(
    page.getByTestId('trash-item-reference-a').getByTestId('trash-restore'),
  ).toBeDisabled();
  await page.getByTestId('trash-item-未命名文档').getByTestId('trash-restore').click();
  await expect(
    page.getByTestId('trash-item-reference-a').getByTestId('trash-restore'),
  ).toBeEnabled();
});
