// Picks up the signed-in user's API key from `<base>/my/api_key` when none is stored for them.
import { readApiKey, saveApiKey } from '../lib/api-key';
import { loggedInLogin, parseApiKeyPage } from '../lib/redmine/api-key-page';
import type { FetchFn } from '../lib/redmine/client';

export type SyncOutcome = 'anonymous' | 'kept' | 'stored' | 'failed';

/**
 * One attempt: fetches the key page (same origin, with the session) unless a key for the signed-in user is
 * stored. A pasted key Redmine never confirmed (login '') is replaced. Failures store nothing.
 */
export async function syncApiKey(
  site: string,
  doc: Document,
  fetchFn: FetchFn = (url, init) => fetch(url, init),
): Promise<SyncOutcome> {
  const login = loggedInLogin(doc);
  if (!login) return 'anonymous';
  const stored = await readApiKey(site);
  if (stored?.login === login) return 'kept';
  try {
    const response = await fetchFn(`${site}/my/api_key`, { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) return 'failed';
    const html = await response.text();
    const page = parseApiKeyPage(html, response.url, site);
    if (page.kind !== 'key') return 'failed';
    // The key belongs to the session the fetch used, which may differ from the user this page was rendered for
    // (a cached page, a login in another tab): take the login from the key page itself.
    const owner = loggedInLogin(new DOMParser().parseFromString(html, 'text/html'));
    if (!owner) return 'failed';
    await saveApiKey(site, { key: page.key, source: 'page', login: owner });
    return 'stored';
  } catch {
    return 'failed';
  }
}
