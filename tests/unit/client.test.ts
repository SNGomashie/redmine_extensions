import { describe, expect, it, vi } from 'vitest';
import { createClient, RedmineError, type FetchFn } from '../../src/lib/redmine/client';

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function mockFetch(...responses: (Response | Error)[]) {
  const queue = [...responses];
  return vi.fn<FetchFn>(() => {
    const next = queue.shift();
    if (!next) return Promise.reject(new Error('unexpected request'));
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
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

const call = (fetchFn: ReturnType<typeof mockFetch>, index = 0): { url: string; init: RequestInit } => {
  const args = fetchFn.mock.calls[index];
  if (!args) throw new Error(`no call ${index}`);
  return { url: args[0], init: args[1] ?? {} };
};

describe('createClient', () => {
  it('GETs with the key in the header, never in the URL, without cookies', async () => {
    const fetchFn = mockFetch(json(200, { issue: { id: 1 } }));
    const client = createClient({ baseUrl: 'http://redmine:3000', apiKey: 'secret-key', fetch: fetchFn });
    expect(await client.get('/issues/1.json', { include: 'allowed_statuses' })).toEqual({ issue: { id: 1 } });
    const { url, init } = call(fetchFn);
    expect(url).toBe('http://redmine:3000/issues/1.json?include=allowed_statuses');
    expect(url).not.toContain('secret-key');
    const headers = new Headers(init.headers);
    expect(headers.get('X-Redmine-API-Key')).toBe('secret-key');
    expect(headers.get('Accept')).toBe('application/json');
    expect(headers.has('Content-Type')).toBe(false);
    expect(init.credentials).toBe('omit');
    expect(init.method ?? 'GET').toBe('GET');
    // A redirect (SSO, proxy, https → http) must not carry the key header to another URL.
    expect(init.redirect).toBe('error');
  });

  it('keeps the sub-path of the base URL', async () => {
    const fetchFn = mockFetch(json(200, {}));
    const client = createClient({ baseUrl: 'https://example.com/redmine', apiKey: 'k', fetch: fetchFn });
    await client.get('/users/current.json');
    expect(call(fetchFn).url).toBe('https://example.com/redmine/users/current.json');
  });

  it('encodes params and leaves out undefined ones', async () => {
    const fetchFn = mockFetch(json(200, {}));
    const client = createClient({ baseUrl: 'http://r', apiKey: 'k', fetch: fetchFn });
    await client.get('/issues.json', { closed_on: '>t-14', project_id: 7, assigned_to_id: undefined });
    expect(call(fetchFn).url).toBe('http://r/issues.json?closed_on=%3Et-14&project_id=7');
  });

  it('refuses a path that does not start with a slash', async () => {
    const fetchFn = mockFetch(json(200, {}));
    const client = createClient({ baseUrl: 'http://r', apiKey: 'k', fetch: fetchFn });
    for (const path of ['https://evil.test/x.json', '//evil.test/x.json', 'issues.json']) {
      const error: unknown = await client.get(path).then(() => null, (e: unknown) => e);
      // A programming error, not an answer from Redmine; the message does not echo the path.
      expect(error).toBeInstanceOf(TypeError);
      expect(error).not.toBeInstanceOf(RedmineError);
      expect(String(error)).not.toContain('evil');
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('getAll pages with limit=100 and offset: 250 items take 3 requests', async () => {
    const items = Array.from({ length: 250 }, (_, i) => ({ id: i + 1 }));
    const page = (offset: number) =>
      json(200, { issues: items.slice(offset, offset + 100), total_count: 250, offset, limit: 100 });
    const fetchFn = mockFetch(page(0), page(100), page(200));
    const client = createClient({ baseUrl: 'http://r/sub', apiKey: 'k', fetch: fetchFn });
    const all = await client.getAll('/issues.json', 'issues', { project_id: 3 });
    expect(all).toEqual(items);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(call(fetchFn, 0).url).toBe('http://r/sub/issues.json?project_id=3&limit=100&offset=0');
    expect(call(fetchFn, 1).url).toBe('http://r/sub/issues.json?project_id=3&limit=100&offset=100');
    expect(call(fetchFn, 2).url).toBe('http://r/sub/issues.json?project_id=3&limit=100&offset=200');
  });

  it('getAll stops on an empty page even if total_count says more', async () => {
    const fetchFn = mockFetch(json(200, { issues: [{ id: 1 }], total_count: 5 }), json(200, { issues: [], total_count: 5 }));
    const client = createClient({ baseUrl: 'http://r', apiKey: 'k', fetch: fetchFn });
    expect(await client.getAll('/issues.json', 'issues')).toEqual([{ id: 1 }]);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('getAll returns one page for a list without total_count', async () => {
    const fetchFn = mockFetch(json(200, { issue_statuses: [{ id: 1 }, { id: 2 }] }));
    const client = createClient({ baseUrl: 'http://r', apiKey: 'k', fetch: fetchFn });
    expect(await client.getAll('/issue_statuses.json', 'issue_statuses')).toEqual([{ id: 1 }, { id: 2 }]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('getAll rejects a page without the collection as invalid_response', async () => {
    const fetchFn = mockFetch(json(200, { other: [] }));
    const client = createClient({ baseUrl: 'http://r', apiKey: 'k', fetch: fetchFn });
    const error = await failure(client.getAll('/issues.json', 'issues'));
    expect(error.kind).toBe('invalid_response');
    expect(error.status).toBe(200);
  });

  it('PUTs a JSON body with Content-Type; 204 resolves to undefined without parsing', async () => {
    const response = new Response(null, { status: 204 });
    const jsonSpy = vi.spyOn(response, 'json');
    const fetchFn = mockFetch(response);
    const client = createClient({ baseUrl: 'http://r/sub', apiKey: 'k', fetch: fetchFn });
    expect(await client.put('/issues/5.json', { issue: { status_id: 2 } })).toBeUndefined();
    expect(jsonSpy).not.toHaveBeenCalled();
    const { url, init } = call(fetchFn);
    expect(url).toBe('http://r/sub/issues/5.json');
    expect(init.method).toBe('PUT');
    expect(init.body).toBe('{"issue":{"status_id":2}}');
    const headers = new Headers(init.headers);
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('X-Redmine-API-Key')).toBe('k');
    expect(init.credentials).toBe('omit');
    expect(init.redirect).toBe('error');
  });

  it('an empty 200 body resolves to undefined', async () => {
    const fetchFn = mockFetch(new Response('', { status: 200 }));
    const client = createClient({ baseUrl: 'http://r', apiKey: 'k', fetch: fetchFn });
    expect(await client.put('/issues/5.json', {})).toBeUndefined();
  });

  it('maps 422 to unprocessable with the messages from the errors array', async () => {
    const fetchFn = mockFetch(json(422, { errors: ['Status is invalid', 'Assignee is invalid'] }));
    const client = createClient({ baseUrl: 'http://r', apiKey: 'k', fetch: fetchFn });
    const error = await failure(client.put('/issues/5.json', { issue: {} }));
    expect(error).toBeInstanceOf(Error);
    expect(error.kind).toBe('unprocessable');
    expect(error.status).toBe(422);
    expect(error.messages).toEqual(['Status is invalid', 'Assignee is invalid']);
  });

  it('a 422 without a usable errors array still is unprocessable, with no messages', async () => {
    const fetchFn = mockFetch(new Response('<html>', { status: 422 }));
    const client = createClient({ baseUrl: 'http://r', apiKey: 'k', fetch: fetchFn });
    const error = await failure(client.put('/issues/5.json', {}));
    expect(error.kind).toBe('unprocessable');
    expect(error.messages).toEqual([]);
  });

  it.each([
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [500, 'server'],
    [503, 'server'],
  ] as const)('maps %i to %s', async (status, kind) => {
    const fetchFn = mockFetch(new Response('nope', { status }));
    const client = createClient({ baseUrl: 'http://r', apiKey: 'secret-key', fetch: fetchFn });
    const error = await failure(client.get('/issues.json'));
    expect(error.kind).toBe(kind);
    expect(error.status).toBe(status);
    expect(error.message).not.toContain('secret-key');
  });

  it('maps other non-2xx answers to http with their status', async () => {
    const fetchFn = mockFetch(new Response('', { status: 409 }));
    const client = createClient({ baseUrl: 'http://r', apiKey: 'k', fetch: fetchFn });
    const error = await failure(client.get('/issues.json'));
    expect(error.kind).toBe('http');
    expect(error.status).toBe(409);
  });

  it('maps a fetch that throws to network, status 0', async () => {
    const fetchFn = mockFetch(new TypeError('Failed to fetch'));
    const client = createClient({ baseUrl: 'http://r', apiKey: 'secret-key', fetch: fetchFn });
    const error = await failure(client.get('/issues.json'));
    expect(error.kind).toBe('network');
    expect(error.status).toBe(0);
    expect(error.message).not.toContain('secret-key');
  });

  it('maps malformed JSON to invalid_response', async () => {
    const fetchFn = mockFetch(new Response('<html>login</html>', { status: 200 }));
    const client = createClient({ baseUrl: 'http://r', apiKey: 'k', fetch: fetchFn });
    const error = await failure(client.get('/issues.json'));
    expect(error.kind).toBe('invalid_response');
    expect(error.status).toBe(200);
  });

  it('uses the global fetch when none is given', async () => {
    const fetchFn = mockFetch(json(200, { ok: true }));
    vi.stubGlobal('fetch', fetchFn);
    try {
      expect(await createClient({ baseUrl: 'http://r', apiKey: 'k' }).get('/x.json')).toEqual({ ok: true });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
