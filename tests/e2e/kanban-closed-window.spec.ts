// The "Closed issues" filter: how far back closed issues go on the board, kept in `rb_closed`.
// Closing dates cannot be set through REST: this spec only reads the seeded boards-demo project, where one issue
// was closed 3 days ago and one 30 days ago.
import { test, expect } from './support/fixtures';
import { loginAs } from './support/login';
import { openActive } from './support/pages';

test.describe('Kanban closed-issue window (boards-demo, read-only)', () => {
  test('default 14 days, "Last 90 days", "None", kept in the URL across a reload', async ({
    context,
    optionsPage,
    redmineUrl,
  }) => {
    const options = await optionsPage();
    await options.getByLabel('Redmine address').fill(redmineUrl);
    await options.getByRole('button', { name: 'Add' }).click();
    await expect(options.locator('#rb-sites .rb-site-url')).toHaveText([redmineUrl]);

    const page = await context.newPage();
    await openActive(page, `${redmineUrl}/login`);
    await loginAs(page, 'alice', 'alice-password');
    await page.goto(`${redmineUrl}/projects/boards-demo`);
    await page.locator('#main-menu a.rb-kanban').click();

    const board = `${redmineUrl}/projects/boards-demo/issues?rb_view=kanban`;
    const table = page.locator('#rb-kanban table.rb-kanban');
    const recent = table.locator('.rb-card', { hasText: 'Closed recently' });
    const old = table.locator('.rb-card', { hasText: 'Closed long ago' });
    const closed = page.locator('form.rb-filters').getByLabel('Closed issues', { exact: true });
    const apply = page.locator('form.rb-filters').getByRole('button', { name: 'Apply' });

    // Default: the last 14 days.
    await expect(recent).toHaveCount(1);
    await expect(old).toHaveCount(0);
    await expect(closed).toHaveValue('');
    await expect(closed.locator('option')).toHaveText([
      'Default (14 days)',
      'None',
      'Last 7 days',
      'Last 14 days',
      'Last 30 days',
      'Last 90 days',
      'Last 365 days',
    ]);

    // Last 90 days: both closed issues.
    await closed.selectOption({ label: 'Last 90 days' });
    await apply.click();
    await expect(page).toHaveURL(`${board}&rb_closed=90`);
    await expect(recent).toHaveCount(1);
    await expect(old).toHaveCount(1);
    await expect(closed).toHaveValue('90');
    await page.screenshot({ path: 'tmp/screenshots/kanban-closed-window.png', fullPage: true });

    // A reload keeps the window.
    await page.reload();
    await expect(old).toHaveCount(1);
    await expect(recent).toHaveCount(1);
    await expect(closed).toHaveValue('90');

    // None: no closed issue at all, open ones still there.
    await closed.selectOption({ label: 'None' });
    await apply.click();
    await expect(page).toHaveURL(`${board}&rb_closed=0`);
    await expect(table.locator('.rb-card').first()).toBeVisible();
    await expect(recent).toHaveCount(0);
    await expect(old).toHaveCount(0);
    await expect(closed).toHaveValue('0');

    // Clear: back to the default.
    await page.locator('form.rb-filters a.icon-reload').click();
    await expect(page).toHaveURL(board);
    await expect(recent).toHaveCount(1);
    await expect(old).toHaveCount(0);
    await expect(closed).toHaveValue('');
  });
});
