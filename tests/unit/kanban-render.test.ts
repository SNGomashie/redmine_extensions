// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildBoard, type BoardInput, type Card } from '../../src/features/kanban/board';
import { initials, priorityPositionNames, renderBoard } from '../../src/features/kanban/render';
import type { Issue, IssuePriority, IssueStatus, Membership } from '../../src/lib/redmine/endpoints';
import { installChromeFake, uninstallChromeFake } from './fakes/chrome';

const SITE = 'http://redmine:3000/redmine';

const statuses: IssueStatus[] = [
  { id: 1, name: 'New', isClosed: false },
  { id: 2, name: 'In Progress', isClosed: false },
  { id: 5, name: 'Closed', isClosed: true },
];
const priority = (id: number, name: string, isDefault = false, active = true): IssuePriority => ({
  id,
  name,
  isDefault,
  active,
});
const priorities: IssuePriority[] = [
  priority(1, 'Low'),
  priority(2, 'Normal', true),
  priority(3, 'High'),
  priority(4, 'Urgent'),
  priority(5, 'Immediate'),
];
const memberships: Membership[] = [
  { id: 1, principal: { id: 5, name: 'Alice Demo', type: 'user' }, roles: [] },
  { id: 2, principal: { id: 8, name: 'Team Blue', type: 'group' }, roles: [] },
];

function issue(id: number, statusId: number, attrs: Partial<Issue> = {}): Issue {
  const status = statuses.find((s) => s.id === statusId)!;
  return {
    id,
    subject: `Issue ${id}`,
    projectId: 1,
    tracker: { id: 1, name: 'Bug' },
    status,
    priority: { id: 2, name: 'Normal' },
    author: { id: 1, name: 'Admin' },
    description: '',
    startDate: null,
    dueDate: null,
    doneRatio: 0,
    updatedOn: '2026-12-01T10:00:00Z',
    closedOn: null,
    ...attrs,
  };
}

function render(
  issues: Issue[],
  overrides: Partial<BoardInput> = {},
  canEdit: (card: Card) => boolean = () => true,
): HTMLElement {
  const board = buildBoard({ statuses, priorities, issues, memberships, hiddenStatusIds: [], ...overrides });
  return renderBoard(board, { baseUrl: SITE, priorities, canEdit });
}

describe('priorityPositionNames', () => {
  it('names active priorities like Redmine: lowest, default, highN, highest', () => {
    expect(priorityPositionNames(priorities)).toEqual(
      new Map([
        [1, 'lowest'],
        [2, 'default'],
        [3, 'high3'],
        [4, 'high2'],
        [5, 'highest'],
      ]),
    );
  });

  it('uses the middle one without a default, lowN below it, and skips inactive priorities', () => {
    const list = [priority(1, 'A'), priority(2, 'B'), priority(9, 'Old', false, false), priority(3, 'C'), priority(4, 'D'), priority(6, 'E')];
    expect(priorityPositionNames(list)).toEqual(
      new Map([
        [1, 'lowest'],
        [2, 'low2'],
        [3, 'default'],
        [4, 'high2'],
        [6, 'highest'],
      ]),
    );
    expect(priorityPositionNames([])).toEqual(new Map());
  });

  it('keeps an inactive default as the baseline, like Redmine: no active priority is "default"', () => {
    const list = [priority(1, 'Low'), priority(2, 'Normal', true, false), priority(3, 'High'), priority(4, 'Urgent'), priority(5, 'Immediate')];
    expect(priorityPositionNames(list)).toEqual(
      new Map([
        [1, 'lowest'],
        [3, 'high3'],
        [4, 'high2'],
        [5, 'highest'],
      ]),
    );
  });
});

describe('initials', () => {
  it('takes the first letters of the first and last words', () => {
    expect(initials('Alice Demo')).toBe('AD');
    expect(initials('Team Blue')).toBe('TB');
    expect(initials('  madonna ')).toBe('M');
    expect(initials('Jean Paul Sartre')).toBe('JS');
    expect(initials('')).toBe('');
  });
});

