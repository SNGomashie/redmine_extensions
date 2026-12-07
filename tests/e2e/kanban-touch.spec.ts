// Touch drag (long press) and auto-scroll on a phone-sized screen.
import { test, expect } from './support/fixtures';
import { cardOf, cell, center } from './support/board';
import { loginAs } from './support/login';
import { openActive } from './support/pages';
import { addMember, createIssue, createProject, deleteProject, getIssue, userId, type Issue, type Project } from './support/redmine';
import { Finger } from './support/touch';
import type { Page } from '@playwright/test';

const NEW = 1;
const IN_PROGRESS = 2;

const statusOf = async (issue: Issue): Promise<unknown> => {
  const status = (await getIssue(issue.id))['status'];
  return typeof status === 'object' && status !== null && 'id' in status ? status.id : undefined;
};

test.describe('Kanban on a touch screen', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  let project: Project;
  let alice: number;
  let first: Issue;
  let second: Issue;

  test.beforeEach(async () => {
    project = await createProject();
    await addMember(project, 'alice', 'Developer');
    alice = await userId('alice');
    first = await createIssue(project, { subject: 'First task', assigned_to_id: alice });
    second = await createIssue(project, { subject: 'Second task', assigned_to_id: alice });
  });
  test.afterEach(async () => {
    await deleteProject(project);
  });

  // On a phone, Redmine folds the project menu away: open the board address the Kanban tab links to.
  const openPhoneBoard = async ({ optionsPage, context, redmineUrl }: { optionsPage: () => Promise<Page>; context: import('@playwright/test').BrowserContext; redmineUrl: string }) => {
    const options = await optionsPage();
    await options.getByLabel('Redmine address').fill(redmineUrl);
    await options.getByRole('button', { name: 'Add' }).click();
    await expect(options.locator('#rb-sites .rb-site-url')).toHaveText([redmineUrl]);
    const page = await context.newPage();
    await openActive(page, `${redmineUrl}/login`);
    await loginAs(page, 'alice', 'alice-password');
    await page.goto(`${redmineUrl}/projects/${project.identifier}/issues?rb_view=kanban`);
    await expect(cardOf(page, first)).toBeVisible();
    const board = page.locator('#rb-kanban .rb-kanban-scroll');
    // The board is wider than the screen: it scrolls sideways.
    expect(await board.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    return page;
  };

  // Records whether a drag helper ever appeared on the page.
  const watchHelper = (page: Page) =>
    page.evaluate(() => {
      const flag = document.documentElement;
      new MutationObserver(() => {
        if (document.querySelector('.rb-card-helper')) flag.dataset['sawHelper'] = 'yes';
      }).observe(document.body, { childList: true, subtree: true });
    });

  test('a long press drags a card to another cell and saves it', async ({ context, optionsPage, redmineUrl }) => {
    const page = await openPhoneBoard({ context, optionsPage, redmineUrl });
    const finger = await Finger.of(page);
    const target = cell(page, IN_PROGRESS, alice);
    await target.scrollIntoViewIfNeeded();
    const end = await center(target);
    expect(end.x).toBeLessThan(390 - 40);

    await finger.longPress(await center(cardOf(page, first)));
    await expect(page.locator('.rb-card-helper')).toHaveCount(1);
    await expect(cardOf(page, first)).toHaveClass(/\brb-dragging\b/);
    await finger.move(end);
    await expect(target).toHaveClass(/\brb-drop-target\b/);
    await page.screenshot({ path: 'tmp/screenshots/kanban-touch.png' });
    await finger.up();

    await expect(target.locator(`.rb-card[data-issue-id="${first.id}"]`)).toBeVisible();
    await expect(page.locator('.rb-card-helper')).toHaveCount(0);
    await expect(page.locator('#rb-kanban .rb-card-saving')).toHaveCount(0);
    expect(await statusOf(first)).toBe(IN_PROGRESS);
    await expect(page).toHaveURL(/rb_view=kanban/);
  });

  test('a quick swipe on a card scrolls the board without dragging', async ({ context, optionsPage, redmineUrl }) => {
    const page = await openPhoneBoard({ context, optionsPage, redmineUrl });
    await watchHelper(page);
    const board = page.locator('#rb-kanban .rb-kanban-scroll');
    expect(await board.evaluate((el) => el.scrollLeft)).toBe(0);
    const finger = await Finger.of(page);
    const start = await center(cardOf(page, second));
    await finger.down(start);
    await finger.move({ x: start.x - 150, y: start.y }, 10, 10);
    await finger.up();

    await expect.poll(() => board.evaluate((el) => el.scrollLeft)).toBeGreaterThan(50);
    await page.waitForTimeout(500);
    await expect(page.locator('html')).not.toHaveAttribute('data-saw-helper', 'yes');
    await expect(cell(page, NEW, alice).locator('.rb-card')).toHaveCount(2);
    expect(await statusOf(second)).toBe(NEW);
  });

  test('dragging near the right edge scrolls a board wider than the screen', async ({ context, optionsPage, redmineUrl }) => {
    const page = await openPhoneBoard({ context, optionsPage, redmineUrl });
    const board = page.locator('#rb-kanban .rb-kanban-scroll');
    const before = await board.evaluate((el) => el.scrollLeft);
    const finger = await Finger.of(page);
    const start = await center(cardOf(page, first));
    await finger.longPress(start);
    await expect(page.locator('.rb-card-helper')).toHaveCount(1);
    await finger.move({ x: 385, y: start.y });
    await expect.poll(() => board.evaluate((el) => el.scrollLeft)).toBeGreaterThan(before + 100);
    // Escape puts the card back.
    await page.keyboard.press('Escape');
    await finger.up();
    await expect(page.locator('.rb-card-helper')).toHaveCount(0);
    await expect(cell(page, NEW, alice).locator(`.rb-card[data-issue-id="${first.id}"]`)).toBeAttached();
  });

  test('a mouse drag near the right edge scrolls the board too', async ({ context, optionsPage, redmineUrl }) => {
    const page = await openPhoneBoard({ context, optionsPage, redmineUrl });
    const board = page.locator('#rb-kanban .rb-kanban-scroll');
    const start = await center(cardOf(page, first));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(385, start.y, { steps: 10 });
    await expect(page.locator('.rb-card-helper')).toHaveCount(1);
    await expect.poll(() => board.evaluate((el) => el.scrollLeft)).toBeGreaterThan(100);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(cell(page, NEW, alice).locator(`.rb-card[data-issue-id="${first.id}"]`)).toBeAttached();
  });
});
