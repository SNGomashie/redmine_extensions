import { describe, expect, it, vi } from 'vitest';
import { saveMove, type Move } from '../../src/features/kanban/save';
import { createClient, type FetchFn } from '../../src/lib/redmine/client';
import { fixture, jsonResponse } from './fakes/redmine';

const BASE = 'https://example.com/redmine';
const base = (fixture('issues-open') as { issues: Record<string, unknown>[] }).issues[0]!;
// Issue 28: Feedback (4), assigned to Alice (5).
const issueJson = (attrs: Record<string, unknown> = {}) => ({ issue: { ...base, ...attrs } });
const OLD = base['updated_on'] as string;
const NEW = '2026-12-08T09:00:00Z';
const move: Move = { issueId: 28, updatedOn: OLD, statusId: 2, assigneeId: 8 };
const moved = issueJson({
  status: { id: 2, name: 'In Progress', is_closed: false },
  assigned_to: { id: 8, name: 'Team Blue' },
  updated_on: NEW,
});

/** A fetch that answers the calls in order. */
function sequence(...answers: (Response | Error)[]) {
  const fetchFn = vi.fn<FetchFn>(() => {
    const next = answers.shift();
    if (!next) return Promise.reject(new Error('unexpected call'));
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
  return { fetchFn, client: createClient({ baseUrl: BASE, apiKey: 'k', fetch: fetchFn }) };
}
const noContent = () => new Response(null, { status: 204 });

describe('saveMove', () => {
  it('re-reads the issue, puts status and assignee, re-reads and returns the saved issue', async () => {
    const { fetchFn, client } = sequence(jsonResponse(issueJson()), noContent(), jsonResponse(moved));
    const result = await saveMove(client, move);
    expect(result).toMatchObject({ ok: true, issue: { updatedOn: NEW } });
    const calls = fetchFn.mock.calls.map(([url, init]) => `${init?.method} ${new URL(url).pathname}`);
    expect(calls).toEqual(['GET /redmine/issues/28.json', 'PUT /redmine/issues/28.json', 'GET /redmine/issues/28.json']);
    expect(JSON.parse(fetchFn.mock.calls[1]?.[1]?.body as string)).toEqual({ issue: { status_id: 2, assigned_to_id: 8 } });
  });

  it('unassigns with an empty assigned_to_id', async () => {
    const unassigned = issueJson({ status: { id: 2, name: 'In Progress', is_closed: false }, updated_on: NEW });
    delete (unassigned.issue as Record<string, unknown>)['assigned_to'];
    const { fetchFn, client } = sequence(jsonResponse(issueJson()), noContent(), jsonResponse(unassigned));
    expect((await saveMove(client, { ...move, assigneeId: null })).ok).toBe(true);
    expect(JSON.parse(fetchFn.mock.calls[1]?.[1]?.body as string)).toEqual({ issue: { status_id: 2, assigned_to_id: '' } });
  });

  it('is a conflict, with no PUT, when the issue changed since the board loaded', async () => {
    const { fetchFn, client } = sequence(jsonResponse(issueJson({ updated_on: NEW })));
    expect(await saveMove(client, move)).toMatchObject({ ok: false, reason: 'conflict' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('is not accepted when Redmine dropped the status or the assignee', async () => {
    const statusDropped = issueJson({ assigned_to: { id: 8, name: 'Team Blue' }, updated_on: NEW });
    let { client } = sequence(jsonResponse(issueJson()), noContent(), jsonResponse(statusDropped));
    expect(await saveMove(client, move)).toMatchObject({ ok: false, reason: 'not_accepted', issue: { updatedOn: NEW } });

    const assigneeDropped = issueJson({ status: { id: 2, name: 'In Progress', is_closed: false }, updated_on: NEW });
    ({ client } = sequence(jsonResponse(issueJson()), noContent(), jsonResponse(assigneeDropped)));
    expect(await saveMove(client, move)).toMatchObject({ ok: false, reason: 'not_accepted' });
  });

  it("returns Redmine's validation messages on 422", async () => {
    const { client } = sequence(
      jsonResponse(issueJson()),
      jsonResponse({ errors: ['Assignee is invalid', 'Due date is too late'] }, 422),
    );
    expect(await saveMove(client, move)).toEqual({
      ok: false,
      reason: 'invalid',
      messages: ['Assignee is invalid', 'Due date is too late'],
    });
  });

  it('maps 403, 404, network and other errors, on the first read or the PUT', async () => {
    let { client } = sequence(jsonResponse({}, 404));
    expect(await saveMove(client, move)).toEqual({ ok: false, reason: 'not_found' });
    ({ client } = sequence(jsonResponse(issueJson()), jsonResponse({}, 403)));
    expect(await saveMove(client, move)).toEqual({ ok: false, reason: 'forbidden' });
    ({ client } = sequence(new TypeError('Failed to fetch')));
    expect(await saveMove(client, move)).toEqual({ ok: false, reason: 'network' });
    ({ client } = sequence(jsonResponse(issueJson()), jsonResponse({}, 500)));
    expect(await saveMove(client, move)).toEqual({ ok: false, reason: 'failed' });
    ({ client } = sequence(jsonResponse(issueJson()), jsonResponse({ errors: [] }, 422)));
    expect(await saveMove(client, move)).toEqual({ ok: false, reason: 'failed' });
  });

  it('is unknown when the PUT was sent but its answer or the re-read is lost', async () => {
    let { client } = sequence(jsonResponse(issueJson()), noContent(), new TypeError('Failed to fetch'));
    expect(await saveMove(client, move)).toEqual({ ok: false, reason: 'unknown' });
    ({ client } = sequence(jsonResponse(issueJson()), noContent(), jsonResponse({}, 500)));
    expect(await saveMove(client, move)).toEqual({ ok: false, reason: 'unknown' });
    ({ client } = sequence(jsonResponse(issueJson()), new TypeError('Failed to fetch')));
    expect(await saveMove(client, move)).toEqual({ ok: false, reason: 'unknown' });
  });
});
