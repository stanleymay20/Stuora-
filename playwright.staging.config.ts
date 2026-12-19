import { defineConfig } from '@playwright/test';

// Phase 3 multi-user acceptance against GISMATE STAGING (QA preview only). Credentials are
// read from the protected local manifest inside the test process and typed into the app's
// own forms; nothing that could carry them is recorded: no trace, screenshot or video, and
// the reporter prints only test titles and our own sanitised messages.
export default defineConfig({
  testDir: 'tests/staging',
  workers: 1,
  retries: 0,
  timeout: 180_000,
  reporter: [['line']],
  use: {
    baseURL: 'https://qa-employer-e04.gismate-staging.pages.dev',
    trace: 'off', screenshot: 'off', video: 'off',
    locale: 'en-GB',
    // This sandbox uses the installed Chrome (Playwright's bundled browser is not downloaded here).
    launchOptions: process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {},
  },
});
