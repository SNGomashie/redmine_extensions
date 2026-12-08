import { describe, expect, it } from 'vitest';
import { createClient } from '../../src/lib/redmine/client';
import {
  fetchIssuePriorities,
  fetchIssues,
  fetchIssueStatuses,
  fetchMemberships,
  type Issue,
  type IssuePriority,
  type IssueStatus,
  type Membership,
} from '../../src/lib/redmine/endpoints';
import { buildBoard, cardsAt, type Board, type BoardInput } from '../../src/features/kanban/board';
import { fixture, routeFetch } from './fakes/redmine';

interface Fixtures {
  statuses: IssueStatus[];
  priorities: IssuePriority[];
  issues: Issue[];
  memberships: Membership[];
}

/** Parses the captured fixtures through the real endpoint functions. */
async function load(): Promise<Fixtures> {
  const serve = (name: string) => {
    const fetchFn = routeFetch(() => fixture(name));
    return createClient({ baseUrl: 'http://redmine:3000', apiKey: 'k', fetch: fetchFn });
  };
  return {
    statuses: await fetchIssueStatuses(serve('issue-statuses')),
    priorities: await fetchIssuePriorities(serve('issue-priorities')),
    issues: [...(await fetchIssues(serve('issues-open'), {})), ...(await fetchIssues(serve('issues-closed'), {}))],
    memberships: await fetchMemberships(serve('memberships'), 'boards-demo'),
  };
}

async function board(overrides: Partial<BoardInput> = {}): Promise<Board> {
  return buildBoard({ ...(await load()), hiddenStatusIds: [], ...overrides });
}

const ids = (b: Board, laneKey: string, statusId: number): number[] => cardsAt(b, laneKey, statusId).map((c) => c.id);

describe('buildBoard columns', () => {
  it('has one column per status in API order, with the card count', async () => {
    const b = await board();
    expect(b.columns.map((c) => c.status.name)).toEqual([
      'New',
      'In Progress',
      'Resolved',
      'Feedback',
      'Closed',
      'Rejected',
    ]);
    // 28 open issues spread over New..Feedback (7 each), one closed in the last 14 days.
    expect(b.columns.map((c) => c.count)).toEqual([7, 7, 7, 7, 1, 0]);
    expect(b.columns[4]?.status.isClosed).toBe(true);
  });

  it('leaves out hidden statuses and their issues', async () => {
    const b = await board({ hiddenStatusIds: [2, 5] });
    expect(b.columns.map((c) => c.status.name)).toEqual(['New', 'Resolved', 'Feedback', 'Rejected']);
    const all = b.lanes.flatMap((lane) => b.columns.flatMap((col) => cardsAt(b, lane.key, col.status.id)));
    expect(all).toHaveLength(21);
    expect(all.some((c) => c.status.id === 2 || c.status.id === 5)).toBe(false);
    // Bob's only closed card was in the hidden "Closed" column: his lane still has open cards.
    expect(b.lanes.map((l) => l.assignee?.name ?? null)).toContain('Bob Demo');
  });

  it('builds the columns in the given status order, hidden statuses still left out', async () => {
    const b = await board({ statusOrder: [3, 1, 99, 2], hiddenStatusIds: [5] });
    expect(b.columns.map((c) => c.status.name)).toEqual(['Resolved', 'New', 'In Progress', 'Feedback', 'Rejected']);
    expect(b.columns.map((c) => c.count)).toEqual([7, 7, 7, 7, 0]);
    for (const lane of b.lanes) {
      expect([...b.cells.keys()].filter((key) => key.startsWith(`${lane.key}|`))).toEqual(
        ['3', '1', '2', '4', '6'].map((id) => `${lane.key}|${id}`),
      );
    }
  });

  it('leaves out issues whose status is not in the status list', async () => {
    const f = await load();
    const [first] = f.issues;
    if (!first) throw new Error('no issue');
    const stray: Issue = { ...first, id: 999, status: { id: 77, name: 'Gone', isClosed: false } };
    const b = buildBoard({ ...f, issues: [stray], hiddenStatusIds: [] });
    expect(b.lanes).toEqual([]);
    expect(b.columns.every((c) => c.count === 0)).toBe(true);
  });
});

