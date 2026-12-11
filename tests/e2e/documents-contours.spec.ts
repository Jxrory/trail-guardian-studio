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

test('persists a document, restores it after reload and manages the document list', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await page.getByTestId('import-confirm').click();
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(1);

  await page.waitForTimeout(900);
  await page.reload();
  await expect(page.locator('[data-testid="layer-row-reference-a"]')).toBeVisible();

  await page.getByRole('button', { name: '← 文档列表' }).click();
  await expect(page.getByText('规划文档')).toBeVisible();
  const card = page.locator('[data-testid^="document-"]').first();
  await expect(card).toBeVisible();

  page.once('dialog', (dialog) => dialog.accept('改名后的文档'));
  await card.getByRole('button', { name: '重命名' }).click();
  await expect(page.getByText('改名后的文档')).toBeVisible();

  await card.getByRole('button', { name: '复制' }).click();
  await expect(page.locator('[data-testid^="document-"]')).toHaveCount(2);

  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('[data-testid^="document-"]').first().getByRole('button', { name: '删除' }).click();
  await expect(page.locator('[data-testid^="document-"]')).toHaveCount(1);
});

test('toggles contours and adjusts opacity', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  const panel = page.getByTestId('settings-panel');
  const contours = panel.getByTestId('toggle-contours');
  const opacity = panel.getByTestId('contour-opacity');
  await expect(contours).toHaveAttribute('aria-checked', 'true');
  await contours.click();
  await expect(contours).toHaveAttribute('aria-checked', 'false');
  await expect(opacity).toBeDisabled();
  await contours.click();
  await expect(opacity).toBeEnabled();
  await opacity.fill('40');
  await expect(page.getByText('40%')).toBeVisible();
});

test('renders contours as a full-resolution screen-space overlay', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  const panel = page.getByTestId('settings-panel');
  if ((await panel.getByTestId('toggle-satellite').getAttribute('aria-checked')) === 'true') {
    await panel.getByTestId('toggle-satellite').click();
  }
  if ((await panel.getByTestId('toggle-labels').getAttribute('aria-checked')) === 'true') {
    await panel.getByTestId('toggle-labels').click();
  }

  const overlay = page.locator('img.contour-overlay');
  await expect(overlay).toBeVisible();
  await expect
    .poll(async () => overlay.evaluate((image) => (image as HTMLImageElement).naturalWidth), { timeout: 20_000 })
    .toBeGreaterThan(200);

  for (let index = 0; index < 5; index += 1) {
    await page.locator('.leaflet-control-zoom-in').click();
    await page.waitForTimeout(350);
  }
  await expect(page.getByText(/缩放 18\.0/)).toBeVisible();
  await expect
    .poll(
      async () =>
        overlay.evaluate((image) => {
          const img = image as HTMLImageElement;
          return img.naturalWidth >= img.clientWidth && img.naturalWidth > 200;
        }),
      { timeout: 20_000 },
    )
    .toBe(true);
});
