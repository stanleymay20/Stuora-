import base from './playwright.config';
// The browser suite with the content security policy ENFORCED instead of report-only (R-13). The run fails on any
// violation, and also when the deliberate control violation goes unnoticed. Local/CI evidence with a mocked backend.
export default {
  ...base,
  testDir: './tests',
  testMatch: ['web/**/*.spec.ts', 'web-csp/**/*.spec.ts'],
  globalTeardown: './tests/csp-teardown.mjs',
  webServer: { command: 'mkdir -p csp-report && CSP_LOG=csp-report/violations.jsonl node tests/csp-server.mjs', url: 'http://127.0.0.1:4173', reuseExistingServer: false },
} as typeof base;
