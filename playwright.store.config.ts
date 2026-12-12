import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// npm run store:screenshots — writes store-screenshots/<device>/*.png from the test web build.
export default defineConfig({
  ...base,
  testDir: './tests/store',
  projects: [
    { name: 'iphone-6.9', use: { viewport: { width: 440, height: 956 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
    { name: 'android-phone', use: { viewport: { width: 360, height: 780 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
  ],
});
