// The board: one column per status, one lane per assignee, issues as cards.
import { test, expect } from './support/fixtures';
import { loginAs } from './support/login';
import { openActive } from './support/pages';
import {
  addGroupMember,
  addMember,
  createIssue,
  createProject,
  deleteProject,
  groupId,
  userId,
  updateIssue,
  type Issue,
  type Project,
} from './support/redmine';

const XSS = '<img src=x onerror=alert(1)>';

test.describe('Kanban board', () => {
  let project: Project;
  let urgent: Issue;

  test.beforeAll(async () => {
    project = await createProject();
    await addMember(project, 'alice', 'Developer');
    await addMember(project, 'bob', 'Developer');
    await addGroupMember(project, 'Team Blue', 'Developer');
    const [alice, bob, blue] = [await userId('alice'), await userId('bob'), await groupId('Team Blue')];
    // Redmine ignores status_id on create: In Progress is set with an update.
    const inProgress = async (issue: Issue): Promise<Issue> => {
      await updateIssue(issue.id, { status_id: 2 });
      return issue;
    };
    // Created in an order that differs from the expected lane order.
    await inProgress(await createIssue(project, { subject: 'Team task', assigned_to_id: blue }));
    await createIssue(project, { subject: 'Nobody task' });
    await createIssue(project, { subject: XSS, assigned_to_id: bob });
    urgent = await inProgress(
      await createIssue(project, { subject: 'Urgent bug', tracker_id: 1, priority_id: 4, assigned_to_id: alice }),
    );
    await createIssue(project, { subject: 'Alice new', assigned_to_id: alice });
  });
  test.afterAll(async () => {
    await deleteProject(project);
  });

  test('shows statuses as columns, assignees as lanes and issues as cards', async ({
    context,
    optionsPage,
    redmineUrl,
  }) => {
    const options = await optionsPage();
    await options.getByLabel('Redmine address').fill(redmineUrl);
    await options.getByRole('button', { name: 'Add' }).click();
    await expect(options.locator('#rb-sites .rb-site-url')).toHaveText([redmineUrl]);

    const page = await context.newPage();
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });
    await openActive(page, `${redmineUrl}/login`);
    await loginAs(page, 'alice', 'alice-password');
    await page.goto(`${redmineUrl}/projects/${project.identifier}`);
    await page.locator('#main-menu a.rb-kanban').click();

    const table = page.locator('#rb-kanban table.rb-kanban');
    await expect(table).toBeVisible();
    // Columns in Redmine's status order, with their counts.
    const columns = table.locator('thead th.rb-column');
    await expect(columns.locator('.rb-status-name')).toHaveText([
      'New',
      'In Progress',
      'Resolved',
      'Feedback',
      'Closed',
      'Rejected',
    ]);
    await expect(columns.locator('.rb-count')).toHaveText(['3', '2', '0', '0', '0', '0']);
    // Lanes: users by name, then groups, then Unassigned.
    const lanes = table.locator('tbody th.rb-lane');
    await expect(lanes.locator('.hidden-for-sighted')).toHaveText(['Alice Demo', 'Bob Demo', 'Team Blue', 'Unassigned']);
    await expect(lanes.locator('.rb-avatar').first()).toHaveText('AD');
    await expect(lanes.locator('.rb-avatar').first()).toHaveAttribute('title', 'Alice Demo');
    await expect(lanes.nth(3).locator('.rb-avatar-unassigned')).toBeVisible();
    const avatarBox = await lanes.locator('.rb-avatar').first().boundingBox();
    expect(avatarBox?.width).toBe(24);
    expect(avatarBox?.height).toBe(24);

    // The card sits in Alice's lane, In Progress column, and shows id, tracker, subject and priority.
    const card = table.locator(`td.rb-cell[data-status-id="2"] .rb-card[data-issue-id="${urgent.id}"]`);
    await expect(card).toBeVisible();
    await expect(card.locator('xpath=..')).toHaveAttribute('data-assignee-id', String(await userId('alice')));
    await expect(card.locator('.rb-card-id')).toHaveText(`#${urgent.id}`);
    await expect(card.locator('.rb-card-tracker')).toHaveText('Bug');
    await expect(card.locator('.rb-card-subject')).toHaveText('Urgent bug');
    await expect(card.locator('.rb-card-priority')).toHaveText('Urgent');
    await expect(card).toHaveClass(/\bpriority-4\b/);
    // Unassigned cells carry an empty assignee id.
    await expect(table.locator('td.rb-cell', { hasText: 'Nobody task' })).toHaveAttribute('data-assignee-id', '');

    // Markup in a subject is text.
    const xssCard = table.locator('.rb-card', { hasText: XSS });
    await expect(xssCard.locator('.rb-card-subject a')).toHaveText(XSS);
    await expect(page.locator('#rb-kanban img')).toHaveCount(0);
    await page.screenshot({ path: 'tmp/screenshots/kanban-board.png', fullPage: true });
    expect(dialogs).toEqual([]);

    // The subject opens the issue.
    await card.locator('.rb-card-subject a').click();
    await expect(page).toHaveURL(`${redmineUrl}/issues/${urgent.id}`);
    await expect(page.locator('#content .subject h3')).toHaveText('Urgent bug');
  });

  test('shows issues closed recently, not those closed long ago (boards-demo, read-only)', async ({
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
    await page.goto(`${redmineUrl}/projects/boards-demo/issues?rb_view=kanban`);
    const table = page.locator('#rb-kanban table.rb-kanban');
    await expect(table.locator('.rb-card', { hasText: 'Closed recently' })).toHaveCount(1);
    await expect(table.locator('.rb-card').first()).toBeVisible();
    await expect(table.locator('.rb-card', { hasText: 'Closed long ago' })).toHaveCount(0);
  });

  test('shows "No data to display" without issues', async ({ context, optionsPage, redmineUrl }) => {
    const empty = await createProject();
    try {
      await addMember(empty, 'alice', 'Developer');
      const options = await optionsPage();
      await options.getByLabel('Redmine address').fill(redmineUrl);
      await options.getByRole('button', { name: 'Add' }).click();
      await expect(options.locator('#rb-sites .rb-site-url')).toHaveText([redmineUrl]);

      const page = await context.newPage();
      await openActive(page, `${redmineUrl}/login`);
      await loginAs(page, 'alice', 'alice-password');
      await page.goto(`${redmineUrl}/projects/${empty.identifier}/issues?rb_view=kanban`);
      await expect(page.locator('#rb-kanban p.nodata')).toHaveText('No data to display');
      await expect(page.locator('#rb-kanban table')).toHaveCount(0);
    } finally {
      await deleteProject(empty);
    }
  });
});
