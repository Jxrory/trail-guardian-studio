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

test('draws a track, manages POIs and deletes a range from the profile', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', (dialog) => dialog.accept());

  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.getByRole('button', { name: '+ 新建图层' }).click();

  await page.getByTestId('tool-draw').click();
  const dem = page.getByLabel('DEM 采样海拔');
  await dem.uncheck();
  const box = await page.getByTestId('map-canvas').boundingBox();
  if (!box) throw new Error('map not found');
  const start = { x: box.x + box.width * 0.45, y: box.y + box.height * 0.5 };
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(start.x + 80, start.y + 20);
  await page.mouse.click(start.x + 160, start.y - 10);
  await page.keyboard.press('Enter');

  const layerRow = page.locator('[data-testid^="layer-row-"]').first();
  await expect(layerRow).toContainText('3 点');
  await expect(page.getByTestId('profile-chart')).toBeVisible();

  await page.getByTestId('tool-poi').click();
  await page.mouse.click(start.x + 220, start.y + 30);
  await expect(page.getByTestId('poi-dialog')).toBeVisible();
  await page.getByTestId('poi-type-water').click();
  await page.locator('#poi-name').fill('测试水源');
  await page.getByTestId('poi-save').click();
  await expect(page.getByText('测试水源')).toBeVisible();

  await page.locator('button[title="编辑标注点"]').click();
  await expect(page.getByTestId('poi-dialog')).toBeVisible();
  await page.locator('#poi-name').fill('测试水源（已改）');
  await page.getByTestId('poi-save').click();
  await expect(page.getByText('测试水源（已改）')).toBeVisible();

  await page.locator('button[title="删除标注点"]').click();
  await expect(page.getByText('测试水源（已改）')).toHaveCount(0);

  const chart = page.getByTestId('profile-chart');
  const chartBox = await chart.boundingBox();
  if (!chartBox) throw new Error('profile not found');
  await page.mouse.move(chartBox.x + chartBox.width * 0.2, chartBox.y + chartBox.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(chartBox.x + chartBox.width * 0.55, chartBox.y + chartBox.height * 0.5, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByText(/已选 \d+ 点/)).toBeVisible();
  await page.keyboard.press('Delete');
  await expect(page.locator('[data-testid^="layer-row-"]').first()).not.toContainText('3 点');

  expect(errors).toEqual([]);
});
