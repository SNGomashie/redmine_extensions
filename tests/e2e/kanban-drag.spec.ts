// Drag and drop with the mouse: the card moves on the page at once (saving is covered in kanban-save.spec.ts).
import { test, expect } from './support/fixtures';
import { cardOf, cell, center, counts, dragOver, openBoard, type BoardFixtures } from './support/board';
import { addMember, createIssue, createProject, deleteProject, userId, type Issue, type Project } from './support/redmine';

const NEW = 1;
const IN_PROGRESS = 2;
const HIGH = 3;

test.describe('Kanban drag and drop', () => {
  // Drops are saved: each test gets its own project and issues.
  let project: Project;
  let alice: number;
  let first: Issue;
  let second: Issue;
  let high: Issue;

  test.beforeEach(async () => {
    project = await createProject();
    await addMember(project, 'alice', 'Developer');
    alice = await userId('alice');
    first = await createIssue(project, { subject: 'First task', assigned_to_id: alice });
    second = await createIssue(project, { subject: 'Second task', assigned_to_id: alice });
    high = await createIssue(project, { subject: 'High task', assigned_to_id: alice, priority_id: HIGH });
  });
  test.afterEach(async () => {
    await deleteProject(project);
  });

  const openAliceBoard = async (fixtures: BoardFixtures) => {
    const page = await openBoard(fixtures, project);
    await expect(cardOf(page, first)).toBeVisible();
    return page;
  };

  test('moves a card to another cell, sorted, with counts; a drag does not open the issue', async ({ context, optionsPage, redmineUrl }) => {
    const page = await openAliceBoard({ context, optionsPage, redmineUrl });
    const boardUrl = page.url();
    await expect(counts(page)).toHaveText(['3', '0', '0', '0', '0', '0']);
    await expect(cardOf(page, first)).toHaveAttribute('data-editable', 'true');

    // Grab the subject link of the high-priority card and drop it in In Progress.
    await dragOver(page, cardOf(page, high).locator('.rb-card-subject a'), cell(page, IN_PROGRESS, alice));
    await expect(cardOf(page, high)).toHaveClass(/\brb-dragging\b/);
    await expect(cell(page, IN_PROGRESS, alice)).toHaveClass(/\brb-drop-target\b/);
    await expect(page.locator('.rb-card-helper')).toHaveCount(1);
    await page.screenshot({ path: 'tmp/screenshots/kanban-drag.png' });
    await page.mouse.up();

    await expect(cell(page, IN_PROGRESS, alice).locator('.rb-card')).toHaveCount(1);
    await expect(cell(page, IN_PROGRESS, alice).locator(`.rb-card[data-issue-id="${high.id}"]`)).toBeVisible();
    await expect(counts(page)).toHaveText(['2', '1', '0', '0', '0', '0']);
    await expect(page.locator('.rb-card-helper')).toHaveCount(0);
    await expect(cardOf(page, high)).not.toHaveClass(/\brb-dragging\b/);
    await expect(page.locator('#rb-kanban .rb-drop-target')).toHaveCount(0);
    expect(page.url()).toBe(boardUrl);

    // Sorted, not appended: Second task goes after High task; First task (same priority, lower id) before it.
    await dragOver(page, cardOf(page, second), cell(page, IN_PROGRESS, alice));
    await page.mouse.up();
    await dragOver(page, cardOf(page, first), cell(page, IN_PROGRESS, alice));
    await page.mouse.up();
    await expect(cell(page, IN_PROGRESS, alice).locator('.rb-card-subject')).toHaveText([
      'High task',
      'First task',
      'Second task',
    ]);
    await expect(counts(page)).toHaveText(['0', '3', '0', '0', '0', '0']);
    // A card cannot be dragged again until its save is answered.
    await expect(page.locator('#rb-kanban .rb-card-saving')).toHaveCount(0);

    // A drag that starts and ends on the subject link does not open the issue. (In Chromium the card's pointer
    // capture already keeps the click off the link; the engine also cancels that click, see the unit tests.)
    const link = cardOf(page, first).locator('.rb-card-subject a');
    const spot = await center(link);
    await page.mouse.move(spot.x, spot.y);
    await page.mouse.down();
    await page.mouse.move(spot.x + 40, spot.y + 40, { steps: 5 });
    await expect(page.locator('.rb-card-helper')).toHaveCount(1);
    await page.mouse.move(spot.x, spot.y, { steps: 5 });
    await page.mouse.up();
    await expect(page.locator('.rb-card-helper')).toHaveCount(0);
    // Give a navigation the time to start before checking it did not.
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(boardUrl);
    await expect(cell(page, IN_PROGRESS, alice).locator('.rb-card')).toHaveCount(3);
  });

  test('Escape and a release over the header row put the card back; a plain click opens the issue', async ({ context, optionsPage, redmineUrl }) => {
    const page = await openAliceBoard({ context, optionsPage, redmineUrl });
    const home = cell(page, NEW, alice);
    await expect(home.locator('.rb-card')).toHaveCount(3);

    // Escape mid-drag, then release over another cell.
    await dragOver(page, cardOf(page, first).locator('.rb-card-subject a'), cell(page, IN_PROGRESS, alice));
    await expect(page.locator('.rb-card-helper')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('.rb-card-helper')).toHaveCount(0);
    await page.mouse.up();
    await expect(home.locator(`.rb-card[data-issue-id="${first.id}"]`)).toBeVisible();
    await expect(counts(page)).toHaveText(['3', '0', '0', '0', '0', '0']);
    await expect(page.locator('#rb-kanban .rb-drop-target')).toHaveCount(0);

    // Release over the header row.
    await dragOver(page, cardOf(page, first), page.locator('#rb-kanban th.rb-column').nth(1));
    await expect(page.locator('#rb-kanban .rb-drop-target')).toHaveCount(0);
    await page.mouse.up();
    await expect(home.locator(`.rb-card[data-issue-id="${first.id}"]`)).toBeVisible();
    await expect(counts(page)).toHaveText(['3', '0', '0', '0', '0', '0']);
    await expect(page.locator('.rb-card-helper')).toHaveCount(0);

    // A plain click on the subject still opens the issue.
    await cardOf(page, first).locator('.rb-card-subject a').click();
    await expect(page).toHaveURL(new RegExp(`/issues/${first.id}$`));
  });
});
