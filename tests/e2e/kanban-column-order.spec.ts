// Board settings: the order of the status columns, per user and per project, kept in the extension's sync storage.
import type { Page } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { cardOf, cell, dragTo, openBoard } from './support/board';
import { addMember, createIssue, createProject, deleteProject, getIssue, userId, type Project } from './support/redmine';

const REDMINE_ORDER = ['1', '2', '3', '4', '5', '6'];
const RESOLVED = 3;

/** The extension's `storage.sync` keys, read on an extension page (the service worker may be asleep). */
function syncKeys(extensionPage: Page): Promise<string[]> {
  return extensionPage.evaluate(async () => Object.keys(await chrome.storage.sync.get(null)));
}

test.describe('Kanban column order', () => {
  let project: Project;
  let other: Project;

  test.beforeAll(async () => {
    [project, other] = [await createProject(), await createProject()];
    for (const p of [project, other]) await addMember(p, 'alice', 'Developer');
  });
  test.afterAll(async () => {
    await deleteProject(project);
    await deleteProject(other);
  });

  test('moves "Resolved" before "In Progress", keeps it after a reload, then restores Redmine order', async ({
    context,
    optionsPage,
    redmineUrl,
  }) => {
    const alice = await userId('alice');
    const task = await createIssue(project, { subject: 'Order task', assigned_to_id: alice });
    await createIssue(other, { subject: 'Other order task', assigned_to_id: alice });
    const page = await openBoard({ context, optionsPage, redmineUrl }, project);
    const headers = page.locator('#rb-kanban th.rb-column');
    const order = () => headers.evaluateAll((ths) => ths.map((th) => (th as HTMLElement).dataset['statusId']));
    expect(await order()).toEqual(REDMINE_ORDER);
    const url = page.url();

    const link = page.locator('#rb-kanban div.contextual a.icon-settings');
    await link.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Move New up' })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Move Rejected down' })).toBeDisabled();
    const moveUp = dialog.getByRole('button', { name: 'Move Resolved up' });
    await moveUp.click();
    await expect(moveUp).toBeFocused();
    const rows = dialog.locator('.rb-settings-status label');
    await expect(rows).toHaveText(['New', 'Resolved', 'In Progress', 'Feedback', 'Closed', 'Rejected']);
    await page.screenshot({ path: 'tmp/screenshots/kanban-column-order-dialog.png' });
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(order).toEqual(['1', '3', '2', '4', '5', '6']);
    await expect(headers.nth(1)).toContainText('Resolved');
    expect(page.url()).toBe(url);

    // A drop into the moved column saves that status.
    await dragTo(page, cardOf(page, task), cell(page, RESOLVED, alice));
    await expect(cell(page, RESOLVED, alice).locator(`.rb-card[data-issue-id="${task.id}"]`)).toBeVisible();
    await expect.poll(async () => (await getIssue(task.id))['status']).toMatchObject({ id: RESOLVED });
    await page.screenshot({ path: 'tmp/screenshots/kanban-column-order.png' });

    // Kept after a reload.
    await page.reload();
    await expect(page.locator('#rb-kanban .rb-card').first()).toBeVisible();
    expect(await order()).toEqual(['1', '3', '2', '4', '5', '6']);

    // Another project keeps Redmine's order.
    await page.goto(`${redmineUrl}/projects/${other.identifier}/issues?rb_view=kanban`);
    await expect(page.locator('#rb-kanban .rb-card').first()).toBeVisible();
    expect(await order()).toEqual(REDMINE_ORDER);

    // "Redmine order" + Save restores it and removes the stored key.
    await page.goto(url);
    await expect(page.locator('#rb-kanban .rb-card').first()).toBeVisible();
    const key = `kanban:order:${redmineUrl}:${project.identifier}`;
    const extensionPage = await optionsPage();
    expect(await syncKeys(extensionPage)).toContain(key);
    await page.bringToFront();
    await link.click();
    await expect(rows).toHaveText(['New', 'Resolved', 'In Progress', 'Feedback', 'Closed', 'Rejected']);
    await dialog.getByRole('button', { name: 'Redmine order' }).click();
    await expect(rows).toHaveText(['New', 'In Progress', 'Resolved', 'Feedback', 'Closed', 'Rejected']);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(order).toEqual(REDMINE_ORDER);
    await expect.poll(() => syncKeys(extensionPage)).not.toContain(key);
  });
});
