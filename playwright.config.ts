import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests/web',
  fullyParallel: true,
  retries: 0,
  // In CI, failures become PR annotations so they are readable without raw logs.
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  // de-DE: the app formats money and dates with the DEVICE locale, so German
  // expectations in the specs also prove locale-aware formatting.
  // The interface language is pinned to English (stored choice) so specs keep asserting
  // English labels under the German device locale. Localisation specs override it
  // (tests/web/i18n.spec.ts clears it to test detection; storage-de.json pins German).
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'retain-on-failure', locale: 'de-DE', storageState: 'tests/web/storage-en.json' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-web', use: { ...devices['Pixel 7'] } },
  ],
  webServer: { command: 'python3 -m http.server 4173 --directory dist', url: 'http://127.0.0.1:4173', reuseExistingServer: !process.env.CI },
});
