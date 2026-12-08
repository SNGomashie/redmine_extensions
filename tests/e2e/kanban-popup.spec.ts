// Card details popup: mouse hover, safe text, tracker fields, drags and touch taps.
import { test, expect } from './support/fixtures';
import { ensureTracker } from './support/admin';
import { cardOf, cell, center, dragTo, openBoard } from './support/board';
import { loginAs } from './support/login';
import { openActive } from './support/pages';
import {
  addMember,
  createIssue,
  createProject,
  deleteProject,
  getIssue,
  userId,
  type Issue,
  type Project,
} from './support/redmine';
import { Finger } from './support/touch';

const IN_PROGRESS = 2;
const NO_DUE_DATE_TRACKER = 'E2E no due date';

const popup = (page: import('@playwright/test').Page) => page.locator('#rb-card-popup');

test.describe('Card details popup', () => {
  let project: Project;
  let alice: number;
  let described: Issue;
  let scripted: Issue;
  let withDue: Issue;

  let trackerId: number;

  test.beforeEach(async () => {
    trackerId = await ensureTracker(NO_DUE_DATE_TRACKER);
    project = await createProject();
    await addMember(project, 'alice', 'Developer');
    alice = await userId('alice');
    described = await createIssue(project, {
      subject: 'Described task',
      assigned_to_id: alice,
      description: 'First line\n\nof   the description',
      due_date: '2030-01-31',
    });
    scripted = await createIssue(project, {
      subject: 'Scripted task',
      assigned_to_id: alice,
      description: '<script>document.title = "pwned"</script><b>bold</b>',
    });
    withDue = await createIssue(project, { subject: 'With due task', due_date: '2030-03-31' });
  });
  test.afterEach(async () => {
    await deleteProject(project);
  });

  test('resting the mouse on a card shows its author and description', async ({ context, optionsPage, redmineUrl }) => {
    const page = await openBoard({ context, optionsPage, redmineUrl }, project);
    const author = (await getIssue(described.id))['author'] as { name: string };
    const card = cardOf(page, described);
    await card.hover();
    await expect(popup(page)).toBeVisible();
    await expect(popup(page)).toHaveAttribute('role', 'tooltip');
    await expect(popup(page).locator('.rb-popup-description')).toHaveText('First line of the description');
    await expect(popup(page).locator('.attribute.author .value')).toHaveText(author.name);
    await expect(popup(page).locator('.attribute.assigned-to .value')).toHaveText('Alice Demo');
    await expect(popup(page).locator('.attribute.due-date .value')).toHaveText('2030-01-31');
    await expect(popup(page).locator('.attribute.progress table.progress')).toBeVisible();
    await expect(popup(page).locator('.attribute.progress .percent')).toHaveText('0%');
    await expect(card).toHaveAttribute('aria-describedby', 'rb-card-popup');
    expect(await popup(page).evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');

    const box = (await popup(page).boundingBox())!;
    const cardBox = (await card.boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(320);
    expect(box.x).toBeGreaterThanOrEqual(cardBox.x + cardBox.width);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.screenshot({ path: 'tmp/screenshots/kanban-popup.png' });

    await page.mouse.move(1, 1);
    await expect(popup(page)).toBeHidden();
  });

  test('without a description the progress bar stays inside the popup', async ({
    context,
    optionsPage,
    redmineUrl,
  }) => {
    const page = await openBoard({ context, optionsPage, redmineUrl }, project);
    await cardOf(page, withDue).hover();
    await expect(popup(page)).toBeVisible();
    await expect(popup(page).locator('.rb-popup-description')).toHaveCount(0);
    // A set width: sized to its content, the popup came out too narrow for the bar in Firefox.
    const box = (await popup(page).boundingBox())!;
    expect(box.width).toBe(320);
    const bar = (await popup(page).locator('.attribute.progress table.progress').boundingBox())!;
    const percent = (await popup(page).locator('.attribute.progress .percent').boundingBox())!;
    for (const inner of [bar, percent]) {
      expect(inner.x).toBeGreaterThanOrEqual(box.x);
      expect(inner.x + inner.width).toBeLessThanOrEqual(box.x + box.width);
      expect(inner.y + inner.height).toBeLessThanOrEqual(box.y + box.height);
    }
    // The percentage sits next to the bar, on the same line.
    expect(percent.x).toBeGreaterThanOrEqual(bar.x + bar.width);
    expect(Math.abs(percent.y + percent.height / 2 - (bar.y + bar.height / 2))).toBeLessThan(4);
    await page.screenshot({ path: 'tmp/screenshots/kanban-popup-no-description.png' });
  });

  test('a description with markup shows as text', async ({ context, optionsPage, redmineUrl }) => {
    const page = await openBoard({ context, optionsPage, redmineUrl }, project);
    const title = await page.title();
    await cardOf(page, scripted).hover();
    await expect(popup(page).locator('.rb-popup-description')).toHaveText(
      '<script>document.title = "pwned"</script><b>bold</b>',
    );
    await expect(popup(page).locator('script, b')).toHaveCount(0);
    expect(await page.title()).toBe(title);
  });

  test('a tracker with "Due date" disabled has no due date row', async ({ context, optionsPage, redmineUrl }) => {
    // Redmine clears a disabled field on save: the due date is set first, then the tracker drops the field.
    await ensureTracker(NO_DUE_DATE_TRACKER, []);
    const noDue = await createIssue(project, { subject: 'No due task', tracker_id: trackerId, due_date: '2030-02-28' });
    await ensureTracker(NO_DUE_DATE_TRACKER, ['due_date']);
    try {
      expect((await getIssue(noDue.id))['due_date']).toBe('2030-02-28');
      const page = await openBoard({ context, optionsPage, redmineUrl }, project);
      await cardOf(page, withDue).hover();
      await expect(popup(page).locator('.attribute.due-date .value')).toHaveText('2030-03-31');
      await page.mouse.move(1, 1);
      await expect(popup(page)).toBeHidden();
      await cardOf(page, noDue).hover();
      await expect(popup(page).locator('.attribute.author')).toBeVisible();
      await expect(popup(page).locator('.attribute.due-date')).toHaveCount(0);
    } finally {
      // The tracker is global: leave it with every field, like the stock trackers.
      await ensureTracker(NO_DUE_DATE_TRACKER, []);
    }
  });

  test('no popup is visible during or after a drag', async ({ context, optionsPage, redmineUrl }) => {
    const page = await openBoard({ context, optionsPage, redmineUrl }, project);
    const card = cardOf(page, described);
    await card.hover();
    await expect(popup(page)).toBeVisible();
    const start = await center(card);
    const end = await center(cell(page, IN_PROGRESS, alice));
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 10 });
    await expect(page.locator('.rb-card-helper')).toHaveCount(1);
    await expect(popup(page)).toBeHidden();
    // Resting during the drag shows nothing.
    await page.waitForTimeout(600);
    await expect(popup(page)).toBeHidden();
    await page.mouse.up();
    await expect(cell(page, IN_PROGRESS, alice).locator(`.rb-card[data-issue-id="${described.id}"]`)).toBeVisible();
    await expect(page.locator('#rb-kanban .rb-card-saving')).toHaveCount(0);
    // The pointer rests where the card was dropped: still no popup.
    await page.waitForTimeout(600);
    await expect(popup(page)).toBeHidden();
    expect(start.x).not.toBe(end.x);
    // A second drag, released over the dropped card.
    await dragTo(page, cardOf(page, scripted), cell(page, IN_PROGRESS, alice));
    await expect(page.locator('#rb-kanban .rb-card-saving')).toHaveCount(0);
    await page.waitForTimeout(600);
    await expect(popup(page)).toBeHidden();
    // Leaving the card and resting on another one shows it again.
    await page.mouse.move(1, 1);
    await cardOf(page, withDue).hover();
    await expect(popup(page)).toBeVisible();
  });

  test('Escape hides it', async ({ context, optionsPage, redmineUrl }) => {
    const page = await openBoard({ context, optionsPage, redmineUrl }, project);
    await cardOf(page, described).hover();
    await expect(popup(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(popup(page)).toBeHidden();
  });
});

test.describe('Card details popup on a touch screen', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  let project: Project;
  let task: Issue;

  test.beforeEach(async () => {
    project = await createProject();
    await addMember(project, 'alice', 'Developer');
    task = await createIssue(project, {
      subject: 'Tapped task',
      assigned_to_id: await userId('alice'),
      description: 'Shown on tap',
    });
  });
  test.afterEach(async () => {
    await deleteProject(project);
  });

  test('a tap on a card toggles it; a tap on a lane avatar shows the name', async ({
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
    await page.goto(`${redmineUrl}/projects/${project.identifier}/issues?rb_view=kanban`);
    const card = cardOf(page, task);
    await expect(card).toBeVisible();
    const finger = await Finger.of(page);
    const tap = async (point: { x: number; y: number }) => {
      await finger.down(point);
      await finger.up();
    };

    // The card header, not the subject link.
    await tap(await center(card.locator('.rb-card-id')));
    await expect(popup(page)).toBeVisible();
    await expect(popup(page).locator('.rb-popup-description')).toHaveText('Shown on tap');
    const box = (await popup(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await page.screenshot({ path: 'tmp/screenshots/kanban-popup-touch.png' });
    await tap(await center(card.locator('.rb-card-id')));
    await expect(popup(page)).toBeHidden();

    await tap(await center(page.locator('#rb-kanban th.rb-lane .rb-avatar').first()));
    await expect(popup(page)).toHaveText('Alice Demo');
    await tap({ x: 200, y: 20 });
    await expect(popup(page)).toBeHidden();
  });
});