describe('renderBoard', () => {
  beforeEach(() => {
    installChromeFake();
  });
  afterEach(() => {
    uninstallChromeFake();
  });

  it('shows Redmine\'s "No data to display" without issues', () => {
    const el = render([]);
    expect(el.tagName).toBe('P');
    expect(el.className).toBe('nodata');
    expect(el.textContent).toBe('kanban_no_data');
  });

  it('builds the header: an empty corner, then one column per status with its count', () => {
    const el = render([issue(1, 1), issue(2, 1), issue(3, 5)]);
    const table = el.querySelector('table.rb-kanban')!;
    expect(table).not.toBeNull();
    const ths = [...table.querySelectorAll('thead tr th')];
    expect(ths).toHaveLength(4);
    expect(ths[0]!.textContent).toBe('');
    expect(ths.slice(1).map((th) => th.querySelector('.rb-status-name')!.textContent)).toEqual([
      'New',
      'In Progress',
      'Closed',
    ]);
    expect(ths.slice(1).map((th) => th.querySelector('.badge.rb-count')!.textContent)).toEqual(['2', '0', '1']);
  });

  it('has one row per lane with an initials avatar, and one cell per column carrying its ids', () => {
    const el = render([
      issue(1, 1, { assignee: { id: 8, name: 'Team Blue' } }),
      issue(2, 2),
      issue(3, 1, { assignee: { id: 5, name: 'Alice Demo' } }),
    ]);
    const rows = [...el.querySelectorAll('table.rb-kanban tbody tr')];
    expect(rows.map((r) => r.querySelector('th .hidden-for-sighted')!.textContent)).toEqual([
      'Alice Demo',
      'Team Blue',
      'kanban_unassigned',
    ]);
    const alice = rows[0]!.querySelector('th span.rb-avatar')!;
    expect(alice.getAttribute('title')).toBe('Alice Demo');
    expect(alice.textContent).toBe('AD');
    const none = rows[2]!.querySelector('th span.rb-avatar')!;
    expect(none.classList.contains('rb-avatar-unassigned')).toBe(true);
    expect(none.textContent).toBe('');
    expect(none.getAttribute('title')).toBe('kanban_unassigned');

    const cells = (row: Element) =>
      [...row.querySelectorAll('td.rb-cell')].map((td) => [
        td.getAttribute('data-status-id'),
        td.getAttribute('data-assignee-id'),
      ]);
    expect(cells(rows[0]!)).toEqual([
      ['1', '5'],
      ['2', '5'],
      ['5', '5'],
    ]);
    expect(cells(rows[2]!)).toEqual([
      ['1', ''],
      ['2', ''],
      ['5', ''],
    ]);
    expect(rows[2]!.querySelector('td.rb-cell[data-status-id="2"] .rb-card')!.getAttribute('data-issue-id')).toBe('2');
  });

  it('renders a card: id, tracker, subject linked under the base URL, priority and its classes', () => {
    const el = render([issue(42, 1, { subject: 'Fix it', priority: { id: 5, name: 'Immediate' } })]);
    const card = el.querySelector<HTMLElement>('.rb-card')!;
    expect(card.dataset['issueId']).toBe('42');
    expect(card.classList.contains('priority-5')).toBe(true);
    expect(card.classList.contains('priority-highest')).toBe(true);
    // Drag hooks: the rank sorts a dropped card into its cell; updated_on detects a conflict before a save.
    expect(card.dataset['editable']).toBe('true');
    expect(card.classList.contains('rb-card-readonly')).toBe(false);
    expect(card.dataset['priorityRank']).toBe('4');
    expect(card.dataset['updatedOn']).toBe('2026-12-01T10:00:00Z');
    expect(card.querySelector('.rb-card-id')!.textContent).toBe('#42');
    expect(card.querySelector('.rb-card-tracker')!.textContent).toBe('Bug');
    const link = card.querySelector<HTMLAnchorElement>('.rb-card-subject a')!;
    expect(link.textContent).toBe('Fix it');
    expect(link.getAttribute('href')).toBe('http://redmine:3000/redmine/issues/42');
    expect(card.querySelector('.rb-card-priority')!.textContent).toBe('Immediate');
  });

  it('marks the cards the user may not edit as read-only', () => {
    const el = render([issue(1, 1), issue(2, 1, { projectId: 9 })], {}, (card) => card.projectId === 1);
    const one = el.querySelector<HTMLElement>('.rb-card[data-issue-id="1"]')!;
    const two = el.querySelector<HTMLElement>('.rb-card[data-issue-id="2"]')!;
    expect(one.dataset['editable']).toBe('true');
    expect(two.dataset['editable']).toBe('false');
    expect(two.classList.contains('rb-card-readonly')).toBe(true);
  });

  it('gives an inactive or unknown priority only its id class', () => {
    const el = render([issue(7, 1, { priority: { id: 77, name: 'Gone' } })]);
    const card = el.querySelector('.rb-card')!;
    expect([...card.classList].filter((c) => c.startsWith('priority-'))).toEqual(['priority-77']);
  });

  it('shows markup in Redmine data as text', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const el = render([
      issue(1, 1, {
        subject: evil,
        tracker: { id: 1, name: evil },
        priority: { id: 2, name: evil },
        assignee: { id: 9, name: evil },
      }),
    ]);
    expect(el.querySelector('img')).toBeNull();
    expect(el.querySelector('.rb-card-subject a')!.textContent).toBe(evil);
    expect(el.querySelector('tbody th .hidden-for-sighted')!.textContent).toBe(evil);
  });
});
