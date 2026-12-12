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

test('creates, renames, assigns, reorders and deletes itinerary legs', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await page.locator('input[name="import-identity"][value="mine"]').check({ force: true });
  await page.getByTestId('import-confirm').click();
  await expect(page.getByTestId('path-row-0')).toBeVisible();

  await page.getByTestId('add-leg').click();
  const firstLeg = page.getByTestId('leg-row-行程段 1');
  await expect(firstLeg).toBeVisible();

  await page.getByTestId('path-leg-0').selectOption({ label: '行程段 1' });
  await expect(firstLeg).toContainText('1 条');
  await expect(page.getByTestId('unassigned-paths')).toContainText('1');

  await firstLeg.getByTestId('leg-name').dblclick();
  await page.getByTestId('leg-name-input').fill('第 1 天');
  await page.getByTestId('leg-name-input').press('Enter');
  await expect(page.getByTestId('leg-row-第 1 天')).toBeVisible();
  const legValue = await page
    .getByTestId('path-leg-0')
    .locator('option', { hasText: '第 1 天' })
    .getAttribute('value');
  expect(legValue).toBeTruthy();
  await expect(page.getByTestId('path-leg-0')).toHaveValue(legValue!);

  await page.getByTestId('add-leg').click();
  await expect(page.getByTestId('leg-row-行程段 2')).toBeVisible();
  await page.getByTestId('path-leg-1').selectOption({ label: '行程段 2' });
  await expect(page.getByTestId('unassigned-paths')).toHaveCount(0);

  await page.getByTestId('leg-row-行程段 2').getByLabel('行程段上移').click();
  const legRows = page.getByTestId('path-list').locator('[data-testid^="leg-row-"]');
  await expect(legRows.first()).toContainText('行程段 2');

  page.on('dialog', (dialog) => void dialog.accept());
  await page.getByTestId('leg-row-行程段 2').getByLabel('删除行程段').click();
  await expect(page.getByTestId('leg-row-行程段 2')).toHaveCount(0);
  await expect(page.getByTestId('path-leg-1')).toHaveValue('');
  await expect(page.getByTestId('path-row-1')).toBeVisible();
  await expect(page.getByTestId('unassigned-paths')).toContainText('1');

  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.getByTestId('leg-row-第 1 天')).toBeVisible();
  const legValueAfter = await page
    .getByTestId('path-leg-0')
    .locator('option', { hasText: '第 1 天' })
    .getAttribute('value');
  expect(legValueAfter).toBeTruthy();
  await expect(page.getByTestId('path-leg-0')).toHaveValue(legValueAfter!);
  await expect(page.getByTestId('path-leg-1')).toHaveValue('');
});
