import { expect, test } from '@playwright/test';
test('control: a deliberate inline script is blocked and reported', async ({ page }) => {
  await page.goto('/__csp-control');
  await expect(page.locator('#r')).toHaveText('blocked');
});
