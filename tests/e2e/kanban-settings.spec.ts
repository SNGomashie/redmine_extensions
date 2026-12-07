// Board settings: the statuses shown as columns, per user and per project, kept in the extension's sync storage.
import { test, expect } from './support/fixtures';
import { cardOf, openBoard } from './support/board';
import {
  addMember,
  createIssue,
  createProject,
  deleteProject,
  getIssue,
  updateIssue,
  userId,
  type Issue,
  type Project,
} from './support/redmine';

const FEEDBACK = 4;

test.describe('Kanban board settings', () => {
  let project: Project;
  let other: Project;
  let waiting: Issue;
  let otherWaiting: Issue;

  test.beforeAll(async () => {
    [project, other] = [await createProject(), await createProject()];
    const alice = await userId('alice');
    for (const p of [project, other]) await addMember(p, 'alice', 'Developer');
    await createIssue(project, { subject: 'Fresh task', assigned_to_id: alice });
    // Redmine ignores status_id on create: Feedback is set with an update.
    waiting = await createIssue(project, { subject: 'Waiting task', assigned_to_id: alice });
    await updateIssue(waiting.id, { status_id: FEEDBACK });
    otherWaiting = await createIssue(other, { subject: 'Other waiting task', assigned_to_id: alice });
    await updateIssue(otherWaiting.id, { status_id: FEEDBACK });
  });
  test.afterAll(async () => {
    await deleteProject(project);
    await deleteProject(other);
  });

  test('hides "Feedback" for one project, keeps it after a reload, then shows it again', async ({
    context,
    optionsPage,
    redmineUrl,
  }) => {
    const page = await openBoard({ context, optionsPage, redmineUrl }, project);
    const feedbackColumn = page.locator(`#rb-kanban th.rb-column[data-status-id="${FEEDBACK}"]`);
    await expect(feedbackColumn).toHaveCount(1);
    await expect(cardOf(page, waiting)).toBeVisible();
    const url = page.url();

    const link = page.locator('#rb-kanban div.contextual a.icon-settings');
    await expect(link).toHaveText('Settings');
    await link.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('legend')).toHaveText('Statuses shown as board columns');

    // Every status unchecked: inline error, nothing saved.
    const boxes = dialog.getByRole('checkbox');
    const total = await boxes.count();
    for (let i = 0; i < total; i++) await boxes.nth(i).uncheck();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Choose at least one status.');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(feedbackColumn).toHaveCount(1);

    // Hide Feedback: column and card go, without a page reload.
    await page.evaluate(() => ((window as unknown as { rbMarker: boolean }).rbMarker = true));
    await link.click();
    await dialog.getByLabel('Feedback', { exact: true }).uncheck();
    await expect(dialog.getByLabel('New', { exact: true })).toBeChecked();
    await page.screenshot({ path: 'tmp/screenshots/kanban-settings-dialog.png' });
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(feedbackColumn).toHaveCount(0);
    await expect(cardOf(page, waiting)).toHaveCount(0);
    await expect(page.locator('#rb-kanban .rb-card-subject')).toHaveText(['Fresh task']);
    expect(await page.evaluate(() => (window as unknown as { rbMarker?: boolean }).rbMarker)).toBe(true);
    expect(page.url()).toBe(url);
    await page.screenshot({ path: 'tmp/screenshots/kanban-settings.png' });

    // Kept after a reload; nothing changed in Redmine.
    await page.reload();
    await expect(page.locator('#rb-kanban .rb-card').first()).toBeVisible();
    await expect(feedbackColumn).toHaveCount(0);
    await expect(cardOf(page, waiting)).toHaveCount(0);
    expect((await getIssue(waiting.id))['status']).toMatchObject({ id: FEEDBACK });

    // Another project is unaffected.
    await page.goto(`${redmineUrl}/projects/${other.identifier}/issues?rb_view=kanban`);
    await expect(cardOf(page, otherWaiting)).toBeVisible();
    await expect(feedbackColumn).toHaveCount(1);

    // Showing it again restores the column and its card.
    await page.goto(url);
    await expect(page.locator('#rb-kanban .rb-card').first()).toBeVisible();
    await link.click();
    await expect(dialog.getByLabel('Feedback', { exact: true })).not.toBeChecked();
    await dialog.getByLabel('Feedback', { exact: true }).check();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(feedbackColumn).toHaveCount(1);
    await expect(cardOf(page, waiting)).toBeVisible();
  });
});
