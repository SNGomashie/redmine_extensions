// Runs once before the e2e tests: waits for Redmine, then reads the admin API key for the REST factory.
import { ADMIN_KEY_ENV, redmineUrl } from './support/env';

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface WaitOptions {
  timeoutMs?: number;
  intervalMs?: number;
  fetch?: Fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** Polls `<base>/login` until it answers 200. Throws a clear error after `timeoutMs` (default 120 s), even when a
 * request hangs. */
export async function waitForRedmine(base: string, options: WaitOptions = {}): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 120_000;
  const intervalMs = options.intervalMs ?? 2_000;
  const doFetch = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const deadline = now() + timeoutMs;
  let last: string;
  for (;;) {
    try {
      // A request that hangs must not outlast the deadline.
      const left = Math.max(deadline - now(), 1);
      const response = await doFetch(`${base}/login`, { redirect: 'manual', signal: AbortSignal.timeout(left) });
      if (response.status === 200) return;
      last = `HTTP ${response.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    if (now() >= deadline) {
      throw new Error(
        `Redmine at ${base} is not ready after ${Math.round(timeoutMs / 1000)} s (${base}/login: ${last}). ` +
          'Start the devcontainer services (redmine, db, redmine-seed) or set REDMINE_URL.',
      );
    }
    await sleep(intervalMs);
  }
}

/** Reads the API key of `login` with HTTP Basic auth on `/users/current.json`. */
export async function readApiKey(base: string, login: string, password: string, doFetch: Fetch = fetch): Promise<string> {
  const auth = Buffer.from(`${login}:${password}`).toString('base64');
  const response = await doFetch(`${base}/users/current.json`, {
    headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(
      `Cannot read the API key of ${login} (${base}/users/current.json: HTTP ${response.status}). ` +
        'Is the REST web service enabled (redmine-seed)?',
    );
  }
  const body: unknown = await response.json();
  const key = isRecord(body) && isRecord(body['user']) ? body['user']['api_key'] : undefined;
  if (typeof key !== 'string' || key === '') throw new Error(`No api_key in ${base}/users/current.json for ${login}.`);
  return key;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export default async function globalSetup(): Promise<void> {
  const base = redmineUrl();
  await waitForRedmine(base);
  process.env[ADMIN_KEY_ENV] = await readApiKey(base, 'admin', 'admin');
}
