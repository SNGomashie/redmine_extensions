// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { moveSaver } from '../../src/features/kanban/moves';
import type { Move, SaveResult } from '../../src/features/kanban/save';
import { h } from '../../src/lib/dom';
import type { Issue } from '../../src/lib/redmine/endpoints';
import { installChromeFake, uninstallChromeFake } from './fakes/chrome';

const OLD = '2026-12-01T10:00:00Z';
const NEW = '2026-12-08T09:00:00Z';
const RELOAD = 'http://redmine:3000/projects/demo/issues?rb_view=kanban';

const card = (id: number, rank: number) =>
  h('div', {
    class: 'rb-card',
    'data-issue-id': id,
    'data-priority-rank': rank,
    'data-editable': 'true',
    'data-updated-on': OLD,
  });

/** Lanes 5 (alice) and '' (unassigned) × statuses 1 (New) and 2 (In Progress). */
function board(): HTMLElement {
  const column = (id: number, count: number) =>
    h('th', { class: 'rb-column', 'data-status-id': id }, h('span', { class: 'rb-count' }, String(count)));
  const cell = (status: number, assignee: string, ...cards: HTMLElement[]) =>
    h('td', { class: 'rb-cell', 'data-status-id': status, 'data-assignee-id': assignee }, ...cards);
  return h(
    'div',
    { id: 'rb-kanban' },
    h('form', { class: 'rb-filters' }),
    h(
      'table',
      {},
      h('thead', {}, h('tr', {}, column(1, 2), column(2, 0))),
      h(
        'tbody',
        {},
        h('tr', {}, cell(1, '5', card(10, 2), card(11, 1)), cell(2, '5')),
        h('tr', {}, cell(1, ''), cell(2, '')),
      ),
    ),
  );
}

const q = (root: ParentNode, selector: string): HTMLElement => {
  const found = root.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`missing ${selector}`);
  return found;
};
const cellOf = (root: ParentNode, status: number, assignee: string) =>
  q(root, `td.rb-cell[data-status-id="${status}"][data-assignee-id="${assignee}"]`);
const cardEl = (root: ParentNode, id: number) => q(root, `.rb-card[data-issue-id="${id}"]`);
const counts = (root: ParentNode) => [...root.querySelectorAll('.rb-count')].map((c) => c.textContent);
const issue = (statusId: number, assigneeId: number | null, updatedOn = NEW): Issue => ({
  id: 10,
  subject: 'Ten',
  projectId: 1,
  tracker: { id: 1, name: 'Bug' },
  status: { id: statusId, name: `S${statusId}`, isClosed: false },
  priority: { id: 2, name: 'Normal' },
  author: { id: 1, name: 'Admin' },
  ...(assigneeId === null ? {} : { assignee: { id: assigneeId, name: `P${assigneeId}` } }),
  description: '',
  startDate: null,
  dueDate: null,
  doneRatio: 0,
  updatedOn,
  closedOn: null,
});

