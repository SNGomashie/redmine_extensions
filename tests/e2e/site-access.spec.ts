// Site access: a Redmine address added in the options page turns the extension on for that site only.
import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from './support/fixtures';

const MARKER = 'html[data-rb-ext="active"]';

/** Reloads `url` until the marker shows up (the background registers the content script asynchronously). */
async function expectMarker(page: Page, url: string): Promise<void> {
  await expect(async () => {
    await page.goto(url);
    await expect(page.locator(MARKER)).toBeAttached({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

/** The `matches` of the registered content script, read from the browser through the service worker. */
async function registeredMatches(context: BrowserContext): Promise<string[] | null> {
  const worker = context.serviceWorkers()[0];
  if (!worker) throw new Error('No service worker');
  return worker.evaluate(async () => {
    const [script] = await chrome.scripting.getRegisteredContentScripts({ ids: ['rb-content'] });
    return script?.matches ?? null;
  });
}

/** Loads `url` a few times and checks the marker never appears. */
async function expectNoMarker(page: Page, url: string): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await page.goto(url);
    await page.waitForTimeout(500);
    await expect(page.locator('html')).not.toHaveAttribute('data-rb-ext', /.*/);
  }
}

test.describe('site access', () => {
  test('a site added in the options page gets the extension, other sites do not', async ({
    context,
    optionsPage,
    redmineUrl,
  }) => {
    const options = await optionsPage();
    await expect(options.locator('#rb-sites')).toContainText('No Redmine site yet.');

    await options.getByLabel('Redmine address').fill(`${redmineUrl}/`);
    await options.getByRole('button', { name: 'Add' }).click();
    const listed = options.locator('#rb-sites .rb-site-url');
    await expect(listed).toHaveText([redmineUrl]);
    await options.screenshot({ path: 'tmp/screenshots/options-sites.png' });

    await expect.poll(() => registeredMatches(context)).toEqual(['http://redmine/*']);
    const page = await context.newPage();
    await expectMarker(page, `${redmineUrl}/login`);

    // A page outside Redmine, and one on the same host but another port: the content script stays inactive.
    await context.route('http://other.test/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Other</title><p>Other site</p>' }),
    );
    const otherPort = new URL(redmineUrl);
    otherPort.port = '3999';
    await context.route(`${otherPort.origin}/**`, (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Port</title><p>Other port</p>' }),
    );
    await expectNoMarker(page, 'http://other.test/');
    await expectNoMarker(page, `${otherPort.origin}/login`);

    await options.bringToFront();
    await options.getByRole('button', { name: 'Remove' }).click();
    await expect(listed).toHaveCount(0);
    await expect(options.locator('#rb-sites')).toContainText('No Redmine site yet.');
    await expect.poll(() => registeredMatches(context)).toBeNull();

    await page.bringToFront();
    await expect(async () => {
      await page.goto(`${redmineUrl}/login`);
      await page.waitForTimeout(300);
      await expect(page.locator('html')).not.toHaveAttribute('data-rb-ext', /.*/, { timeout: 500 });
    }).toPass({ timeout: 15_000 });
  });

  test('an invalid address shows an error next to the field and adds nothing', async ({ optionsPage }) => {
    const options = await optionsPage();
    await options.getByLabel('Redmine address').fill('redmine.example.com');
    await options.getByRole('button', { name: 'Add' }).click();
    await expect(options.locator('#rb-site-error')).toHaveText(
      'Enter a full address, starting with https:// or http://.',
    );
    await expect(options.locator('#rb-sites .rb-site-url')).toHaveCount(0);
  });
});
