// "New issue" on the board: Redmine's new issue form of the project, in a new tab, the board left open.
import { test, expect } from './support/fixtures';
import { openBoard } from './support/board';
import { addMember, createIssue, createProject, deleteProject, userId, type Project } from './support/redmine';

test.describe('Kanban: new issue link', () => {
  let project: Project;

  test.beforeAll(async () => {
    project = await createProject();
    await addMember(project, 'alice', 'Developer');
    await createIssue(project, { subject: 'Existing task', assigned_to_id: await userId('alice') });
  });
  test.afterAll(async () => {
    await deleteProject(project);
  });

  test('opens the new issue form of the project in a new tab', async ({ context, optionsPage, redmineUrl }) => {
    const page = await openBoard({ context, optionsPage, redmineUrl }, project);
    const boardUrl = page.url();
    const link = page.locator('#rb-kanban div.contextual a.new-issue');
    await expect(link).toHaveText('New issue');
    await page.screenshot({ path: 'tmp/screenshots/kanban-new-issue.png' });

    const [form] = await Promise.all([context.waitForEvent('page'), link.click()]);
    await form.waitForLoadState();
    expect(form.url()).toBe(`${redmineUrl}/projects/${project.identifier}/issues/new`);
    await expect(form.locator('form#issue-form')).toBeVisible();
    expect(page.url()).toBe(boardUrl);
    await expect(page.locator('#rb-kanban table.rb-kanban')).toBeVisible();
  });
});
