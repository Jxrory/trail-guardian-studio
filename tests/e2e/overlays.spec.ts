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

test('dialogs stay above Leaflet panes and the floating toolbar', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await expect(page.getByTestId('import-dialog')).toBeVisible();

  // Give Leaflet time to mount its tile, overlay and marker panes. Their
  // z-index values must not escape the map and cover the dialog.
  await page.waitForTimeout(800);

  const result = await page.evaluate(() => {
    const dialog = document.querySelector('[data-testid="import-dialog"]');
    const toolbar = document.querySelector('[data-testid="tool-draw"]');
    if (!dialog || !toolbar) return { covered: false, inside: false };
    const rect = toolbar.getBoundingClientRect();
    const top = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return {
      covered: top?.closest('[data-testid="tool-draw"]') !== null,
      inside: top ? dialog.contains(top) : false,
    };
  });

  expect(result.covered).toBe(false);
  expect(result.inside).toBe(true);
  await expect(page.getByTestId('import-confirm')).toBeVisible();
});