describe('buildBoard lanes', () => {
  it('orders users by name, then groups, then Unassigned; only assignees with cards', async () => {
    const b = await board();
    expect(b.lanes.map((l) => [l.assignee?.name ?? null, l.assignee?.type ?? null])).toEqual([
      ['Alice Demo', 'user'],
      ['Bob Demo', 'user'],
      ['Redmine Admin', 'user'],
      ['Team Blue', 'group'],
      [null, null],
    ]);
    // Carol is a member without cards: no lane.
    expect(b.lanes.some((l) => l.assignee?.name === 'Carol Demo')).toBe(false);
  });

  it('treats an assignee missing from the memberships as a user', async () => {
    const f = await load();
    const b = buildBoard({ ...f, memberships: [], hiddenStatusIds: [] });
    expect(b.lanes.map((l) => l.assignee?.name ?? null)).toEqual([
      'Alice Demo',
      'Bob Demo',
      'Redmine Admin',
      'Team Blue',
      null,
    ]);
    expect(b.lanes.find((l) => l.assignee?.name === 'Team Blue')?.assignee?.type).toBe('user');
  });

  it('drops a lane whose cards all have hidden statuses', async () => {
    const f = await load();
    const bobsClosed = f.issues.filter((i) => i.id === 29);
    const b = buildBoard({ ...f, issues: bobsClosed, hiddenStatusIds: [5] });
    expect(b.lanes).toEqual([]);
  });

  it('keeps an empty Unassigned lane, last, when every card has an assignee', async () => {
    const f = await load();
    const assigned = f.issues.filter((i) => i.assignee);
    const b = buildBoard({ ...f, issues: assigned, hiddenStatusIds: [] });
    expect(b.lanes.at(-1)).toEqual({ key: 'none', assignee: null });
    expect(b.lanes.filter((l) => l.key === 'none')).toHaveLength(1);
    for (const column of b.columns) expect(ids(b, 'none', column.status.id)).toEqual([]);
  });

  it('fills every lane × column cell', async () => {
    const b = await board();
    expect(ids(b, 'none', 1)).toEqual([1, 21]);
    expect(ids(b, 'principal:6', 5)).toEqual([29]);
    expect(ids(b, 'principal:7', 1)).toEqual([]);
  });
});

describe('buildBoard cards', () => {
  it('sorts cards by priority, highest first, then by id', async () => {
    // Alice + Feedback: #28 and #8, both High. Same priority: lower id first.
    expect(ids(await board(), 'principal:5', 4)).toEqual([8, 28]);
    // Lower #8 to Low: #28 (High) comes first.
    const f = await load();
    const issues = f.issues.map((i) => (i.id === 8 ? { ...i, priority: { id: 1, name: 'Low' } } : i));
    expect(ids(buildBoard({ ...f, issues, hiddenStatusIds: [] }), 'principal:5', 4)).toEqual([28, 8]);
    // Unassigned + New: #1 and #21, both Low: id order. Raise #21 to Immediate: it comes first.
    const raised = f.issues.map((i) => (i.id === 21 ? { ...i, priority: { id: 5, name: 'Immediate' } } : i));
    expect(ids(buildBoard({ ...f, issues: raised, hiddenStatusIds: [] }), 'none', 1)).toEqual([21, 1]);
  });

  it('ranks priorities by their array position; an unknown priority ranks lowest', async () => {
    const f = await load();
    const issues = f.issues.map((i) => (i.id === 1 ? { ...i, priority: { id: 99, name: 'Old' } } : i));
    const b = buildBoard({ ...f, issues, hiddenStatusIds: [] });
    const [low, old] = [cardsAt(b, 'none', 1)[0], cardsAt(b, 'none', 1)[1]];
    expect(low?.id).toBe(21);
    expect(low?.priority).toEqual({ id: 1, name: 'Low', rank: 0 });
    expect(old?.priority).toEqual({ id: 99, name: 'Old', rank: -1 });
    const immediate = cardsAt(b, 'principal:8', 1).find((c) => c.priority.id === 5);
    expect(immediate?.priority.rank).toBe(4);
  });

  it('carries every field later views need', async () => {
    const b = await board();
    const card = cardsAt(b, 'principal:5', 4).find((c) => c.id === 28);
    expect(card).toEqual({
      id: 28,
      subject: 'Velocity report',
      projectId: 1,
      tracker: { id: 1, name: 'Bug' },
      status: { id: 4, name: 'Feedback', isClosed: false },
      priority: { id: 3, name: 'High', rank: 2 },
      assignee: { id: 5, name: 'Alice Demo', type: 'user' },
      author: { id: 5, name: 'Alice Demo' },
      description: '',
      startDate: '2026-11-25',
      dueDate: '2027-01-03',
      doneRatio: 50,
      updatedOn: '2026-12-07T17:33:27Z',
      version: { id: 3, name: 'Sprint 3' },
      category: { id: 3, name: 'Docs' },
      estimatedHours: 3,
      spentHours: 0,
      isClosed: false,
    });
    const closed = cardsAt(b, 'principal:6', 5)[0];
    expect(closed?.isClosed).toBe(true);
  });

  it('has no spent hours when the API leaves them out', async () => {
    const f = await load();
    const client = createClient({
      baseUrl: 'http://redmine:3000',
      apiKey: 'k',
      fetch: routeFetch(() => fixture('issues-no-time-tracking')),
    });
    const issues = await fetchIssues(client, {});
    const b = buildBoard({ ...f, issues, hiddenStatusIds: [] });
    const [card] = cardsAt(b, 'none', 1);
    expect(card?.subject).toBe('No time tracking');
    expect(card).not.toHaveProperty('spentHours');
    expect(card).not.toHaveProperty('assignee');
    expect(card).not.toHaveProperty('version');
  });
});
