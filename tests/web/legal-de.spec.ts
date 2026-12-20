import { expect, test, type Page } from '@playwright/test';
import { backend } from './account-fixtures';

// The German legal pages must say the same as the English ones, section by section, and must
// never look approved: both languages carry the draft warning until the review is confirmed.
const PAGES = [['privacy', 'Privacy notice', 'Datenschutzhinweise'], ['terms', 'Terms of use', 'Nutzungsbedingungen'], ['imprint', 'Imprint', 'Impressum'],
  ['safety', 'Community guidelines and safety', 'Community-Richtlinien und Sicherheit'], ['verification', 'University verification policy', 'Richtlinie zur Hochschulverifizierung'],
  ['moderation', 'Moderation and reporting', 'Moderation und Meldungen']] as const;

async function open(page: Page, slug: string, language: 'en' | 'de') {
  await page.addInitScript(l => localStorage.setItem('gismate:language', l), language);
  await page.goto(`/?stuora=${slug}`);
  const card = page.getByTestId(`legal-${slug}`);
  await expect(card).toBeVisible();
  // Per section: how many paragraphs, and which numbers (articles, periods, limits) they contain.
  const sections = await card.evaluate(el => [...el.querySelectorAll('h2,[role="heading"][aria-level="2"]')].map(h => {
    const paragraphs = [...h.parentElement!.children].filter(c => c !== h).map(c => c.textContent ?? '');
    return { paragraphs: paragraphs.length, numbers: paragraphs.concat(h.textContent ?? '').flatMap(p => p.match(/\d+/g) ?? []).sort() };
  }));
  return { card, sections, text: await card.innerText() };
}

for (const [slug, en, de] of PAGES) {
  test(`${slug}: German has the same sections, paragraphs and numbers as English, and stays marked as a draft`, async ({ browser }) => {
    const results = [];
    for (const language of ['en', 'de'] as const) {
      const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
      const page = await context.newPage();
      await backend(page);
      const r = await open(page, slug, language);
      await expect(page.getByRole('heading', { level: 1, name: language === 'de' ? de : en, exact: true })).toBeVisible();
      await expect(page).toHaveTitle(`${language === 'de' ? de : en} · GISMATE`);
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      await expect(r.card.getByRole('alert')).toHaveText(language === 'de' ? /^Entwurf zur Prüfung.*nicht rechtlich geprüft\.$/ : /^Draft for review.*not been legally reviewed yet\.$/);
      if (slug === 'privacy' && process.env.EXPO_PUBLIC_STUORA_AI_ASSISTANT === 'enabled') {
        expect(r.text).toContain(language === 'de' ? 'personenbezogene Angaben, die du selbst in die Frage eingibst' : 'any personal information you type in the question');
      }
      if (slug === 'privacy' && process.env.EXPO_PUBLIC_STUORA_EXTERNAL_FEEDS === 'enabled' && process.env.EXPO_PUBLIC_STUORA_TRANSIT !== 'disabled') {
        expect(r.text).toContain(language === 'de' ? 'Verbindungsergebnisse mit Adressen werden nicht zwischengespeichert' : 'Journey answers containing addresses are not cached');
      }
      results.push(r);
      await context.close();
    }
    expect(results[0].sections.length).toBeGreaterThan(3);
    expect(results[1].sections).toEqual(results[0].sections);
    expect(results[1].text).not.toMatch(/to be completed|Draft for review|Privacy notice|Terms of use|\bthe\b|\byour\b/i);
  });
}

test('the links and the independence notice follow the language switch', async ({ page }) => {
  await backend(page);
  await page.goto('/');
  await page.getByRole('radio', { name: 'Deutsch' }).click();
  for (const [, , de] of PAGES) await expect(page.getByRole('link', { name: de, exact: true })).toBeVisible();
  await expect(page.getByTestId('independence-notice')).toContainText('von keiner Hochschule betrieben');
  await page.getByRole('link', { name: 'Impressum' }).click();
  await expect(page.getByText('[[Rechtlicher Name des Betreibers – vom Betreiber zu ergänzen]]')).toBeVisible();
});
