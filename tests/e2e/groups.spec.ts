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
  await expect(page.getByTestId('layer-row-reference-a')).toBeVisible();
  await page.waitForTimeout(600);
}

async function addLayer(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: '+ 新建图层' }).click();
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

async function setRangeValue(locator: import('@playwright/test').Locator, value: number) {
  await locator.evaluate((element, next) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, String(next));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

test('creates a group, moves layers in batch and persists group state', async ({ page }) => {
  await importMine(page);
  await addLayer(page);
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(2);

  await page.getByRole('button', { name: '+ 组' }).click();
  await expect(page.getByTestId('layer-group-分组 1')).toBeVisible();

  await page.getByLabel('选择图层 reference-a').check();
  await page.getByLabel('选择图层 图层 2').check();
  await expect(page.getByTestId('batch-bar')).toBeVisible();
  await page.getByTestId('batch-group').selectOption({ label: '分组 1' });
  await expect(page.getByTestId('layer-group-分组 1')).toContainText('2');

  await setRangeValue(page.getByTestId('group-opacity-分组 1'), 40);
  await expect(page.getByTestId('layer-group-分组 1')).toContainText('40%');

  await page.getByTestId('layer-search').fill('reference');
  await expect(page.getByTestId('layer-row-reference-a')).toBeVisible();
  await expect(page.getByTestId('layer-row-图层 2')).toHaveCount(0);
  await page.getByTestId('layer-search').fill('');
  await expect(page.getByTestId('layer-row-图层 2')).toBeVisible();

  await page.getByLabel('折叠分组').click();
  await expect(page.getByTestId('layer-row-reference-a')).toHaveCount(0);
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.getByTestId('layer-group-分组 1')).toBeVisible();
  await expect(page.getByTestId('layer-row-reference-a')).toHaveCount(0);
  await page.getByLabel('展开分组').click();
  await expect(page.getByTestId('layer-row-reference-a')).toBeVisible();
  await expect(page.getByTestId('layer-group-分组 1')).toContainText('40%');

  await page.getByLabel('删除分组').click();
  await expect(page.getByTestId('group-delete-dialog')).toBeVisible();
  await expect(page.getByTestId('group-delete-members')).not.toBeChecked();
  await page.getByTestId('group-delete-confirm').click();
  await expect(page.getByTestId('layer-group-分组 1')).toHaveCount(0);
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(2);
  await expect(page.getByTestId('ungrouped-header')).toContainText('2');
});

test('group visibility and lock apply to member layers', async ({ page }) => {
  await importMine(page);
  await addLayer(page);
  await page.getByRole('button', { name: '+ 组' }).click();
  await page.getByLabel('选择图层 reference-a').check();
  await page.getByLabel('选择图层 图层 2').check();
  await page.getByTestId('batch-group').selectOption({ label: '分组 1' });

  await page.getByLabel('隐藏分组').click();
  const hiddenRowClass = await page
    .getByTestId('layer-row-reference-a')
    .evaluate((element) => element.className);
  expect(hiddenRowClass).toContain('opacity-50');

  const hiddenPoint = await pointOnMap(page, 30.2455, 120.1255);
  await page.mouse.click(hiddenPoint.x, hiddenPoint.y);
  await expect(page.getByText('已选 1 个点')).toHaveCount(0);

  await page.getByLabel('锁定分组').click();
  await page.getByTestId('layer-row-reference-a').click();
  await page.getByTestId('path-stats-0').click();
  await expect(page.getByText('已选 5 个点')).toBeVisible();
  await page.keyboard.press('Delete');
  await expect(page.getByText('该图层已锁定，解锁后才能编辑')).toBeVisible();
  await expect(page.getByTestId('layer-row-reference-a')).toContainText('9 点');
});

test('batch visibility, lock and delete are single undo steps', async ({ page }) => {
  await importMine(page);
  await addLayer(page);
  await addLayer(page);
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(3);

  await page.getByLabel('选择图层 reference-a').check();
  await page.getByLabel('选择图层 图层 3').check();
  await expect(page.getByTestId('batch-bar')).toBeVisible();

  await page.getByTestId('batch-bar').getByRole('button', { name: '隐藏', exact: true }).click();
  await expect(page.getByLabel('显示图层').first()).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.getByLabel('隐藏图层').first()).toBeVisible();

  await page.getByTestId('batch-bar').getByRole('button', { name: '锁定', exact: true }).click();
  await expect(page.getByLabel('解锁图层').first()).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.getByLabel('锁定图层').first()).toBeVisible();

  page.on('dialog', (dialog) => void dialog.accept());
  await page.getByTestId('batch-bar').getByRole('button', { name: '删除', exact: true }).click();
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(3);
});
