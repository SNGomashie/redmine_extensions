import { describe, expect, it, vi } from 'vitest';
import { createClient, RedmineError, type FetchFn } from '../../src/lib/redmine/client';
import {
  fetchCurrentUser,
  fetchIssue,
  fetchIssuePriorities,
  fetchIssues,
  fetchIssueStatuses,
  fetchMemberships,
  fetchProject,
  fetchRole,
  fetchTrackers,
  fetchVersions,
  parseIssue,
  updateIssue,
} from '../../src/lib/redmine/endpoints';
import { fixture, requestedUrls, routeFetch } from './fakes/redmine';

const BASE = 'https://example.com/redmine';

function clientServing(body: unknown) {
  const fetchFn = routeFetch(() => body);
  return { fetchFn, client: createClient({ baseUrl: BASE, apiKey: 'k', fetch: fetchFn }) };
}

async function failure(promise: Promise<unknown>): Promise<RedmineError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof RedmineError) return error;
    throw error;
  }
  throw new Error('expected a RedmineError');
}

const only = (fetchFn: ReturnType<typeof routeFetch>): URL => {
  const urls = requestedUrls(fetchFn);
  expect(urls).toHaveLength(1);
  return urls[0] as URL;
};

describe('reference data endpoints', () => {
  it('reads issue statuses in API order with the closed flag', async () => {
    const { client, fetchFn } = clientServing(fixture('issue-statuses'));
    const statuses = await fetchIssueStatuses(client);
    expect(only(fetchFn).href).toBe(`${BASE}/issue_statuses.json`);
    expect(statuses.map((s) => s.name)).toEqual(['New', 'In Progress', 'Resolved', 'Feedback', 'Closed', 'Rejected']);
    expect(statuses[0]).toEqual({ id: 1, name: 'New', isClosed: false });
    expect(statuses[4]).toEqual({ id: 5, name: 'Closed', isClosed: true });
  });

  it('reads issue priorities from the enumerations endpoint, lowest position first', async () => {
    const { client, fetchFn } = clientServing(fixture('issue-priorities'));
    const priorities = await fetchIssuePriorities(client);
    expect(only(fetchFn).href).toBe(`${BASE}/enumerations/issue_priorities.json`);
    expect(priorities.map((p) => p.name)).toEqual(['Low', 'Normal', 'High', 'Urgent', 'Immediate']);
    expect(priorities[1]).toEqual({ id: 2, name: 'Normal', isDefault: true, active: true });
    // Inactive priorities are listed too (an issue can still carry one): keep the flag.
    const { client: c2 } = clientServing({ issue_priorities: [{ id: 9, name: 'Old', is_default: false, active: false }] });
    expect(await fetchIssuePriorities(c2)).toEqual([{ id: 9, name: 'Old', isDefault: false, active: false }]);
  });

  it('reads trackers', async () => {
    const { client, fetchFn } = clientServing(fixture('trackers'));
    const trackers = await fetchTrackers(client);
    expect(only(fetchFn).href).toBe(`${BASE}/trackers.json`);
    expect(trackers.map((t) => t.name)).toEqual(['Bug', 'Feature', 'Support']);
    expect(trackers[0]).toMatchObject({ id: 1, name: 'Bug', defaultStatusId: 1 });
    expect(trackers[0]?.enabledStandardFields).toContain('due_date');
    // An older Redmine without the list: no restriction is known, the field is left out.
    const { client: c2 } = clientServing({ trackers: [{ id: 4, name: 'Task', enabled_standard_fields: 'x' }] });
    expect(await fetchTrackers(c2)).toEqual([{ id: 4, name: 'Task' }]);
    const { client: c3 } = clientServing({ trackers: [{ id: 4, name: 'Task', enabled_standard_fields: [] }] });
    expect(await fetchTrackers(c3)).toEqual([{ id: 4, name: 'Task', enabledStandardFields: [] }]);
  });

  it('reads a project with trackers, categories and enabled modules', async () => {
    const { client, fetchFn } = clientServing(fixture('project'));
    const project = await fetchProject(client, 'boards-demo');
    const url = only(fetchFn);
    expect(url.pathname).toBe('/redmine/projects/boards-demo.json');
    expect(url.searchParams.get('include')).toBe('trackers,issue_categories,enabled_modules');
    expect(project.id).toBe(1);
    expect(project.identifier).toBe('boards-demo');
    expect(project.name).toBe('Boards Demo');
    expect(project.trackers.map((t) => t.name)).toEqual(['Bug', 'Feature', 'Support']);
    expect(project.issueCategories.map((c) => c.name)).toEqual(['Backend', 'Docs', 'Frontend']);
    expect(project.enabledModules).toContain('issue_tracking');
    expect(project.enabledModules).toContain('time_tracking');
  });

  it('encodes the project id in the path', async () => {
    const { client, fetchFn } = clientServing(fixture('project'));
    await fetchProject(client, 'a/../b');
    expect(only(fetchFn).pathname).toBe('/redmine/projects/a%2F..%2Fb.json');
  });

  it('refuses a dot-segment project id that would leave the project path', async () => {
    for (const id of ['.', '..', '']) {
      const { client, fetchFn } = clientServing(fixture('versions'));
      await expect(fetchVersions(client, id)).rejects.toThrow(TypeError);
      await expect(fetchMemberships(client, id)).rejects.toThrow(TypeError);
      await expect(fetchProject(client, id)).rejects.toThrow(TypeError);
      expect(fetchFn).not.toHaveBeenCalled();
    }
  });

  it('reads project versions', async () => {
    const { client, fetchFn } = clientServing(fixture('versions'));
    const versions = await fetchVersions(client, 'boards-demo');
    expect(only(fetchFn).pathname).toBe('/redmine/projects/boards-demo/versions.json');
    expect(versions.map((v) => v.name)).toEqual(['Sprint 1', 'Sprint 2', 'Sprint 3']);
    expect(versions[0]).toMatchObject({
      id: 1,
      name: 'Sprint 1',
      status: 'open',
      projectId: 1,
      projectName: 'Boards Demo',
      dueDate: '2026-12-21',
    });
  });

  it('reads every page of project memberships and tells users from groups', async () => {
    const all = fixture('memberships') as { memberships: unknown[] };
    const fetchFn = routeFetch((url) => {
      const offset = Number(url.searchParams.get('offset'));
      // Two items per page, whatever limit the client asks for.
      return { memberships: all.memberships.slice(offset, offset + 2), total_count: all.memberships.length };
    });
    const client = createClient({ baseUrl: BASE, apiKey: 'k', fetch: fetchFn });
    const memberships = await fetchMemberships(client, 'boards-demo');
    expect(requestedUrls(fetchFn).map((u) => u.searchParams.get('offset'))).toEqual(['0', '2', '4']);
    expect(requestedUrls(fetchFn)[0]?.pathname).toBe('/redmine/projects/boards-demo/memberships.json');
    expect(memberships.map((m) => m.principal)).toEqual([
      { id: 1, name: 'Redmine Admin', type: 'user' },
      { id: 5, name: 'Alice Demo', type: 'user' },
      { id: 6, name: 'Bob Demo', type: 'user' },
      { id: 8, name: 'Team Blue', type: 'group' },
      { id: 7, name: 'Carol Demo', type: 'user' },
    ]);
    expect(memberships[4]?.roles).toEqual([{ id: 5, name: 'Reporter' }]);
  });

  it('reads the current user with memberships', async () => {
    const { client, fetchFn } = clientServing(fixture('current-user'));
    const user = await fetchCurrentUser(client);
    const url = only(fetchFn);
    expect(url.pathname).toBe('/redmine/users/current.json');
    expect(url.searchParams.get('include')).toBe('memberships');
    expect(user).toMatchObject({ id: 5, login: 'alice', name: 'Alice Demo', admin: false });
    expect(user.memberships).toEqual([{ projectId: 1, roleIds: [4] }]);
  });

  it('rejects a response of the wrong shape as invalid_response', async () => {
    for (const run of [
      (c: ReturnType<typeof clientServing>['client']) => fetchIssueStatuses(c),
      (c: ReturnType<typeof clientServing>['client']) => fetchIssuePriorities(c),
      (c: ReturnType<typeof clientServing>['client']) => fetchTrackers(c),
      (c: ReturnType<typeof clientServing>['client']) => fetchProject(c, 'x'),
      (c: ReturnType<typeof clientServing>['client']) => fetchVersions(c, 'x'),
      (c: ReturnType<typeof clientServing>['client']) => fetchCurrentUser(c),
    ]) {
      const { client } = clientServing({ unexpected: true });
      expect((await failure(run(client))).kind).toBe('invalid_response');
    }
    const { client } = clientServing({ issue_statuses: [{ id: 'one', name: 'New' }] });
    expect((await failure(fetchIssueStatuses(client))).kind).toBe('invalid_response');
  });
});

