// Saving moves: a drop changes the issue's status and assignee in Redmine, or the card goes back with a message.
import { test, expect } from './support/fixtures';
import { cardOf, cell, counts, dragOver, dragTo, openBoard } from './support/board';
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

const NEW = 1;
const IN_PROGRESS = 2;

const field = (issue: Issue, key: string): unknown => issue[key];
const idOf = (value: unknown): number | undefined =>
  typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'number' ? value.id : undefined;

test.describe('Kanban: saving moves', () => {
  // Each test gets its own project: moves change the issues.
  let project: Project;
  let alice: number;
  let bob: number;

  test.beforeEach(async () => {
    project = await createProject();
    await addMember(project, 'alice', 'Developer');
    await addMember(project, 'bob', 'Developer');
    await addMember(project, 'carol', 'Reporter');
    alice = await userId('alice');
    bob = await userId('bob');
  });
  test.afterEach(async () => {
    await deleteProject(project);
  });

  const settled = (page: import('@playwright/test').Page) =>
    expect(page.locator('#rb-kanban .rb-card-saving')).toHaveCount(0);

  test('a drop saves the status and the assignee with a journal entry', async ({ context, optionsPage, redmineUrl }) => {
    const task = await createIssue(project, { subject: 'Move me', assigned_to_id: alice });
    await createIssue(project, { subject: 'Bob task', assigned_to_id: bob });
    const page = await openBoard({ context, optionsPage, redmineUrl }, project);
    await expect(cardOf(page, task)).toHaveAttribute('data-editable', 'true');
    const loadedOn = await cardOf(page, task).getAttribute('data-updated-on');

    await dragTo(page, cardOf(page, task), cell(page, IN_PROGRESS, alice));
    await settled(page);
    await expect(cell(page, IN_PROGRESS, alice).locator(`.rb-card[data-issue-id="${task.id}"]`)).toBeVisible();
    let saved = await getIssue(task.id, 'journals');
    expect(idOf(field(saved, 'status'))).toBe(IN_PROGRESS);
    expect(idOf(field(saved, 'assigned_to'))).toBe(alice);
    await expect(cardOf(page, task)).toHaveAttribute('data-updated-on', String(field(saved, 'updated_on')));
    expect(String(field(saved, 'updated_on'))).not.toBe(loadedOn);

    // To bob's lane: only the assignee changes. The card carries the new updated_on, so no conflict.
    await dragTo(page, cardOf(page, task), cell(page, IN_PROGRESS, bob));
    await settled(page);
    await expect(cell(page, IN_PROGRESS, bob).locator(`.rb-card[data-issue-id="${task.id}"]`)).toBeVisible();
    await expect(page.locator('#rb-kanban-flash')).toHaveCount(0);
    saved = await getIssue(task.id, 'journals');
    expect(idOf(field(saved, 'status'))).toBe(IN_PROGRESS);
    expect(idOf(field(saved, 'assigned_to'))).toBe(bob);
    const journals = field(saved, 'journals');
    expect(Array.isArray(journals) ? journals.length : 0).toBe(2);
    const details = JSON.stringify(journals);
    expect(details).toContain('"name":"status_id"');
    expect(details).toContain('"name":"assigned_to_id"');
  });

  test('with every card assigned, a card can still be dropped in the Unassigned lane', async ({
    context,
    optionsPage,
    redmineUrl,
  }) => {
    const task = await createIssue(project, { subject: 'Unassign me', assigned_to_id: alice });
    await createIssue(project, { subject: 'Bob task', assigned_to_id: bob });
    const page = await openBoard({ context, optionsPage, redmineUrl }, project);
    await expect(page.locator('#rb-kanban tr.rb-row').last()).toHaveAttribute('data-assignee-id', '');
    await expect(cell(page, NEW, '').locator('.rb-card')).toHaveCount(0);

    await dragTo(page, cardOf(page, task), cell(page, NEW, ''));
    await settled(page);
    await expect(cell(page, NEW, '').locator(`.rb-card[data-issue-id="${task.id}"]`)).toBeVisible();
    await expect(page.locator('#rb-kanban-flash')).toHaveCount(0);
    const saved = await getIssue(task.id);
    expect(field(saved, 'assigned_to')).toBeUndefined();
    expect(idOf(field(saved, 'status'))).toBe(NEW);
    await page.screenshot({ path: 'tmp/screenshots/kanban-unassigned-lane.png' });
  });

  test("a Reporter's cards cannot be dragged", async ({ context, optionsPage, redmineUrl }) => {
    const task = await createIssue(project, { subject: 'Not mine', assigned_to_id: alice });
    const page = await openBoard({ context, optionsPage, redmineUrl }, project, 'carol');
    await expect(cardOf(page, task)).toHaveAttribute('data-editable', 'false');
    await expect(cardOf(page, task)).toHaveClass(/\brb-card-readonly\b/);

    await dragOver(page, cardOf(page, task), cell(page, IN_PROGRESS, alice));
    await expect(page.locator('.rb-card-helper')).toHaveCount(0);
    await page.mouse.up();
    await expect(cell(page, NEW, alice).locator(`.rb-card[data-issue-id="${task.id}"]`)).toBeVisible();
    expect(idOf(field(await getIssue(task.id), 'status'))).toBe(NEW);
  });

  test('a move the workflow forbids goes back with a message', async ({ context, optionsPage, redmineUrl }) => {
    const task = await createIssue(project, { subject: 'Started', assigned_to_id: alice });
    await updateIssue(task.id, { status_id: IN_PROGRESS });
    const page = await openBoard({ context, optionsPage, redmineUrl }, project);
    await expect(counts(page)).toHaveText(['0', '1', '0', '0', '0', '0']);

    // Developer: In Progress → New is not in Redmine's default workflow.
    await dragTo(page, cardOf(page, task), cell(page, NEW, alice));
    await expect(page.locator('#rb-kanban-flash')).toHaveText(
      'Redmine did not accept this change (workflow or permissions).',
    );
    await settled(page);
    await expect(cell(page, IN_PROGRESS, alice).locator(`.rb-card[data-issue-id="${task.id}"]`)).toBeVisible();
    await expect(counts(page)).toHaveText(['0', '1', '0', '0', '0', '0']);
    await page.screenshot({ path: 'tmp/screenshots/kanban-save.png' });
    expect(idOf(field(await getIssue(task.id), 'status'))).toBe(IN_PROGRESS);
  });

  test('an issue changed after the board loaded goes back with the conflict message', async ({ context, optionsPage, redmineUrl }) => {
    const task = await createIssue(project, { subject: 'Busy', assigned_to_id: alice });
    const page = await openBoard({ context, optionsPage, redmineUrl }, project);
    const loadedOn = await cardOf(page, task).getAttribute('data-updated-on');

    // Someone else edits the issue. updated_on has a one-second resolution: edit until it changes.
    await expect(async () => {
      await updateIssue(task.id, { subject: `Busy ${Date.now()}` });
      expect(field(await getIssue(task.id), 'updated_on')).not.toBe(loadedOn);
    }).toPass({ intervals: [500], timeout: 10_000 });

    await dragTo(page, cardOf(page, task), cell(page, IN_PROGRESS, alice));
    const flash = page.locator('#rb-kanban-flash');
    await expect(flash).toHaveText('This issue was changed by someone else. Reload the board.');
    await settled(page);
    await expect(cell(page, NEW, alice).locator(`.rb-card[data-issue-id="${task.id}"]`)).toBeVisible();
    await expect(counts(page)).toHaveText(['1', '0', '0', '0', '0', '0']);
    expect(idOf(field(await getIssue(task.id), 'status'))).toBe(NEW);

    // The link reloads the board, which then shows the new subject.
    await flash.getByRole('link', { name: 'Reload the board.' }).click();
    await expect(cardOf(page, task).locator('.rb-card-subject')).toContainText('Busy ');
    await expect(page.locator('#rb-kanban-flash')).toHaveCount(0);
  });
});
