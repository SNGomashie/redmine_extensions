// Board filters: tracker, target version and assignee, kept in `rb_*` URL params.
import type { BrowserContext, Page } from '@playwright/test';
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
  type Project,
} from './support/redmine';

const BUG = 1;
const FEATURE = 2;

test.describe('Kanban board filters', () => {
  let project: Project;

  test.beforeAll(async () => {
    project = await createProject();
    await addMember(project, 'alice', 'Developer');
    await addMember(project, 'bob', 'Developer');
    await addGroupMember(project, 'Team Blue', 'Developer');
    const [alice, bob, blue] = [await userId('alice'), await userId('bob'), await groupId('Team Blue')];
    await createIssue(project, { subject: 'Alice bug', tracker_id: BUG, assigned_to_id: alice });
    await createIssue(project, { subject: 'Alice feature', tracker_id: FEATURE, assigned_to_id: alice });
    await createIssue(project, { subject: 'Bob feature', tracker_id: FEATURE, assigned_to_id: bob });
    await createIssue(project, { subject: 'Team bug', tracker_id: BUG, assigned_to_id: blue });
    await createIssue(project, { subject: 'Nobody bug', tracker_id: BUG });
  });
  test.afterAll(async () => {
    await deleteProject(project);
  });

  /** Adds the site in the options page and signs in as alice. */
  async function signInAsAlice({
    context,
    optionsPage,
    redmineUrl,
  }: {
    context: BrowserContext;
    optionsPage: () => Promise<Page>;
    redmineUrl: string;
  }): Promise<Page> {
    const options = await optionsPage();
    await options.getByLabel('Redmine address').fill(redmineUrl);
    await options.getByRole('button', { name: 'Add' }).click();
    await expect(options.locator('#rb-sites .rb-site-url')).toHaveText([redmineUrl]);
    const page = await context.newPage();
    await openActive(page, `${redmineUrl}/login`);
    await loginAs(page, 'alice', 'alice-password');
    return page;
  }

  const subjects = (page: Page) => page.locator('#rb-kanban table.rb-kanban .rb-card-subject');
  const filter = (page: Page, label: string) => page.locator('form.rb-filters').getByLabel(label, { exact: true });
  const apply = (page: Page) => page.locator('form.rb-filters').getByRole('button', { name: 'Apply' });

  test('filters by tracker and by "<< me >>", then clears', async ({ context, optionsPage, redmineUrl }) => {
    const page = await signInAsAlice({ context, optionsPage, redmineUrl });
    await page.goto(`${redmineUrl}/projects/${project.identifier}`);
    await page.locator('#main-menu a.rb-kanban').click();
    await expect(subjects(page)).toHaveCount(5);
    await expect(page.locator('form.rb-filters legend')).toHaveText('Filters');
    await expect(filter(page, 'Tracker')).toHaveValue('');
    await expect(filter(page, 'Assignee').locator('option')).toHaveText([
      'All',
      '<< me >>',
      'Alice Demo',
      'Bob Demo',
      'Team Blue',
    ]);

    // Tracker: only that tracker's cards.
    await filter(page, 'Tracker').selectOption({ label: 'Feature' });
    await apply(page).click();
    await expect(page).toHaveURL(
      `${redmineUrl}/projects/${project.identifier}/issues?rb_view=kanban&rb_tracker=${FEATURE}`,
    );
    await expect(subjects(page)).toHaveText(['Alice feature', 'Bob feature']);
    await expect(filter(page, 'Tracker')).toHaveValue(String(FEATURE));

    // "<< me >>" as alice: her cards and Team Blue's.
    await filter(page, 'Tracker').selectOption({ label: 'All' });
    await filter(page, 'Assignee').selectOption({ label: '<< me >>' });
    await apply(page).click();
    await expect(page).toHaveURL(/[?&]rb_assignee=me$/);
    await expect(page.locator('#rb-kanban .rb-card')).toHaveCount(3);
    await expect(subjects(page)).toHaveText(['Alice bug', 'Alice feature', 'Team bug']);
    await expect(filter(page, 'Assignee')).toHaveValue('me');
    await page.screenshot({ path: 'tmp/screenshots/kanban-filters.png', fullPage: true });

    // Clear: back to every card.
    await page.locator('form.rb-filters a.icon-reload').click();
    await expect(page).toHaveURL(`${redmineUrl}/projects/${project.identifier}/issues?rb_view=kanban`);
    await expect(subjects(page)).toHaveCount(5);
    await expect(filter(page, 'Assignee')).toHaveValue('');
  });

  test('ignores a value that is not in its list', async ({ context, optionsPage, redmineUrl }) => {
    const page = await signInAsAlice({ context, optionsPage, redmineUrl });
    await page.goto(`${redmineUrl}/projects/${project.identifier}/issues?rb_view=kanban&rb_tracker=999999`);
    await expect(subjects(page)).toHaveCount(5);
    await expect(filter(page, 'Tracker')).toHaveValue('');
  });

  test("leaves Redmine's own issue query alone", async ({ context, optionsPage, redmineUrl }) => {
    const page = await signInAsAlice({ context, optionsPage, redmineUrl });
    await page.goto(`${redmineUrl}/projects/${project.identifier}/issues?rb_view=kanban`);
    await filter(page, 'Tracker').selectOption({ label: 'Bug' });
    await filter(page, 'Closed issues').selectOption({ label: 'Last 90 days' });
    await apply(page).click();
    await expect(page).toHaveURL(/[?&]rb_closed=90$/);
    await expect(subjects(page)).toHaveCount(3);

    await page.locator('#main-menu a.issues').click();
    await expect(page.locator('table.list.issues')).toBeVisible();
    // Redmine's default query: the open-status filter only, every tracker listed.
    await expect(page.locator('#tr_status_id')).toBeVisible();
    await expect(page.locator('#tr_tracker_id')).toHaveCount(0);
    await expect(page.locator('table.list.issues tr.issue')).toHaveCount(5);
  });
});
