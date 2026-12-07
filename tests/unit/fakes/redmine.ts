// Fixture-backed fake of the Redmine REST API for unit tests. Fixtures in `tests/unit/fixtures/redmine/` were
// captured from the devcontainer Redmine (seeded `boards-demo` project, user alice).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { vi } from 'vitest';
import type { FetchFn } from '../../../src/lib/redmine/client';

export function fixture(name: string): unknown {
  return JSON.parse(readFileSync(path.join(import.meta.dirname, '../fixtures/redmine', `${name}.json`), 'utf8'));
}

export const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** A fetch that answers each request with `respond(url)`; every requested URL is recorded in `mock.calls`. */
export function routeFetch(respond: (url: URL) => unknown) {
  return vi.fn<FetchFn>((url) => Promise.resolve(jsonResponse(respond(new URL(url)))));
}

export function requestedUrls(fetchFn: ReturnType<typeof routeFetch>): URL[] {
  return fetchFn.mock.calls.map(([url]) => new URL(url));
}
