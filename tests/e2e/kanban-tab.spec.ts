// Kanban menu tab and board route: the tab follows Issues in the project menu and opens the board in Redmine.
import { test, expect } from './support/fixtures';
import { loginAs } from './support/login';
import { openActive } from './support/pages';
import {
  addMember,
  createIssue,
  createProject,
  deleteProject,
  setProjectModules,
  type Project,
} from './support/redmine';

test.describe('Kanban tab', () => {
  let project: Project;

  test.beforeAll(async () => {
    project = await createProject();
    await addMember(project, 'alice', 'Developer');
    await createIssue(project, { subject: 'First card' });
    await createIssue(project, { subject: 'Second card' });
  });
  test.afterAll(async () => {
    await deleteProject(project);
  });

  test('opens the board from the project menu; no tab without issue tracking or without the site', async ({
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
    const projectUrl = `${redmineUrl}/projects/${project.identifier}`;
    await page.goto(projectUrl);

    const tabs = page.locator('#main-menu > ul > li > a');
    const names = await tabs.evaluateAll((links: Element[]) => links.map((a) => a.className.split(' ')[0] ?? ''));
    expect(names[names.indexOf('issues') + 1]).toBe('rb-kanban');
    const kanbanTab = page.locator('#main-menu a.rb-kanban');
    await expect(kanbanTab).toHaveText('Kanban');

    await kanbanTab.click();
    await expect(page).toHaveURL(`${redmineUrl}/projects/${project.identifier}/issues?rb_view=kanban`);
    await expect(page.locator('#rb-kanban table.rb-kanban .rb-card')).toHaveCount(2);
    await expect(page.locator('#main-menu a.rb-kanban')).toHaveClass(/\bselected\b/);
    await expect(page.locator('#main-menu a.issues')).not.toHaveClass(/\bselected\b/);
    await expect(page.locator('table.list.issues')).toHaveCount(0);
    await expect(page.locator('#content')).toHaveCount(0);
    await expect(page.locator('#sidebar')).toBeHidden();
    await expect(page.locator('#main')).toHaveClass(/\bnosidebar\b/);
    await expect(page).toHaveTitle(/^Kanban - /);
    // The board takes #content's place in Redmine's layout: full width, text starts at the left padding.
    const main = await page.locator('#main').boundingBox();
    const board = await page.locator('#rb-kanban').boundingBox();
    const table = await page.locator('#rb-kanban table.rb-kanban').boundingBox();
    expect(main && board && table).toBeTruthy();
    if (main && board && table) {
      expect(board.width).toBeGreaterThanOrEqual(main.width - 1);
      expect(table.x - board.x).toBeGreaterThan(10);
      expect(table.x - board.x).toBeLessThan(40);
    }
    await page.screenshot({ path: 'tmp/screenshots/kanban-tab.png' });

    // The site removed from the options: the content script is gone, so is the tab.
    await options.bringToFront();
    await options.locator('#rb-sites li').filter({ hasText: redmineUrl }).getByRole('button', { name: 'Remove' }).click();
    await expect(options.locator('#rb-sites')).toContainText('No Redmine site yet.');
    await page.bringToFront();
    await expect(async () => {
      await page.goto(projectUrl);
      await expect(page.locator('#main-menu a.issues')).toBeVisible();
      await expect(page.locator('html')).not.toHaveAttribute('data-rb-ext', /.*/, { timeout: 500 });
    }).toPass({ timeout: 15_000 });
    await expect(page.locator('#main-menu a.rb-kanban')).toHaveCount(0);

    // Site back, issue tracking off: no Issues tab, no Kanban tab.
    await options.bringToFront();
    await options.getByLabel('Redmine address').fill(redmineUrl);
    await options.getByRole('button', { name: 'Add' }).click();
    await page.bringToFront();
    await openActive(page, projectUrl);
    await expect(page.locator('#main-menu a.rb-kanban')).toBeVisible();
    await setProjectModules(project, ['time_tracking']);
    await page.goto(projectUrl);
    await expect(page.locator('html[data-rb-ext="active"]')).toBeAttached();
    await expect(page.locator('#main-menu a.overview')).toBeVisible();
    await expect(page.locator('#main-menu a.issues')).toHaveCount(0);
    await expect(page.locator('#main-menu a.rb-kanban')).toHaveCount(0);
  });
});
