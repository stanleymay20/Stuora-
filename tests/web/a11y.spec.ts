import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { asStudent, backend } from './account-fixtures';

// WCAG 2.1 A/AA automated checks (axe-core) on the main screens. Automated
// checks find roughly a third of issues; manual screen-reader passes remain
// on the device test script.
for (const [name, url, signedIn] of [
  ['home (signed out)', '/', false],
  ['housing (member)', '/?stuora=housing', true],
  ['profile (member)', '/?stuora=profile', true],
  ['privacy notice', '/?stuora=privacy', false],
  ['verification policy', '/?stuora=verification', false],
] as const) {
  test(`no serious accessibility violations: ${name}`, async ({ page }) => {
    if (signedIn) await asStudent(page, 'sam@example.com');
    await backend(page);
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const serious = result.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')
      .map(v => `${v.id} (${v.impact}): ${v.nodes.length} × ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')}`);
    expect(serious, serious.join('\n')).toEqual([]);
  });
}