describe('issues', () => {
  it('reads every page of the issue list with the given params', async () => {
    const { client, fetchFn } = clientServing(fixture('issues-open'));
    const issues = await fetchIssues(client, { project_id: 'boards-demo', status_id: 'open' });
    const url = only(fetchFn);
    expect(url.pathname).toBe('/redmine/issues.json');
    expect(url.searchParams.get('project_id')).toBe('boards-demo');
    expect(url.searchParams.get('status_id')).toBe('open');
    expect(issues).toHaveLength(28);
  });

  it('maps an issue into the card fields', async () => {
    const { client } = clientServing(fixture('issues-open'));
    const issues = await fetchIssues(client, {});
    expect(issues[0]).toEqual({
      id: 28,
      subject: 'Velocity report',
      projectId: 1,
      tracker: { id: 1, name: 'Bug' },
      status: { id: 4, name: 'Feedback', isClosed: false },
      priority: { id: 3, name: 'High' },
      author: { id: 5, name: 'Alice Demo' },
      assignee: { id: 5, name: 'Alice Demo' },
      description: '',
      startDate: '2026-11-25',
      dueDate: '2027-01-03',
      doneRatio: 50,
      updatedOn: '2026-12-07T17:33:27Z',
      closedOn: null,
      version: { id: 3, name: 'Sprint 3' },
      category: { id: 3, name: 'Docs' },
      estimatedHours: 3,
      spentHours: 0,
    });
  });

  it('leaves out spent hours, assignee, version and category when the API leaves them out', async () => {
    const { client } = clientServing(fixture('issues-no-time-tracking'));
    const [issue] = await fetchIssues(client, {});
    expect(issue).toBeDefined();
    expect(issue).not.toHaveProperty('spentHours');
    expect(issue).not.toHaveProperty('assignee');
    expect(issue).not.toHaveProperty('version');
    expect(issue).not.toHaveProperty('category');
    expect(issue).not.toHaveProperty('estimatedHours');
    expect(issue?.startDate).toBeNull();
    expect(issue?.dueDate).toBeNull();
  });

  it('marks closed issues from their status', async () => {
    const { client } = clientServing(fixture('issues-closed'));
    const [issue] = await fetchIssues(client, {});
    expect(issue?.status).toEqual({ id: 5, name: 'Closed', isClosed: true });
    expect(issue?.closedOn).toBe('2026-12-04T17:59:03Z');
  });

  it('rejects an issue without id, subject or status', () => {
    const good = (fixture('issues-open') as { issues: Record<string, unknown>[] }).issues[0];
    expect(parseIssue(good)).toBeDefined();
    for (const key of ['id', 'subject', 'status', 'tracker', 'priority', 'author']) {
      expect(parseIssue({ ...good, [key]: undefined })).toBeUndefined();
    }
  });
});

