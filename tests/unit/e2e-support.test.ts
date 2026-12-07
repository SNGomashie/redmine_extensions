import { describe, expect, it } from 'vitest';
import { readApiKey, waitForRedmine } from '../e2e/global-setup';
import { uniqueIdentifier } from '../e2e/support/redmine';

describe('uniqueIdentifier', () => {
  it('builds e2e-<timestamp>-<random>, a valid Redmine identifier', () => {
    const id = uniqueIdentifier(1_700_000_000_000, 0.5);
    expect(id).toMatch(/^e2e-1700000000000-[0-9a-z]{6}$/);
    expect(id.length).toBeLessThanOrEqual(100);
  });

  it('differs for different random values', () => {
    expect(uniqueIdentifier(1, 0.1)).not.toBe(uniqueIdentifier(1, 0.2));
  });
});

describe('waitForRedmine', () => {
  it('returns once /login answers 200', async () => {
    const statuses = [502, 200];
    const urls: string[] = [];
    await waitForRedmine('http://r', {
      fetch: (url) => {
        urls.push(url);
        return Promise.resolve(new Response('', { status: statuses.shift() ?? 500 }));
      },
      sleep: () => Promise.resolve(),
    });
    expect(urls).toEqual(['http://r/login', 'http://r/login']);
  });

  it('fails with a clear error after the timeout', async () => {
    let clock = 0;
    const result = waitForRedmine('http://r', {
      timeoutMs: 120_000,
      intervalMs: 2_000,
      fetch: () => Promise.reject(new Error('ECONNREFUSED')),
      now: () => clock,
      sleep: (ms) => {
        clock += ms;
        return Promise.resolve();
      },
    });
    await expect(result).rejects.toThrow(/Redmine at http:\/\/r is not ready after 120 s.*ECONNREFUSED/);
    expect(clock).toBe(120_000);
  });
});

describe('waitForRedmine request timeout', () => {
  it('aborts a hanging request at the deadline', async () => {
    const signals: (AbortSignal | null | undefined)[] = [];
    const result = waitForRedmine('http://r', {
      timeoutMs: 50,
      intervalMs: 10,
      fetch: (_url, init) => {
        signals.push(init?.signal);
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        });
      },
    });
    await expect(result).rejects.toThrow(/not ready after/);
    expect(signals[0]).toBeInstanceOf(AbortSignal);
  });
});

describe('readApiKey', () => {
  it('sends HTTP Basic auth and returns user.api_key', async () => {
    let auth: string | null = null;
    const key = await readApiKey('http://r', 'admin', 'admin', (_url, init) => {
      auth = new Headers(init?.headers).get('Authorization');
      return Promise.resolve(Response.json({ user: { api_key: 'k123' } }));
    });
    expect(key).toBe('k123');
    expect(auth).toBe(`Basic ${Buffer.from('admin:admin').toString('base64')}`);
  });

  it('fails clearly on a non-2xx answer', async () => {
    await expect(
      readApiKey('http://r', 'admin', 'x', () => Promise.resolve(new Response('', { status: 401 }))),
    ).rejects.toThrow(/HTTP 401/);
  });
});
