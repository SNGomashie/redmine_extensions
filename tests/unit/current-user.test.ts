import { describe, expect, it, vi } from 'vitest';
import { createClient, type FetchFn } from '../../src/lib/redmine/client';
import { checkConnection } from '../../src/lib/redmine/current-user';

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const check = (answer: () => Promise<Response>) =>
  checkConnection(createClient({ baseUrl: 'http://r', apiKey: 'k', fetch: answer }));

describe('checkConnection', () => {
  it('GETs <base>/users/current.json through the client, key in the header only', async () => {
    const fetchFn = vi.fn<FetchFn>(() =>
      Promise.resolve(json(200, { user: { id: 5, login: 'alice', firstname: 'Alice', lastname: 'Demo' } })),
    );
    const client = createClient({ baseUrl: 'https://example.com/redmine', apiKey: 'secret', fetch: fetchFn });
    const result = await checkConnection(client);
    expect(result).toEqual({ kind: 'ok', name: 'Alice Demo', login: 'alice' });
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe('https://example.com/redmine/users/current.json');
    expect(url).not.toContain('secret');
    expect(new Headers(init?.headers).get('X-Redmine-API-Key')).toBe('secret');
    expect(init?.credentials).toBe('omit');
  });

  it('maps 401 to rejected and 403 to REST disabled', async () => {
    expect(await check(() => Promise.resolve(new Response('', { status: 401 })))).toEqual({ kind: 'rejected' });
    expect(await check(() => Promise.resolve(new Response('', { status: 403 })))).toEqual({ kind: 'disabled' });
  });

  it('maps a network failure to unreachable', async () => {
    expect(await check(() => Promise.reject(new TypeError('Failed to fetch')))).toEqual({ kind: 'unreachable' });
  });

  it('reports other answers with their status', async () => {
    expect(await check(() => Promise.resolve(new Response('x', { status: 500 })))).toEqual({
      kind: 'error',
      status: 500,
    });
    // 200 with something that is not Redmine's user JSON (a login page served by a proxy, for example).
    expect(await check(() => Promise.resolve(new Response('<html>', { status: 200 })))).toEqual({
      kind: 'error',
      status: 200,
    });
    expect(await check(() => Promise.resolve(json(200, { user: { id: 1 } })))).toEqual({ kind: 'error', status: 200 });
  });
});
