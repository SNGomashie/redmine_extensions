// Playwright runs the real extension (dist/chrome-e2e) in Chromium against the devcontainer Redmine.
// Browser and context come from the fixtures in tests/e2e/support/fixtures.ts.
import { defineConfig } from '@playwright/test';
import { redmineUrl } from './tests/e2e/support/env';

export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  retries: 0,
  timeout: 60_000,
  outputDir: 'tmp/e2e-results',
  reporter: 'list',
  globalSetup: './tests/e2e/global-setup.ts',
  use: {
    baseURL: redmineUrl(),
    screenshot: 'only-on-failure',
  },
});
