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

async function importMine(page: import('@playwright/test').Page, fixture: string) {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', fixture);
  await page.locator('input[name="import-identity"][value="mine"]').check({ force: true });
  await page.getByTestId('import-confirm').click();
  await expect(page.getByTestId('path-row-0')).toBeVisible();
  await page.getByTestId('tool-connect').click();
  await page.getByLabel('DEM 采样海拔').uncheck();
  await expect(page.getByTestId('connect-hint')).toBeVisible();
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

test('connects two nearby paths and supports undo', async ({ page }) => {
  await importMine(page, 'tests/fixtures/near-gap.gpx');
  const first = await pointOnMap(page, 25.147, 102.871);
  await page.mouse.click(first.x, first.y);
  const second = await pointOnMap(page, 25.14709, 102.871);
  await page.mouse.click(second.x, second.y);
  await expect(page.getByTestId('connect-preview')).toBeVisible();
  await expect(page.getByTestId('connect-distance')).toContainText('m');
  await page.getByTestId('connect-confirm').click();
  await expect(page.locator('[data-testid^="layer-row-"]').first()).toContainText('1 条路径');
  await expect(page.locator('[data-testid^="layer-row-"]').first()).toContainText('6 点');
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-testid^="layer-row-"]').first()).toContainText('2 条路径');
});

test('previews long connections with a warning', async ({ page }) => {
  await importMine(page, 'tests/fixtures/connect-gap.gpx');
  const first = await pointOnMap(page, 30.001, 120);
  await page.mouse.click(first.x, first.y);
  const second = await pointOnMap(page, 30.004, 120);
  await page.mouse.click(second.x, second.y);
  await expect(page.getByTestId('connect-preview')).toBeVisible();
  await expect(page.getByTestId('connect-warning')).toContainText('较长直线连接');
  await expect(page.getByTestId('connect-confirm')).toContainText('仍要连接');
  await page.getByTestId('connect-confirm').click();
  await expect(page.locator('[data-testid^="layer-row-"]').first()).toContainText('1 条路径');
});

test('finds 500m gap candidates and previews them without changing the document on cancel', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/near-gap.gpx');
  await page.locator('input[name="import-identity"][value="mine"]').check({ force: true });
  await page.getByTestId('import-confirm').click();
  await expect(page.getByTestId('path-row-0')).toBeVisible();

  await page.getByRole('button', { name: '查找断点' }).click();
  await expect(page.getByTestId('gap-dialog')).toBeVisible();
  await expect(page.getByTestId('gap-row-0')).toContainText('m');
  await page.getByTestId('gap-preview-0').click();
  await expect(page.getByTestId('connect-preview')).toBeVisible();
  await page.getByTestId('connect-cancel').click();
  await expect(page.getByTestId('connect-preview')).toHaveCount(0);
  await expect(page.getByTestId('path-row-1')).toBeVisible();
});

test('rejects connections beyond 5 km', async ({ page }) => {
  await importMine(page, 'tests/fixtures/connect-far.gpx');
  const first = await pointOnMap(page, 30.001, 120);
  await page.mouse.click(first.x, first.y);
  const second = await pointOnMap(page, 30.06, 120);
  await page.mouse.click(second.x, second.y);
  await expect(page.getByText(/超过 5 km/)).toBeVisible();
  await expect(page.getByTestId('connect-preview')).toHaveCount(0);
});

test('closes one path into a loop', async ({ page }) => {
  await importMine(page, 'tests/fixtures/connect-gap.gpx');
  const start = await pointOnMap(page, 30, 120);
  await page.mouse.click(start.x, start.y);
  const end = await pointOnMap(page, 30.001, 120);
  await page.mouse.click(end.x, end.y);
  await expect(page.getByTestId('connect-preview')).toBeVisible();
  await expect(page.getByTestId('connect-distance')).toContainText('将形成闭合环');
  await page.getByTestId('connect-confirm').click();
  await expect(page.getByText('已闭合成环')).toBeVisible();
  await expect(page.locator('[data-testid^="layer-row-"]').first()).toContainText('2 条路径');
});

test('refuses to connect a locked path', async ({ page }) => {
  await importMine(page, 'tests/fixtures/connect-gap.gpx');
  await page.getByTestId('path-lock-0').click();
  const end = await pointOnMap(page, 30.001, 120);
  await page.mouse.click(end.x, end.y);
  await expect(page.getByText('该路径或图层已锁定，解锁后才能连接')).toBeVisible();
  await expect(page.getByTestId('connect-preview')).toHaveCount(0);
});
