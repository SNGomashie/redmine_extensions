// Playwright fixtures: a fresh Chromium profile per test with the e2e build of the extension loaded.
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test as base, chromium, type BrowserContext, type Page } from '@playwright/test';
import { ADMIN_KEY_ENV, redmineUrl } from './env';

export { expect } from '@playwright/test';

/** The test build: like dist/chrome, plus the test Redmine as a granted host permission. */
export const EXTENSION_DIR = path.resolve(import.meta.dirname, '../../../dist/chrome-e2e');

export interface Fixtures {
  context: BrowserContext;
  extensionId: string;
  /** Opens the extension's options page in a new tab. */
  optionsPage: () => Promise<Page>;
  /** Redmine under test, without a trailing slash. */
  redmineUrl: string;
}

/** The test runner's environment without the admin API key the global setup stored. */
function browserEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (name !== ADMIN_KEY_ENV && value !== undefined) env[name] = value;
  }
  return env;
}

export const test = base.extend<Fixtures>({
  // Honours the `viewport` and `hasTouch` options of `test.use()` (phone-sized touch tests).
  context: async ({ viewport, hasTouch }, use) => {
    if (!existsSync(path.join(EXTENSION_DIR, 'manifest.json'))) {
      throw new Error(`${EXTENSION_DIR} is missing: run npm run build (tools/check.sh --only e2e builds first).`);
    }
    const userDataDir = await mkdtemp(path.join(tmpdir(), 'rb-e2e-'));
    let context: BrowserContext | undefined;
    try {
      context = await chromium.launchPersistentContext(userDataDir, {
        channel: 'chromium',
        headless: true,
        env: browserEnv(),
        viewport,
        hasTouch,
        args: [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`],
      });
      await use(context);
    } finally {
      await context?.close();
      await rm(userDataDir, { recursive: true, force: true });
    }
  },
  extensionId: async ({ context }, use) => {
    let worker = context.serviceWorkers()[0];
    if (!worker) {
      try {
        worker = await context.waitForEvent('serviceworker', { timeout: 15_000 });
      } catch {
        throw new Error(`The extension in ${EXTENSION_DIR} did not start its service worker within 15 s.`);
      }
    }
    await use(new URL(worker.url()).host);
  },
  optionsPage: async ({ context, extensionId }, use) => {
    await use(async () => {
      const page = await context.newPage();
      await page.goto(`chrome-extension://${extensionId}/options/options.html`);
      return page;
    });
  },
  // eslint-disable-next-line no-empty-pattern
  redmineUrl: async ({}, use) => {
    await use(redmineUrl());
  },
});
