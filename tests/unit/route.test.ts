import { describe, expect, it } from 'vitest';
import { boardUrlFromIssues, isBoardCandidate, parseRoute } from '../../src/lib/route';

describe('parseRoute', () => {
  it('recognises the board route at the root', () => {
    expect(parseRoute('http://redmine:3000/projects/demo/issues?rb_view=kanban', 'http://redmine:3000')).toEqual({
      view: 'kanban',
      projectId: 'demo',
      params: { rb_view: 'kanban' },
    });
  });

  it('recognises the board route under a sub-path base URL and returns the rb_* params only', () => {
    expect(
      parseRoute(
        'https://example.com/redmine/projects/my-proj/issues?set_filter=1&rb_view=kanban&rb_tracker=2&rb_assignee=me#x',
        'https://example.com/redmine',
      ),
    ).toEqual({ view: 'kanban', projectId: 'my-proj', params: { rb_view: 'kanban', rb_tracker: '2', rb_assignee: 'me' } });
  });

  it('decodes the project identifier', () => {
    expect(parseRoute('http://r/projects/a%20b/issues?rb_view=kanban', 'http://r')?.projectId).toBe('a b');
  });

  it('ignores pages that are not the board', () => {
    const base = 'https://example.com/redmine';
    for (const url of [
      'https://example.com/redmine/projects/demo/issues',
      'https://example.com/redmine/projects/demo/issues?rb_view=list',
      'https://example.com/redmine/projects/demo/issues/new?rb_view=kanban',
      'https://example.com/redmine/projects/demo/issues/gantt?rb_view=kanban',
      'https://example.com/redmine/issues?rb_view=kanban',
      'https://example.com/projects/demo/issues?rb_view=kanban',
      'https://example.com/redminex/projects/demo/issues?rb_view=kanban',
      'https://other.test/redmine/projects/demo/issues?rb_view=kanban',
      'http://example.com/redmine/projects/demo/issues?rb_view=kanban',
      'https://example.com/redmine/projects//issues?rb_view=kanban',
      'https://example.com/redmine/projects/a/b/issues?rb_view=kanban',
      'not a url',
    ]) {
      expect(parseRoute(url, base), url).toBeNull();
    }
  });
});

describe('isBoardCandidate', () => {
  it('spots a board route without knowing the base URL', () => {
    expect(isBoardCandidate('http://r/projects/demo/issues?rb_view=kanban')).toBe(true);
    expect(isBoardCandidate('http://r/sub/path/projects/demo/issues?rb_view=kanban')).toBe(true);
    expect(isBoardCandidate('http://r/projects/demo/issues')).toBe(false);
    expect(isBoardCandidate('http://r/projects/demo/issues/1?rb_view=kanban')).toBe(false);
    expect(isBoardCandidate('nope')).toBe(false);
  });
});

describe('boardUrlFromIssues', () => {
  it('builds the board route from the Issues tab URL', () => {
    expect(boardUrlFromIssues('http://redmine:3000/projects/demo/issues', 'http://redmine:3000')).toBe(
      'http://redmine:3000/projects/demo/issues?rb_view=kanban',
    );
  });

  it('keeps a sub-path and drops the query and hash of the tab URL', () => {
    expect(
      boardUrlFromIssues('https://example.com/redmine/projects/demo/issues?query_id=3#top', 'https://example.com/redmine'),
    ).toBe('https://example.com/redmine/projects/demo/issues?rb_view=kanban');
  });

  it('gives null for an Issues tab outside a project or outside the site', () => {
    expect(boardUrlFromIssues('http://redmine:3000/issues', 'http://redmine:3000')).toBeNull();
    expect(boardUrlFromIssues('http://other.test/projects/demo/issues', 'http://redmine:3000')).toBeNull();
    expect(boardUrlFromIssues('javascript:void(0)', 'http://redmine:3000')).toBeNull();
  });
});
