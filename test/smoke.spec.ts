import { test, expect } from '@playwright/test';

test('root opens the Closet tab with the new logo', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  await page.goto('/');
  await expect(page).toHaveURL(/\/wardrobe$/);
  await expect(
    page.locator('img[src="/assets/logo.svg"]').first(),
  ).toBeVisible();
  expect(
    consoleErrors,
    `Console errors found:\n${consoleErrors.join('\n')}`,
  ).toHaveLength(0);
});
