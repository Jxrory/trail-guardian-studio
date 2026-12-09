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
  await page.route('**/elevation-tiles-prod/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG }),
  );
});

test('opens a document, shows the satellite map and persists map layers', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await expect(page.getByTestId('map-canvas')).toBeVisible();
  await expect(page.getByText(/缩放 13\.0/)).toBeVisible();

  const background = await page
    .locator('.leaflet-container')
    .evaluate((element) => getComputedStyle(element).backgroundColor);
  expect(background).toBe('rgb(15, 23, 42)');

  const panel = page.getByTestId('settings-panel');
  const satellite = panel.getByTestId('toggle-satellite');
  const labels = panel.getByTestId('toggle-labels');
  await expect(satellite).toHaveAttribute('aria-checked', 'true');
  await expect(labels).toHaveAttribute('aria-checked', 'true');

  await satellite.click();
  await expect(satellite).toHaveAttribute('aria-checked', 'false');
  await labels.click();
  await expect(labels).toHaveAttribute('aria-checked', 'false');

  const map = page.getByTestId('map-canvas');
  await map.hover({ position: { x: 400, y: 300 } });
  await expect(page.getByTestId('cursor-coords')).not.toHaveText('—, —');

  await page.locator('.leaflet-control-zoom-in').click();
  await expect(page.getByText(/缩放 14\.0/)).toBeVisible();

  await page.waitForTimeout(900);
  await page.reload();
  await expect(page.getByTestId('map-canvas')).toBeVisible();
  await expect(page.getByTestId('settings-panel').getByTestId('toggle-satellite')).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await expect(page.getByText(/缩放 14\.0/)).toBeVisible();

  expect(errors.filter((message) => !message.includes('Failed to load resource'))).toEqual([]);
});
