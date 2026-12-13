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

test('second tab is read-only and can take over editing', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await page.locator('input[name="import-identity"][value="mine"]').check({ force: true });
  await page.getByTestId('import-confirm').click();
  await expect(page.getByTestId('layer-row-reference-a')).toBeVisible();
  await expect(page.getByTestId('readonly-banner')).toHaveCount(0);

  const second = await context.newPage();
  second.on('pageerror', (error) => errors.push(error.message));
  await second.goto('/');
  await expect(second.getByTestId('readonly-banner')).toBeVisible();
  await expect(second.locator('header input').first()).toBeDisabled();
  await expect(second.getByRole('button', { name: '保存' })).toBeDisabled();
  await second.getByRole('button', { name: '导出', exact: true }).click();
  await expect(second.getByTestId('export-dialog')).toBeVisible();
  await second.getByLabel('关闭导出').click();

  const firstInput = page.locator('header input').first();
  await firstInput.fill('写者修改');
  await firstInput.press('Enter');
  await page.waitForTimeout(700);

  await second.getByTestId('takeover-editing').click();
  await expect(second.getByTestId('readonly-banner')).toHaveCount(0);
  await expect(second.locator('header input').first()).toHaveValue('写者修改');
  await expect(page.getByTestId('readonly-banner')).toBeVisible();

  const secondInput = second.locator('header input').first();
  await secondInput.fill('接管后修改');
  await secondInput.press('Enter');
  await second.waitForTimeout(700);
  await expect(page.locator('header input').first()).toHaveValue('写者修改');

  await second.close();
  await page.getByTestId('takeover-editing').click();
  await expect(page.getByTestId('readonly-banner')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('different documents can be edited in different tabs', async ({ page, context }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  const second = await context.newPage();
  await second.goto('/');
  await expect(second.getByTestId('readonly-banner')).toBeVisible();

  await second.getByRole('button', { name: '← 文档列表' }).click();
  await second.getByRole('button', { name: '+ 新建文档' }).click();
  await expect(second.getByTestId('readonly-banner')).toHaveCount(0);
  await expect(page.getByTestId('readonly-banner')).toHaveCount(0);
});
