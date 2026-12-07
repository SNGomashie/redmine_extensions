import { describe, expect, it } from 'vitest';
import { createClient } from '../../src/lib/redmine/client';
import { loadBoardIssues } from '../../src/features/kanban/load';
import { fixture, requestedUrls, routeFetch } from './fakes/redmine';

function serveIssues() {
  const fetchFn = routeFetch((url) =>
    fixture(url.searchParams.get('status_id') === 'closed' ? 'issues-closed' : 'issues-open'),
  );
  return { fetchFn, client: createClient({ baseUrl: 'https://example.com/redmine', apiKey: 'k', fetch: fetchFn }) };
}

const query = (url: URL): Record<string, string> => Object.fromEntries(url.searchParams);

describe('loadBoardIssues', () => {
  it('asks for open issues and for issues closed in the last 14 days', async () => {
    const { client, fetchFn } = serveIssues();
    const issues = await loadBoardIssues(client, 'boards-demo', {}, 14);
    const urls = requestedUrls(fetchFn);
    expect(urls.map((u) => u.pathname)).toEqual(['/redmine/issues.json', '/redmine/issues.json']);
    const queries = urls.map(query).sort((a, b) => (a['status_id'] ?? '').localeCompare(b['status_id'] ?? ''));
    expect(queries).toEqual([
      { project_id: 'boards-demo', status_id: 'closed', closed_on: '>t-14', limit: '100', offset: '0' },
      { project_id: 'boards-demo', status_id: 'open', limit: '100', offset: '0' },
    ]);
    // `>` is percent-encoded on the wire.
    expect(urls.find((u) => u.searchParams.get('status_id') === 'closed')?.search).toContain('closed_on=%3Et-14');
    // Subprojects follow Redmine's own default.
    expect(urls.every((u) => !u.searchParams.has('subproject_id'))).toBe(true);
    expect(issues).toHaveLength(29);
    expect(issues.filter((i) => i.status.isClosed).map((i) => i.id)).toEqual([29]);
  });

  it('maps the filters onto both queries', async () => {
    const { client, fetchFn } = serveIssues();
    await loadBoardIssues(client, 'boards-demo', { trackerId: 2, versionId: 3, assigneeId: 'me' }, 14);
    for (const url of requestedUrls(fetchFn)) {
      expect(url.searchParams.get('tracker_id')).toBe('2');
      expect(url.searchParams.get('fixed_version_id')).toBe('3');
      expect(url.searchParams.get('assigned_to_id')).toBe('me');
    }
  });

  it('sends no filter params when no filter is set', async () => {
    const { client, fetchFn } = serveIssues();
    await loadBoardIssues(client, 'boards-demo', {}, 14);
    for (const url of requestedUrls(fetchFn)) {
      expect(url.searchParams.has('tracker_id')).toBe(false);
      expect(url.searchParams.has('fixed_version_id')).toBe(false);
      expect(url.searchParams.has('assigned_to_id')).toBe(false);
    }
  });

  it('keeps one copy of an issue that both queries return: the closed one', async () => {
    const closed = fixture('issues-closed') as { issues: Record<string, unknown>[] };
    const [closedIssue] = closed.issues;
    // The same issue, still open in the first answer: it was closed between the two requests.
    const stillOpen = {
      issues: [{ ...closedIssue, status: { id: 2, name: 'In Progress', is_closed: false }, closed_on: null }],
      total_count: 1,
    };
    const fetchFn = routeFetch((url) => (url.searchParams.get('status_id') === 'closed' ? closed : stillOpen));
    const client = createClient({ baseUrl: 'http://redmine:3000', apiKey: 'k', fetch: fetchFn });
    const issues = await loadBoardIssues(client, 'boards-demo', {}, 14);
    expect(issues.map((i) => [i.id, i.status.isClosed])).toEqual([[29, true]]);
  });

  it('sends no closed-issues request for a window of 0', async () => {
    const { client, fetchFn } = serveIssues();
    const issues = await loadBoardIssues(client, 'boards-demo', { trackerId: 2 }, 0);
    const urls = requestedUrls(fetchFn);
    expect(urls.map(query)).toEqual([
      { project_id: 'boards-demo', tracker_id: '2', status_id: 'open', limit: '100', offset: '0' },
    ]);
    expect(issues.some((i) => i.status.isClosed)).toBe(false);
  });

  it('asks for issues closed in the last <days> days', async () => {
    const { client, fetchFn } = serveIssues();
    await loadBoardIssues(client, 'boards-demo', {}, 30);
    const urls = requestedUrls(fetchFn);
    expect(urls.map((u) => u.searchParams.get('closed_on')).sort()).toEqual(['>t-30', null]);
    expect(urls.find((u) => u.searchParams.get('status_id') === 'open')?.searchParams.has('closed_on')).toBe(false);
  });
});