describe('one issue and roles', () => {
  const sample = (fixture('issues-open') as { issues: unknown[] }).issues[0];

  it('reads one issue by id', async () => {
    const { client, fetchFn } = clientServing({ issue: sample });
    const issue = await fetchIssue(client, 28);
    expect(only(fetchFn).pathname).toBe('/redmine/issues/28.json');
    expect(issue.id).toBe(28);
    expect(issue.updatedOn).toBe('2026-12-07T17:33:27Z');
  });

  it('rejects an issue response of the wrong shape', async () => {
    const { client } = clientServing({ issue: { id: 28 } });
    expect((await failure(fetchIssue(client, 28))).kind).toBe('invalid_response');
  });

  it('puts the status and the assignee, an empty string to unassign', async () => {
    const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(new Response(null, { status: 204 })));
    const client = createClient({ baseUrl: BASE, apiKey: 'k', fetch: fetchFn });
    await updateIssue(client, 7, { statusId: 2, assignedToId: 5 });
    await updateIssue(client, 7, { statusId: 3, assignedToId: null });
    const [first, second] = fetchFn.mock.calls;
    expect(first?.[0]).toBe('https://example.com/redmine/issues/7.json');
    expect(first?.[1]?.method).toBe('PUT');
    expect(JSON.parse(first?.[1]?.body as string)).toEqual({ issue: { status_id: 2, assigned_to_id: 5 } });
    expect(JSON.parse(second?.[1]?.body as string)).toEqual({ issue: { status_id: 3, assigned_to_id: '' } });
  });

  it('reads a role with its permissions', async () => {
    const { client, fetchFn } = clientServing({
      role: { id: 4, name: 'Developer', assignable: true, permissions: ['view_issues', 'edit_issues'] },
    });
    expect(await fetchRole(client, 4)).toEqual({ id: 4, name: 'Developer', permissions: ['view_issues', 'edit_issues'] });
    expect(only(fetchFn).pathname).toBe('/redmine/roles/4.json');
  });

  it('reads a role without a permissions list as no permission', async () => {
    const { client } = clientServing({ role: { id: 4, name: 'Developer' } });
    expect((await fetchRole(client, 4)).permissions).toEqual([]);
  });
});
