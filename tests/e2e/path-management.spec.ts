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
  await expect(page.getByTestId('import-dialog')).toBeVisible();
  await page.locator('input[name="import-identity"][value="mine"]').check({ force: true });
  await page.getByTestId('import-confirm').click();
  await expect(page.getByTestId('path-list')).toBeVisible();
  await expect(page.getByTestId('path-row-0')).toBeVisible();
  await expect(page.getByTestId('path-row-1')).toBeVisible();
  await page.waitForTimeout(700);
}

async function pointOnMap(page: import('@playwright/test').Page, lat: number, lng: number) {
  const box = await page.getByTestId('map-canvas').boundingBox();
  if (!box) throw new Error('map not found');
  const point = await page.evaluate(
    ([latitude, longitude]) => {
      const map = (window as unknown as { __tgMap?: { latLngToContainerPoint: (value: [number, number]) => { x: number; y: number } } }).__tgMap;
      if (!map) throw new Error('map missing');
      return map.latLngToContainerPoint([latitude, longitude]);
    },
    [lat, lng],
  );
  return { x: box.x + point.x, y: box.y + point.y };
}

test('renames, hides, locks and reorders paths and persists them', async ({ page }) => {
  await importMine(page);

  await page.getByTestId('path-name-0').fill('第 1 段');
  await page.getByTestId('path-name-0').press('Enter');
  await expect(page.getByTestId('path-name-0')).toHaveValue('第 1 段');

  await page.getByTestId('path-visible-1').click();
  await expect(page.getByTestId('path-visible-1')).toHaveAttribute('aria-label', '显示路径');

  await page.getByTestId('path-lock-0').click();
  await expect(page.getByTestId('path-lock-0')).toHaveAttribute('aria-label', '解锁路径');

  await page.getByTestId('path-down-0').click();
  await expect(page.getByTestId('path-name-1')).toHaveValue('第 1 段');
  await page.waitForTimeout(700);

  await page.reload();
  await expect(page.getByTestId('path-name-0')).toHaveValue('路径 2');
  await expect(page.getByTestId('path-name-1')).toHaveValue('第 1 段');
  await expect(page.getByTestId('path-visible-0')).toHaveAttribute('aria-label', '显示路径');
  await expect(page.getByTestId('path-lock-1')).toHaveAttribute('aria-label', '解锁路径');
});

test('locked paths reject deletion and hidden paths are not hit-testable', async ({ page }) => {
  await importMine(page);

  await page.getByTestId('path-lock-0').click();
  await page.getByTestId('path-stats-0').click();
  await expect(page.getByText('已选 5 个点')).toBeVisible();
  await page.keyboard.press('Delete');
  await expect(page.getByText('该路径已锁定，解锁后才能编辑')).toBeVisible();
  await expect(page.locator('[data-testid="layer-row-reference-a"]')).toContainText('9 点');

  await page.getByTestId('tool-insert').click();
  const betweenPoints = await pointOnMap(page, 30.24525, 120.12525);
  await page.mouse.click(betweenPoints.x, betweenPoints.y);
  await expect(page.getByText('该路径已锁定，解锁后才能加点')).toBeVisible();
  await expect(page.locator('[data-testid="layer-row-reference-a"]')).toContainText('9 点');

  await page.getByTestId('tool-select').click();
  const lockedVertex = await pointOnMap(page, 30.2455, 120.1255);
  await page.mouse.click(lockedVertex.x, lockedVertex.y);
  await expect(page.getByText('已选 1 个点')).toBeVisible();
  await expect(page.getByRole('button', { name: '分割成新图层' })).toBeDisabled();

  await page.getByTestId('path-visible-0').click();
  const hiddenPoint = await pointOnMap(page, 30.2455, 120.1255);
  await page.mouse.click(hiddenPoint.x, hiddenPoint.y);
  await expect(page.getByText('已选 5 个点')).toHaveCount(0);
  await expect(page.getByText('已选 1 个点')).toHaveCount(0);
});

test('splits an interior point and names the two paths', async ({ page }) => {
  await importMine(page);

  const interior = await pointOnMap(page, 30.2455, 120.1255);
  await page.mouse.click(interior.x, interior.y);
  await expect(page.getByText('已选 1 个点')).toBeVisible();
  await page.getByRole('button', { name: '分割成新图层' }).click();

  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(2);
  await expect(page.getByTestId('path-name-0')).toHaveValue('路径 1 B');
  await expect(page.getByTestId('path-name-1')).toHaveValue('路径 2');

  await page.locator('[data-testid="layer-row-reference-a"]').click();
  await expect(page.getByTestId('path-name-0')).toHaveValue('路径 1 A');
});
