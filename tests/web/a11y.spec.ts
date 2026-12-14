import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { account, asStudent, backend, signin } from './account-fixtures';

// WCAG 2.2 AA automated checks (axe-core) on EVERY routed screen, signed out and
// signed in, on desktop and mobile, plus interactive states (failed sign-in,
// form validation, overlays). Every violation fails, whatever its impact: no
// impact filter, no rule disabled. Automated checks find only part of the
// issues; manual screen-reader passes remain on the device test script.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// axe reports these as "incomplete" (needs review) when it cannot decide, but in
// this codebase each occurrence has been a genuine defect, so they also fail.
const INCOMPLETE_AS_FAILURE = new Set(['aria-prohibited-attr']);

async function audit(page: Page) {
  await page.waitForLoadState('networkidle');
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const problems = [
    ...result.violations,
    ...result.incomplete.filter(v => INCOMPLETE_AS_FAILURE.has(v.id)),
  ].map(v => `${v.id} (${v.impact ?? 'n/a'}): ${v.nodes.length} × ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')}`);
  expect(problems, problems.join('\n')).toEqual([]);
  // A blank or crashed page would pass trivially; require real content.
  expect(result.passes.length, 'axe evaluated the page').toBeGreaterThan(10);
}

const ROUTES = ['', 'explore', 'housing', 'marketplace', 'trips', 'jobs', 'events', 'people', 'groups', 'messages', 'profile',
  'create-housing', 'create-marketplace', 'privacy', 'terms', 'imprint', 'safety', 'verification', 'moderation'];

for (const signedIn of [false, true]) for (const route of ROUTES) {
  test(`WCAG 2.2 AA: ${signedIn ? 'member' : 'guest'} ${route || 'home'}`, async ({ page }) => {
    if (signedIn) await asStudent(page, 'sam@example.com');
    await backend(page);
    await page.goto(route ? `/?stuora=${route}` : '/');
    await audit(page);
  });
}

test('WCAG 2.2 AA: sign-in form after a rejected password', async ({ page }) => {
  await backend(page);
  await account(page);
  await signin(page, 'bad-password');
  await audit(page);
});

test('WCAG 2.2 AA: Student Savings overlay open', async ({ page }) => {
  await asStudent(page, 'sam@example.com');
  await backend(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open Student Savings' }).first().click();
  await expect(page.getByRole('button', { name: 'Close Student Savings' })).toBeVisible();
  await audit(page);
});

test('WCAG 2.2: every keyboard stop shows a focus indicator and meets the 24 px target minimum', async ({ page }) => {
  await asStudent(page, 'sam@example.com');
  await backend(page);
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const problems: string[] = [];
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (!!cs.boxShadow && cs.boxShadow !== 'none');
      const r = el.getBoundingClientRect();
      return { ring, w: r.width, h: r.height, name: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 40) };
    });
    if (!stop) continue;
    if (!stop.ring) problems.push(`no visible focus: ${stop.name}`);                       // 2.4.7 / 2.4.11
    if (stop.w < 24 || stop.h < 24) problems.push(`target ${Math.round(stop.w)}×${Math.round(stop.h)}: ${stop.name}`); // 2.5.8
  }
  expect(problems, problems.join('\n')).toEqual([]);
});
