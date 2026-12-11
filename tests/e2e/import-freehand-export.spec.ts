import { expect, test } from '@playwright/test';
import fs from 'node:fs/promises';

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

test('imports split layers with waypoints on the first layer', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await expect(page.getByTestId('import-dialog')).toBeVisible();
  await page.locator('input[name="import-identity"][value="mine"]').check({ force: true });
  await page.getByTestId('import-split').click();
  await page.getByTestId('import-confirm').click();

  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(2);
  await expect(page.locator('[data-testid="layer-row-上午"]')).toBeVisible();
  await expect(page.locator('[data-testid="layer-row-下午"]')).toBeVisible();
  await page.locator('[data-testid="layer-row-上午"]').click();
  await expect(page.getByText('山脊水源')).toBeVisible();
  await page.locator('[data-testid="layer-row-下午"]').click();
  await expect(page.getByText('该图层还没有标注点')).toBeVisible();
});

test('draws with freehand and appends to the active track', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.getByRole('button', { name: '+ 新建图层' }).click();

  await page.getByTestId('tool-draw').click();
  await page.getByLabel('DEM 采样海拔').uncheck();
  const box = await page.getByTestId('map-canvas').boundingBox();
  if (!box) throw new Error('map missing');
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.5);
  await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.52);
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid^="layer-row-"]').first()).toContainText('2 点');

  await page.getByTestId('tool-freehand').click();
  await page.getByTestId('draw-target').selectOption('current');
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.52);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.52, box.y + box.height * 0.56, { steps: 20 });
  await page.mouse.up();
  await expect(page.locator('[data-testid^="layer-row-"]').first()).not.toContainText('2 点');
  await expect(page.locator('[data-testid^="layer-row-"]').first()).toContainText('1 条路径');
  const text = await page.locator('[data-testid^="layer-row-"]').first().innerText();
  const points = Number(text.match(/(\d+) 点/)?.[1] ?? 0);
  expect(points).toBeGreaterThan(2);

  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-testid^="layer-row-"]').first()).toContainText('2 点');
});

test('continues from an open end, starts a disconnected segment, and resolves anchor ties', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await expect(page.getByTestId('import-dialog')).toBeVisible();
  await page.locator('input[name="import-identity"][value="mine"]').check({ force: true });
  await page.getByTestId('import-confirm').click();
  const row = page.locator('[data-testid="layer-row-reference-a"]');
  await expect(row).toContainText('9 点 · 2 条路径');

  await page.getByTestId('tool-draw').click();
  await page.getByLabel('DEM 采样海拔').uncheck();
  await page.getByTestId('draw-target').selectOption('current');

  // Continue from the unique start of the first segment.
  const start = await pointOnMap(page, 30.245, 120.125);
  await page.mouse.click(start.x, start.y);
  const extension = await pointOnMap(page, 30.2445, 120.1245);
  await page.mouse.click(extension.x, extension.y);
  await page.keyboard.press('Enter');
  await expect(row).toContainText('10 点 · 2 条路径');

  // No open end under the first click: add a disconnected segment in the same layer.
  const box = await page.getByTestId('map-canvas').boundingBox();
  if (!box) throw new Error('map missing');
  await page.mouse.click(box.x + box.width * 0.22, box.y + box.height * 0.22);
  await page.mouse.click(box.x + box.width * 0.27, box.y + box.height * 0.25);
  await page.keyboard.press('Enter');
  await expect(row).toContainText('12 点 · 3 条路径');

  // Two segments share one endpoint: clicking there must ask which anchor to use.
  const shared = await pointOnMap(page, 30.247, 120.127);
  await page.mouse.click(shared.x, shared.y);
  const picker = page.getByTestId('anchor-picker');
  await expect(picker).toBeVisible();
  await expect(picker.getByRole('button', { name: /路径 1 · 尾部/ })).toBeVisible();
  await expect(picker.getByRole('button', { name: /路径 2 · 头部/ })).toBeVisible();
  await picker.getByRole('button', { name: /路径 1 · 尾部/ }).click();
  const afterShared = await pointOnMap(page, 30.2475, 120.126);
  await page.mouse.click(afterShared.x, afterShared.y);
  await page.keyboard.press('Enter');
  await expect(row).toContainText('13 点 · 3 条路径');
});

