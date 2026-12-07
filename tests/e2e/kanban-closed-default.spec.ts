// The project's default closed-issue window, set in the board settings and kept in the extension's sync storage.
// Closing dates cannot be set through REST: the window is checked on the seeded boards-demo project (read-only use),
// where one issue was closed 3 days ago and one 30 days ago. The setting is reset at the end.
import type { Page } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { loginAs } from './support/login';
import { openActive } from './support/pages';
import { addMember, createIssue, createProject, deleteProject, updateIssue, userId, type Project } from './support/redmine';

const CLOSED = 5;

/** The extension's `storage.sync` keys, read on an extension page (the service worker may be asleep). */
function syncKeys(extensionPage: Page): Promise<string[]> {
  return extensionPage.evaluate(async () => Object.keys(await chrome.storage.sync.get(null)));
}

test.describe('Kanban default closed-issue window (boards-demo, read-only)', () => {
  let other: Project;

  test.beforeAll(async () => {
    other = await createProject();
    await addMember(other, 'alice', 'Developer');
  });
  test.afterAll(async () => {
    await deleteProject(other);
  });

  test('"Last 90 days" in Settings is the default; the filter overrides it; kept on reload; per project', async ({
    context,
    optionsPage,
    redmineUrl,
  }) => {
    const alice = await userId('alice');
    const done = await createIssue(other, { subject: 'Other project done', assigned_to_id: alice });
    await updateIssue(done.id, { status_id: CLOSED });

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
    const filter = page.locator('form.rb-filters').getByLabel('Closed issues', { exact: true });
    const apply = page.locator('form.rb-filters').getByRole('button', { name: 'Apply' });
    const settings = page.locator('#rb-kanban div.contextual a.icon-settings');
    const dialog = page.getByRole('dialog');
    const shown = dialog.getByLabel('Closed issues shown');
    const key = `kanban:closed:${redmineUrl}:boards-demo`;

    await expect(recent).toHaveCount(1);
    await expect(old).toHaveCount(0);
    await expect(filter.locator('option').first()).toHaveText('Default (14 days)');

    // Settings: "Last 90 days". Both closed issues show without a page reload.
    await settings.click();
    await expect(shown).toHaveValue('14');
    await expect(shown.locator('option')).toHaveText([
      'None',
      'Last 7 days',
      'Last 14 days',
      'Last 30 days',
      'Last 90 days',
      'Last 365 days',
    ]);
    await shown.selectOption({ label: 'Last 90 days' });
    await page.screenshot({ path: 'tmp/screenshots/kanban-closed-default-dialog.png' });
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(old).toHaveCount(1);
    await expect(recent).toHaveCount(1);
    expect(page.url()).toBe(board);
    await expect(filter).toHaveValue('');
    await expect(filter.locator('option').first()).toHaveText('Default (90 days)');
    await page.screenshot({ path: 'tmp/screenshots/kanban-closed-default.png', fullPage: true });

    // The filter "None" overrides the default.
    await filter.selectOption({ label: 'None' });
    await apply.click();
    await expect(page).toHaveURL(`${board}&rb_closed=0`);
    await expect(table.locator('.rb-card').first()).toBeVisible();
    await expect(recent).toHaveCount(0);
    await expect(old).toHaveCount(0);

    // A reload without rb_closed keeps 90 days.
    await page.goto(board);
    await expect(old).toHaveCount(1);
    await expect(recent).toHaveCount(1);
    await expect(filter.locator('option').first()).toHaveText('Default (90 days)');

    // Another project still uses 14 days.
    await page.goto(`${redmineUrl}/projects/${other.identifier}/issues?rb_view=kanban`);
    await expect(table.locator(`.rb-card[data-issue-id="${done.id}"]`)).toBeVisible();
    await expect(filter.locator('option').first()).toHaveText('Default (14 days)');

    // Reset: 14 days removes the stored key.
    await page.goto(board);
    await expect(old).toHaveCount(1);
    const extensionPage = await optionsPage();
    expect(await syncKeys(extensionPage)).toContain(key);
    await page.bringToFront();
    await settings.click();
    await expect(shown).toHaveValue('90');
    await shown.selectOption({ label: 'Last 14 days' });
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(old).toHaveCount(0);
    await expect(recent).toHaveCount(1);
    await expect(filter.locator('option').first()).toHaveText('Default (14 days)');
    await expect.poll(() => syncKeys(extensionPage)).not.toContain(key);
  });
});
