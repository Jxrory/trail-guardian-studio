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

async function createTwoPointLayer(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.getByRole('button', { name: '+ 新建图层' }).click();
  await page.getByTestId('tool-draw').click();
  await page.getByLabel('DEM 采样海拔').uncheck();
  const box = await page.getByTestId('map-canvas').boundingBox();
  if (!box) throw new Error('map missing');
  const start = { x: box.x + box.width * 0.4, y: box.y + box.height * 0.5 };
  const end = { x: box.x + box.width * 0.45, y: box.y + box.height * 0.55 };
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  await page.keyboard.press('Enter');
  const row = page.locator('[data-testid^="layer-row-"]').first();
  await expect(row).toContainText('2 点');
  return {
    row,
    start,
    mid: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
  };
}

async function pointCount(row: import('@playwright/test').Locator) {
  const text = await row.innerText();
  return Number(text.match(/(\d+) 点/)?.[1] ?? 0);
}

test('inserts a point on a segment with the 加点 tool and drags it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { row, mid } = await createTwoPointLayer(page);

  await page.getByTestId('tool-insert').click();
  await expect(page.getByTestId('insert-hint')).toBeVisible();

  await page.mouse.move(mid.x, mid.y);
  await page.mouse.click(mid.x, mid.y);
  await expect(row).toContainText('3 点');
  await expect(page.getByText('已选 1 个点')).toBeVisible();

  await page.mouse.move(mid.x, mid.y);
  await page.mouse.down();
  await page.mouse.move(mid.x + 60, mid.y + 50, { steps: 10 });
  await page.mouse.up();
  await expect(row).toContainText('3 点');
  expect(await pointCount(row)).toBe(3);

  await page.keyboard.press('Control+z');
  await expect(row).toContainText('3 点');
  await page.keyboard.press('Control+z');
  await expect(row).toContainText('2 点');
  expect(errors).toEqual([]);
});

test('subdivides long segments from the layer details dialog', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { row } = await createTwoPointLayer(page);

  await page.getByRole('button', { name: '细分长线段…' }).click();
  await expect(page.getByTestId('subdivide-dialog')).toBeVisible();
  await page.getByTestId('subdivide-confirm').click();
  await expect(page.getByTestId('subdivide-dialog')).toHaveCount(0);
  const count = await pointCount(row);
  expect(count).toBeGreaterThan(2);

  await page.keyboard.press('Control+z');
  await expect(row).toContainText('2 点');
  expect(errors).toEqual([]);
});
