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

test('left sidebar sliders and percentages stay inside their cards', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ 新建文档' }).click();
  await page.setInputFiles('#editor-import-input', 'tests/fixtures/reference-a.gpx');
  await page.getByTestId('import-confirm').click();
  await expect(page.locator('[data-testid^="layer-row-"]')).toHaveCount(1);

  const settingsFits = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="settings-panel"]');
    if (!panel) return false;
    const panelRect = panel.getBoundingClientRect();
    const spans = [...panel.querySelectorAll('span')];
    const percent = spans.find((span) => /^\d+%$/.test(span.textContent?.trim() ?? ''));
    if (!percent) return false;
    const rect = percent.getBoundingClientRect();
    return rect.right <= panelRect.right + 1;
  });
  expect(settingsFits).toBe(true);

  const layerListFits = await page.getByTestId('layer-list').evaluate((element) => {
    return {
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    };
  });
  expect(layerListFits.scrollWidth).toBeLessThanOrEqual(layerListFits.clientWidth + 1);

  // Layer action icons live on the metadata line, so the name keeps the full
  // width of the sidebar instead of being squeezed by four invisible buttons.
  const nameWidth = await page
    .locator('[data-testid^="layer-row-"] p.font-medium')
    .first()
    .evaluate((element) => element.clientWidth);
  expect(nameWidth).toBeGreaterThanOrEqual(160);
});
