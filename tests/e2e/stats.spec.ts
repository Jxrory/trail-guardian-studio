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

async function importTrack(page: import('@playwright/test').Page, mine: boolean) {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await expect(page.getByTestId('import-dialog')).toBeVisible();
  if (mine) await page.locator('input[name="import-identity"][value="mine"]').check({ force: true });
  await page.getByTestId('import-confirm').click();
  await expect(page.getByTestId('layer-row-reference-a')).toBeVisible();
  await expect(page.getByTestId('plan-summary')).toBeVisible();
  await page.waitForTimeout(600);
}

test('shows path, leg, group, selection and plan stats and updates pace', async ({ page }) => {
  await importTrack(page, true);

  await expect(page.getByTestId('plan-distance')).toContainText('km');
  await expect(page.getByTestId('plan-ascent')).toContainText('m');
  await expect(page.getByTestId('plan-descent')).toContainText('m');
  await expect(page.getByTestId('plan-time')).toContainText(':');
  await expect(page.getByTestId('path-stats-0')).toContainText('≈');
  await expect(page.getByTestId('layer-stats')).toContainText('km');

  await page.getByTestId('add-leg').click();
  await page.getByTestId('path-leg-0').selectOption({ label: '行程段 1' });
  await expect(page.getByTestId('leg-row-行程段 1')).toContainText('km');
  await expect(page.getByTestId('leg-row-行程段 1')).toContainText('≈');

  await page.getByRole('button', { name: '+ 新建图层' }).click();
  await page.getByRole('button', { name: '+ 组' }).click();
  await page.getByLabel('选择图层 reference-a').check();
  await page.getByLabel('选择图层 图层 2').check();
  await page.getByTestId('batch-group').selectOption({ label: '分组 1' });
  await expect(page.getByTestId('group-stats-分组 1')).toContainText('km');
  await expect(page.getByTestId('group-stats-分组 1')).toContainText('≈');

  await page.getByTestId('layer-row-reference-a').click();
  await expect(page.getByTestId('path-stats-0')).toBeVisible();
  await page.getByTestId('path-stats-0').click();
  await expect(page.getByText(/已选 5 个点/)).toContainText('km');
  await expect(page.getByText(/已选 5 个点/)).toContainText('≈');

  const before = await page.getByTestId('plan-time').innerText();
  await page.getByTestId('pace-settings').click();
  await expect(page.getByTestId('pace-dialog')).toBeVisible();
  await page.getByTestId('pace-speed').fill('2');
  await page.getByTestId('pace-rest').fill('30');
  await page.getByTestId('pace-save').click();
  await expect(page.getByTestId('pace-dialog')).toHaveCount(0);
  const after = await page.getByTestId('plan-time').innerText();
  expect(after).not.toBe(before);
  await expect(page.getByTestId('plan-summary')).toContainText('2 km/h');
  await expect(page.getByTestId('plan-summary')).toContainText('休息 30 分钟');
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.getByTestId('plan-summary')).toContainText('2 km/h');
  await expect(page.getByTestId('plan-time')).toHaveText(after);
});

test('plan totals exclude locked reference layers until requested', async ({ page }) => {
  await importTrack(page, false);
  await expect(page.getByTestId('layer-row-reference-a')).toContainText('已锁定');
  await expect(page.getByTestId('plan-distance')).toHaveText('0.00 km');

  await page.getByTestId('include-locked-stats').check();
  await expect(page.getByTestId('plan-distance')).not.toHaveText('0.00 km');
  await expect(page.getByTestId('plan-ascent')).not.toHaveText('0 m');

  await page.getByTestId('include-locked-stats').uncheck();
  await expect(page.getByTestId('plan-distance')).toHaveText('0.00 km');
});

test('missing elevation falls back to distance-only estimate', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.getByRole('button', { name: '+ 新建图层' }).click();
  await page.getByTestId('tool-draw').click();
  await page.getByLabel('DEM 采样海拔').uncheck();
  const box = await page.getByTestId('map-canvas').boundingBox();
  if (!box) throw new Error('map missing');
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.5);
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.55);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('plan-distance')).toContainText('km');
  await expect(page.getByTestId('plan-ascent')).toHaveText('—');
  await expect(page.getByTestId('plan-descent')).toHaveText('—');
  await expect(page.getByTestId('plan-time')).toContainText(':');
  await expect(page.getByTestId('plan-summary')).toContainText('海拔数据不足');
});