describe('moveSaver', () => {
  let root: HTMLElement;

  beforeEach(() => {
    installChromeFake();
    root = board();
    document.body.replaceChildren(root);
  });
  afterEach(() => {
    uninstallChromeFake();
    document.body.replaceChildren();
  });

  /** Moves card 10 to `to` like the drag engine does (card moved, counts updated), then saves it. */
  async function drop(result: SaveResult, to = cellOf(root, 2, '')): Promise<{ save: ReturnType<typeof vi.fn> }> {
    let resolve: (value: SaveResult) => void = () => undefined;
    const save = vi.fn<(move: Move) => Promise<SaveResult>>(() => new Promise<SaveResult>((r) => (resolve = r)));
    const onMove = moveSaver({ root, save, reloadUrl: RELOAD });
    const from = cellOf(root, 1, '5');
    const moving = cardEl(root, 10);
    to.append(moving);
    q(root, 'th.rb-column[data-status-id="1"] .rb-count').textContent = '1';
    q(root, 'th.rb-column[data-status-id="2"] .rb-count').textContent = '1';
    const done = onMove(moving, from, to);
    expect(moving.classList.contains('rb-card-saving')).toBe(true);
    resolve(result);
    await done;
    expect(moving.classList.contains('rb-card-saving')).toBe(false);
    return { save };
  }

  it("saves the target cell's status and assignee and keeps the card there with the new updated_on", async () => {
    const { save } = await drop({ ok: true, issue: issue(2, 5) }, cellOf(root, 2, '5'));
    expect(save).toHaveBeenCalledWith({ issueId: 10, updatedOn: OLD, statusId: 2, assigneeId: 5 });
    expect(cardEl(cellOf(root, 2, '5'), 10)).toBeTruthy();
    expect(cardEl(root, 10).dataset['updatedOn']).toBe(NEW);
    expect(counts(root)).toEqual(['1', '1']);
    expect(root.querySelector('.flash')).toBeNull();
  });

  it('idle() resolves once every save in flight has its answer', async () => {
    let resolve: (value: SaveResult) => void = () => undefined;
    const save = vi.fn<(move: Move) => Promise<SaveResult>>(() => new Promise<SaveResult>((r) => (resolve = r)));
    const onMove = moveSaver({ root, save, reloadUrl: RELOAD });
    await onMove.idle();
    const moving = cardEl(root, 10);
    const to = cellOf(root, 2, '');
    to.append(moving);
    void onMove(moving, cellOf(root, 1, '5'), to);
    let idle = false;
    void onMove.idle().then(() => (idle = true));
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(idle).toBe(false);
    resolve({ ok: true, issue: issue(2, null) });
    await new Promise((r) => setTimeout(r, 0));
    expect(idle).toBe(true);
  });

  it('sends a null assignee for the Unassigned lane', async () => {
    const { save } = await drop({ ok: true, issue: issue(2, null) });
    expect(save).toHaveBeenCalledWith({ issueId: 10, updatedOn: OLD, statusId: 2, assigneeId: null });
  });

  it('reverts on a conflict and shows the message with a reload link above the board', async () => {
    await drop({ ok: false, reason: 'conflict', issue: issue(1, 5) });
    expect([...cellOf(root, 1, '5').children].map((c) => c.getAttribute('data-issue-id'))).toEqual(['10', '11']);
    expect(counts(root)).toEqual(['2', '0']);
    const flash = q(root, '#rb-kanban-flash');
    expect(root.firstElementChild).toBe(flash);
    expect(flash.classList.contains('flash')).toBe(true);
    expect(flash.classList.contains('error')).toBe(true);
    expect(flash.textContent).toBe('kanban_move_conflict kanban_move_reload');
    expect(q(flash, 'a').getAttribute('href')).toBe(RELOAD);
    expect(cardEl(root, 10).dataset['updatedOn']).toBe(OLD);
  });

  it('reverts when Redmine did not accept the change', async () => {
    await drop({ ok: false, reason: 'not_accepted', issue: issue(1, 5) });
    expect(cardEl(cellOf(root, 1, '5'), 10)).toBeTruthy();
    expect(counts(root)).toEqual(['2', '0']);
    expect(q(root, '#rb-kanban-flash').textContent).toBe('kanban_move_not_accepted');
    expect(cardEl(root, 10).dataset['updatedOn']).toBe(NEW);
  });

  it('puts a partly accepted move where Redmine has the issue now', async () => {
    // Asked for In Progress + unassigned; Redmine took the status but kept alice.
    await drop({ ok: false, reason: 'not_accepted', issue: issue(2, 5) });
    expect(cardEl(cellOf(root, 2, '5'), 10)).toBeTruthy();
    expect(counts(root)).toEqual(['1', '1']);
    expect(cardEl(root, 10).dataset['updatedOn']).toBe(NEW);
  });

  it('reverts and keeps the old updated_on when the actual cell is not on the board', async () => {
    await drop({ ok: false, reason: 'not_accepted', issue: issue(9, 5) });
    expect(cardEl(cellOf(root, 1, '5'), 10)).toBeTruthy();
    expect(cardEl(root, 10).dataset['updatedOn']).toBe(OLD);
  });

  it("shows Redmine's validation messages", async () => {
    await drop({ ok: false, reason: 'invalid', messages: ['Assignee is invalid', '<b>x</b>'] });
    expect(cardEl(cellOf(root, 1, '5'), 10)).toBeTruthy();
    const flash = q(root, '#rb-kanban-flash');
    expect(flash.textContent).toBe('Assignee is invalid, <b>x</b>');
    expect(flash.querySelector('b')).toBeNull();
  });

  it.each([
    ['forbidden', 'kanban_move_forbidden'],
    ['not_found', 'kanban_move_not_found'],
    ['network', 'kanban_move_network'],
    ['failed', 'kanban_move_failed'],
  ] as const)('reverts with a message on %s', async (reason, message) => {
    await drop({ ok: false, reason });
    expect(cardEl(cellOf(root, 1, '5'), 10)).toBeTruthy();
    expect(counts(root)).toEqual(['2', '0']);
    expect(q(root, '#rb-kanban-flash').textContent).toBe(message);
  });

  it('leaves the card where it was dropped when the result is unknown, with a reload link', async () => {
    await drop({ ok: false, reason: 'unknown' });
    expect(cardEl(cellOf(root, 2, ''), 10)).toBeTruthy();
    expect(counts(root)).toEqual(['1', '1']);
    const flash = q(root, '#rb-kanban-flash');
    expect(flash.textContent).toBe('kanban_move_unknown kanban_move_reload');
    expect(q(flash, 'a').getAttribute('href')).toBe(RELOAD);
    // The old updated_on stays: the next drop of this card reports a conflict instead of overwriting.
    expect(cardEl(root, 10).dataset['updatedOn']).toBe(OLD);
  });

  it("does not clear another card's message when a move succeeds", async () => {
    await drop({ ok: false, reason: 'failed' });
    const onMove = moveSaver({ root, save: () => Promise.resolve({ ok: true, issue: { ...issue(2, 5), id: 11 } }), reloadUrl: RELOAD });
    const other = cardEl(root, 11);
    cellOf(root, 2, '5').append(other);
    await onMove(other, cellOf(root, 1, '5'), cellOf(root, 2, '5'));
    expect(q(root, '#rb-kanban-flash').textContent).toBe('kanban_move_failed');
  });

  it('keeps one flash, and a later successful move clears it', async () => {
    await drop({ ok: false, reason: 'failed' });
    await drop({ ok: false, reason: 'network' });
    expect(root.querySelectorAll('.flash')).toHaveLength(1);
    expect(q(root, '#rb-kanban-flash').textContent).toBe('kanban_move_network');
    await drop({ ok: true, issue: issue(2, null) });
    expect(root.querySelector('.flash')).toBeNull();
  });

  it('reverts when the save itself throws', async () => {
    const onMove = moveSaver({ root, save: () => Promise.reject(new Error('boom')), reloadUrl: RELOAD });
    const from = cellOf(root, 1, '5');
    const moving = cardEl(root, 10);
    cellOf(root, 2, '').append(moving);
    await onMove(moving, from, cellOf(root, 2, ''));
    expect(cardEl(from, 10)).toBeTruthy();
    expect(moving.classList.contains('rb-card-saving')).toBe(false);
    expect(q(root, '#rb-kanban-flash').textContent).toBe('kanban_move_failed');
  });
});
