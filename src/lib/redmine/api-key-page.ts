// Reads the user's API key from Redmine's `<base>/my/api_key` page (HTML, session). Pure: no chrome.*.

export type ApiKeyPage = { kind: 'key'; key: string } | { kind: 'sudo' } | { kind: 'login' } | { kind: 'unknown' };

/** Redmine keys are 40 hex characters; accept any plain token of reasonable length. */
const KEY_RE = /^[A-Za-z0-9_-]{16,128}$/;

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/**
 * Classifies the page `fetch(<base>/my/api_key)` ended on. `finalUrl` is the response URL after redirects.
 * A page outside the site (other origin or base path) is `unknown`, whatever it contains.
 */
export function parseApiKeyPage(html: string, finalUrl: string, baseUrl: string): ApiKeyPage {
  const page = parseUrl(finalUrl);
  const base = parseUrl(baseUrl);
  if (!page || !base || page.origin !== base.origin) return { kind: 'unknown' };
  const basePath = base.pathname.replace(/\/+$/, '');
  const path = page.pathname;
  if (path === `${basePath}/login`) return { kind: 'login' };
  if (path !== `${basePath}/my/api_key`) return { kind: 'unknown' };

  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (doc.querySelector('#sudo-form, input[name="sudo_password"]')) return { kind: 'sudo' };
  const key = doc.querySelector('#content .box pre')?.textContent.trim() ?? '';
  return KEY_RE.test(key) ? { kind: 'key', key } : { kind: 'unknown' };
}

/**
 * Login of the signed-in user on a Redmine page, or null when nobody is signed in. Redmine 7 shows it as
 * `@login` in the account menu; older layouts had `#loggedas a.user`.
 */
export function loggedInLogin(doc: Document): string | null {
  const menu = doc.querySelector('#account .user-login')?.textContent.trim().replace(/^@/, '');
  if (menu) return menu;
  const old = doc.querySelector('#loggedas a.user')?.textContent.trim();
  return old || null;
}