test('assigns distinct colors to paths and persists manual color edits', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await page.locator('input[name="import-identity"][value="mine"]').check({ force: true });
  await page.getByTestId('import-confirm').click();

  await expect(page.getByTestId('path-colors')).toBeVisible();
  const colors = page.locator('[data-testid^="path-color-"]');
  await expect(colors).toHaveCount(2);
  const initial = await colors.evaluateAll((inputs) =>
    inputs.map((input) => (input as HTMLInputElement).value),
  );
  expect(initial[0]).not.toBe(initial[1]);

  await page.getByTestId('path-color-1').fill('#0000ff');
  await expect(page.getByTestId('path-color-1')).toHaveValue('#0000ff');
  await page.waitForTimeout(800);

  await page.reload();
  await expect(page.getByTestId('path-colors')).toBeVisible();
  await expect(page.getByTestId('path-color-1')).toHaveValue('#0000ff');
});

test('checks paths and merges endpoint-touching paths', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await page.locator('input[name="import-identity"][value="mine"]').check({ force: true });
  await page.getByTestId('import-confirm').click();
  const row = page.locator('[data-testid="layer-row-reference-a"]');
  await expect(row).toContainText('9 点 · 2 条路径');

  await page.getByRole('button', { name: '检查路径' }).click();
  const result = page.getByTestId('path-check-result');
  await expect(result).toContainText('存在 2 条路径');
  await expect(result).toContainText('游离点 0');
  await expect(result).toContainText('独立路径 0');

  await page.getByRole('button', { name: '合并相接路径' }).click();
  await expect(row).toContainText('8 点 · 1 条路径');
  await page.getByRole('button', { name: '检查路径' }).click();
  await expect(page.getByTestId('path-check-result')).toContainText('路径完整：只有一条路径');
});

test('detects overlapping copied paths and merges them by trimming shared points', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/overlap-copy.gpx');
  await page.locator('input[name="import-identity"][value="mine"]').check({ force: true });
  await page.getByTestId('import-confirm').click();
  const row = page.locator('[data-testid="layer-row-overlap-copy"]');
  await expect(row).toContainText('17 点 · 2 条路径');

  await page.getByRole('button', { name: '检查路径' }).click();
  await expect(page.getByTestId('path-check-result')).toContainText('重合路径 1 处');

  await page.getByRole('button', { name: '合并相接路径' }).click();
  await expect(row).toContainText('12 点 · 1 条路径');
});

test('detects nearby endpoint gaps and merges them after confirmation', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/near-gap.gpx');
  await page.locator('input[name="import-identity"][value="mine"]').check({ force: true });
  await page.getByTestId('import-confirm').click();
  const row = page.locator('[data-testid="layer-row-near-gap"]');
  await expect(row).toContainText('6 点 · 2 条路径');

  await page.getByRole('button', { name: '检查路径' }).click();
  await expect(page.getByTestId('path-check-result')).toContainText('相近端点 1 处');

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: '合并相接路径' }).click();
  await expect(row).toContainText('6 点 · 1 条路径');
  await page.getByRole('button', { name: '检查路径' }).click();
  await expect(page.getByTestId('path-check-result')).toContainText('路径完整：只有一条路径');
});

test('exports merged multi-track files, ZIP files and waypoints', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await page.getByTestId('import-confirm').click();
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(1);

  await page.locator('[data-testid="layer-row-reference-a"]').getByRole('button', { name: '复制图层' }).click();
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(2);

  await page.getByRole('button', { name: '导出', exact: true }).click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-layer-reference-a').click();
  await expect(page.getByText(/Android 导入时会把所有 trkpt/)).toBeVisible();

  const mergedDownload = page.waitForEvent('download');
  await page.getByTestId('export-download').click();
  await expect(page.getByTestId('export-path-warning')).toBeVisible();
  await page.getByTestId('export-download').click();
  const merged = await mergedDownload;
  const mergedFile = await merged.path();
  if (!mergedFile) throw new Error('no merged download');
  const mergedContent = await fs.readFile(mergedFile, 'utf8');
  expect((mergedContent.match(/<trk>/g) ?? []).length).toBe(2);

  await page.getByTestId('export-mode-zip').click();
  const zipDownload = page.waitForEvent('download');
  await page.getByTestId('export-download').click();
  await page.getByTestId('export-download').click();
  const zip = await zipDownload;
  expect(zip.suggestedFilename()).toMatch(/\.zip$/);
  const zipFile = await zip.path();
  if (!zipFile) throw new Error('no zip download');
  const bytes = await fs.readFile(zipFile);
  expect(bytes.subarray(0, 2).toString()).toBe('PK');

  await page.getByTestId('export-layer-reference-a 副本').click();
  await page.getByTestId('export-mode-single').click();
  const singleDownload = page.waitForEvent('download');
  await page.getByTestId('export-download').click();
  await page.getByTestId('export-download').click();
  const single = await singleDownload;
  const singleFile = await single.path();
  if (!singleFile) throw new Error('no single download');
  const singleContent = await fs.readFile(singleFile, 'utf8');
  expect(singleContent).toContain('<wpt');
});
