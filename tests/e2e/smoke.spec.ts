// Smoke test for the e2e harness: the extension loads, the options page opens, Redmine logins and the REST
// factory work.
import { test, expect } from './support/fixtures';
import { loginAs } from './support/login';
import { addMember, createIssue, createProject, deleteProject, type Project } from './support/redmine';

test.describe('smoke', () => {
  let project: Project | undefined;

  test.afterAll(async () => {
    if (project) await deleteProject(project);
  });

  test('the service worker starts', ({ extensionId }) => {
    expect(extensionId).toMatch(/^[a-p]{32}$/);
  });

  test('the options page opens and shows its title', async ({ optionsPage }) => {
    const page = await optionsPage();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Boards for Redmine settings');
    await expect(page).toHaveTitle('Boards for Redmine');
  });

  test('alice logs in and sees boards-demo in her projects', async ({ context, redmineUrl }) => {
    const page = await context.newPage();
    await loginAs(page, 'alice', 'alice-password');
    // Redmine's "my projects" filter: only projects alice is a member of (boards-demo is public).
    await page.goto(`${redmineUrl}/projects?set_filter=1&f[]=id&op[id]==&v[id][]=mine&display_type=list`);
    await expect(page.locator('#content').getByRole('link', { name: 'Boards Demo', exact: true })).toBeVisible();
  });

  test('a factory project shows its issues to a member', async ({ context, redmineUrl }) => {
    project = await createProject();
    await addMember(project, 'alice', 'Developer');
    await createIssue(project, { subject: 'Smoke issue one' });
    await createIssue(project, { subject: 'Smoke issue two' });

    const page = await context.newPage();
    await loginAs(page, 'alice', 'alice-password');
    await page.goto(`${redmineUrl}/projects/${project.identifier}/issues`);
    const subjects = page.locator('table.list.issues td.subject');
    await expect(subjects).toHaveCount(2);
    await expect(subjects).toContainText(['Smoke issue two', 'Smoke issue one']);
    await page.screenshot({ path: 'tmp/screenshots/smoke-issue-list.png' });
  });
});
