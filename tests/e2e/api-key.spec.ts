// API key: read from Redmine for the signed-in user, pasted, tested and forgotten in the options page.
import { test, expect } from './support/fixtures';
import { loginAs } from './support/login';
import { openActive } from './support/pages';

test.describe('API key', () => {
  test('is read from Redmine, can be tested, pasted, forgotten, and follows the signed-in user', async ({
    context,
    optionsPage,
    redmineUrl,
  }) => {
    const options = await optionsPage();
    await options.getByLabel('Redmine address').fill(redmineUrl);
    await options.getByRole('button', { name: 'Add' }).click();
    const entry = options.locator('#rb-sites li').filter({ hasText: redmineUrl });
    const status = entry.locator('.rb-key-status');
    const result = entry.locator('.rb-key-result');
    await expect(status).toHaveText('Not set');

    const page = await context.newPage();
    await openActive(page, `${redmineUrl}/login`);
    await loginAs(page, 'alice', 'alice-password');
    // Login lands on "My page": the content script reads the key there.
    await expect(status).toHaveText('From Redmine (alice)');

    await options.bringToFront();
    await entry.getByRole('button', { name: 'Test connection' }).click();
    await expect(result).toHaveText('Connected as Alice Demo');
    await options.screenshot({ path: 'tmp/screenshots/options-api-key.png' });

    const field = entry.getByLabel('Paste a key');
    await expect(field).toHaveAttribute('type', 'password');
    await field.fill('0000000000000000000000000000000000000000');
    await entry.getByRole('button', { name: 'Save key' }).click();
    await expect(result).toHaveText('Key rejected');
    await expect(status).toHaveText('Pasted');
    // Test connection asks Redmine again (the result text is already "Key rejected").
    const check = options.waitForRequest(
      (request) =>
        request.url() === `${redmineUrl}/users/current.json` &&
        request.headers()['x-redmine-api-key'] === '0000000000000000000000000000000000000000',
    );
    await entry.getByRole('button', { name: 'Test connection' }).click();
    await check;
    await expect(result).toHaveText('Key rejected');

    await entry.getByRole('button', { name: 'Forget key' }).click();
    await expect(status).toHaveText('Not set');
    await expect(entry.getByRole('button', { name: 'Test connection' })).toBeDisabled();

    // Next page load as alice picks the key up again; then bob signs in and his key replaces it.
    await page.bringToFront();
    await page.goto(`${redmineUrl}/projects`);
    await expect(status).toHaveText('From Redmine (alice)');
    await context.clearCookies();
    await loginAs(page, 'bob', 'bob-password');
    await expect(status).toHaveText('From Redmine (bob)');
    await options.bringToFront();
    await entry.getByRole('button', { name: 'Test connection' }).click();
    await expect(result).toHaveText('Connected as Bob Demo');
  });
});
