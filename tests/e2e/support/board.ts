// Board helpers shared by the Kanban specs: open the board as a user, find cells and cards, drag with the mouse.
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { loginAs } from './login';
import { openActive } from './pages';
import type { Issue, Project } from './redmine';

export const cell = (page: Page, status: number, assignee: number | '') =>
  page.locator(`#rb-kanban td.rb-cell[data-status-id="${status}"][data-assignee-id="${assignee}"]`);
export const cardOf = (page: Page, issue: Issue) => page.locator(`#rb-kanban .rb-card[data-issue-id="${issue.id}"]`);
export const counts = (page: Page) => page.locator('#rb-kanban th.rb-column .rb-count');

export async function center(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('not visible');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Presses on `from` and moves in steps over `to`, the button still down. */
export async function dragOver(page: Page, from: Locator, to: Locator): Promise<void> {
  const start = await center(from);
  const end = await center(to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 10 });
}

/** Drags `from` over `to` and releases there. */
export async function dragTo(page: Page, from: Locator, to: Locator): Promise<void> {
  await dragOver(page, from, to);
  await page.mouse.up();
}

export interface BoardFixtures {
  context: BrowserContext;
  optionsPage: () => Promise<Page>;
  redmineUrl: string;
}

/** Adds the site, signs in as `login` and opens the project's board from the Kanban tab. */
export async function openBoard(
  { context, optionsPage, redmineUrl }: BoardFixtures,
  project: Project,
  login = 'alice',
  password = `${login}-password`,
): Promise<Page> {
  const options = await optionsPage();
  await options.getByLabel('Redmine address').fill(redmineUrl);
  await options.getByRole('button', { name: 'Add' }).click();
  await expect(options.locator('#rb-sites .rb-site-url')).toHaveText([redmineUrl]);
  const page = await context.newPage();
  await openActive(page, `${redmineUrl}/login`);
  await loginAs(page, login, password);
  await page.goto(`${redmineUrl}/projects/${project.identifier}`);
  await page.locator('#main-menu a.rb-kanban').click();
  await expect(page.locator('#rb-kanban .rb-card').first()).toBeVisible();
  return page;
}
