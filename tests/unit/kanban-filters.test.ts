import { describe, expect, it } from 'vitest';
import {
  boardUrl,
  CLOSED_WINDOWS,
  DEFAULT_CLOSED_WINDOW,
  filterOptions,
  parseFilters,
  toBoardFilters,
  type FilterOptions,
} from '../../src/features/kanban/filters';
import type { Membership, Version } from '../../src/lib/redmine/endpoints';

const SITE = 'http://redmine:3000/redmine';

const member = (id: number, name: string, type: 'user' | 'group'): Membership => ({
  id,
  principal: { id, name, type },
  roles: [],
});

const options: FilterOptions = filterOptions({
  trackers: [
    { id: 1, name: 'Bug' },
    { id: 2, name: 'Feature' },
  ],
  versions: [
    { id: 7, name: 'Old', status: 'closed', dueDate: null, projectId: 1, projectName: 'Demo' },
    { id: 10, name: 'Backlog', status: 'open', dueDate: null, projectId: 1, projectName: 'Demo' },
    { id: 4, name: 'Sprint 2', status: 'open', dueDate: '2026-12-28', projectId: 1, projectName: 'Demo' },
    { id: 9, name: 'Frozen', status: 'locked', dueDate: null, projectId: 1, projectName: 'Demo' },
    { id: 3, name: 'Sprint 1', status: 'open', dueDate: '2026-12-21', projectId: 2, projectName: 'Parent' },
    { id: 5, name: 'Sprint 1b', status: 'open', dueDate: '2026-12-21', projectId: 1, projectName: 'Demo' },
    { id: 11, name: 'Archive', status: 'open', dueDate: null },
  ] satisfies Version[],
  memberships: [
    member(8, 'Team Blue', 'group'),
    member(6, 'bob Demo', 'user'),
    member(5, 'Alice Demo', 'user'),
    member(5, 'Alice Demo', 'user'),
    member(2, 'Admins', 'group'),
  ],
  meLabel: '<< me >>',
});

describe('board filter options', () => {
  it('lists project trackers in API order', () => {
    expect(options.tracker).toEqual([
      { value: '1', label: 'Bug' },
      { value: '2', label: 'Feature' },
    ]);
  });

  it("lists versions like Redmine: open, locked, closed; dated by date, then undated; then by name", () => {
    expect(options.version.map((o) => o.value)).toEqual(['3', '5', '4', '11', '10', '9', '7']);
  });

  it('labels a version with its project name, like Redmine (shared versions stay apart)', () => {
    expect(options.version[0]).toEqual({ value: '3', label: 'Parent - Sprint 1' });
    expect(options.version[1]).toEqual({ value: '5', label: 'Demo - Sprint 1b' });
    expect(options.version.find((o) => o.value === '11')!.label).toBe('Archive');
  });

  it('lists "me", then member users, then groups, each by name, once each', () => {
    expect(options.assignee).toEqual([
      { value: 'me', label: '<< me >>' },
      { value: '5', label: 'Alice Demo' },
      { value: '6', label: 'bob Demo' },
      { value: '2', label: 'Admins' },
      { value: '8', label: 'Team Blue' },
    ]);
  });
});

describe('parseFilters', () => {
  it('keeps values that are in their lists', () => {
    expect(parseFilters({ rb_view: 'kanban', rb_tracker: '2', rb_version: '9', rb_assignee: 'me' }, options)).toEqual({
      tracker: '2',
      version: '9',
      assignee: 'me',
    });
    expect(parseFilters({ rb_assignee: '8' }, options)).toEqual({ assignee: '8' });
  });

  it('ignores missing, empty, unknown or malformed values', () => {
    expect(parseFilters({}, options)).toEqual({});
    expect(
      parseFilters({ rb_tracker: '999999', rb_version: '', rb_assignee: 'Alice Demo' }, options),
    ).toEqual({});
    expect(parseFilters({ rb_tracker: ' 1', rb_version: '03', rb_assignee: '5x' }, options)).toEqual({});
    expect(parseFilters({ rb_tracker: 'tracker', rb_version: 'me' }, options)).toEqual({});
  });
});

describe('toBoardFilters', () => {
  it('maps to the issue list filters, `me` as is', () => {
    expect(toBoardFilters({ tracker: '2', version: '9', assignee: 'me' })).toEqual({
      trackerId: '2',
      versionId: '9',
      assigneeId: 'me',
    });
    expect(toBoardFilters({})).toEqual({});
  });
});

describe('boardUrl', () => {
  it('builds the board route under the base path with only the set filters', () => {
    expect(boardUrl(SITE, 'boards-demo', {})).toBe(`${SITE}/projects/boards-demo/issues?rb_view=kanban`);
    expect(boardUrl(SITE, 'boards-demo', { tracker: '2', assignee: 'me' })).toBe(
      `${SITE}/projects/boards-demo/issues?rb_view=kanban&rb_tracker=2&rb_assignee=me`,
    );
    expect(boardUrl(`${SITE}/`, 'a b', { version: '3' })).toBe(
      `${SITE}/projects/a%20b/issues?rb_view=kanban&rb_version=3`,
    );
  });
});

describe('closed-issue window', () => {
  it('allows none, 7, 14, 30, 90 and 365 days; 14 by default', () => {
    expect(CLOSED_WINDOWS).toEqual([0, 7, 14, 30, 90, 365]);
    expect(DEFAULT_CLOSED_WINDOW).toBe(14);
  });

  it('parseFilters keeps an allowed rb_closed as a number', () => {
    expect(parseFilters({ rb_closed: '0' }, options)).toEqual({ closed: 0 });
    expect(parseFilters({ rb_closed: '90', rb_tracker: '2' }, options)).toEqual({ tracker: '2', closed: 90 });
    for (const days of CLOSED_WINDOWS) expect(parseFilters({ rb_closed: String(days) }, options)).toEqual({ closed: days });
  });

  it('parseFilters ignores any other rb_closed value', () => {
    for (const value of ['', '1', '15', '-7', '07', '7.0', ' 7', '1e1', 'none', '365000', '0x7']) {
      expect(parseFilters({ rb_closed: value }, options)).toEqual({});
    }
  });

  it('boardUrl writes rb_closed, 0 included, and parseFilters reads it back', () => {
    expect(boardUrl(SITE, 'boards-demo', { closed: 0 })).toBe(
      `${SITE}/projects/boards-demo/issues?rb_view=kanban&rb_closed=0`,
    );
    const url = boardUrl(SITE, 'boards-demo', { tracker: '2', closed: 90 });
    expect(url).toBe(`${SITE}/projects/boards-demo/issues?rb_view=kanban&rb_tracker=2&rb_closed=90`);
    const params = Object.fromEntries(new URL(url).searchParams);
    expect(parseFilters(params, options)).toEqual({ tracker: '2', closed: 90 });
  });

  it('toBoardFilters leaves the window out of the issue filters', () => {
    expect(toBoardFilters({ tracker: '2', closed: 0 })).toEqual({ trackerId: '2' });
  });
});
