// Pure URL helpers: site base URLs, match patterns, site lookup. No DOM, no chrome.*.

export type BaseUrlError = 'invalid' | 'scheme';

export type BaseUrlResult = { ok: true; url: string } | { ok: false; error: BaseUrlError };

function parse(input: string): URL | null {
  try {
    return new URL(input);
  } catch {
    return null;
  }
}

/** Path of a URL without trailing slashes: '' for the root. */
function basePath(url: URL): string {
  return url.pathname.replace(/\/+$/, '');
}

/**
 * Normalizes what a user typed as a Redmine address: `scheme://host[:port][/sub/path]`, host lowercased, no
 * trailing slash, no query, no hash. Only http and https.
 */
export function normalizeBaseUrl(input: string): BaseUrlResult {
  const url = parse(input.trim());
  if (!url) return { ok: false, error: 'invalid' };
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, error: 'scheme' };
  if (!url.hostname || url.username || url.password) return { ok: false, error: 'invalid' };
  return { ok: true, url: `${url.protocol}//${url.host}${basePath(url)}` };
}

/** Host permission match pattern for a base URL: `scheme://host/*`. No port: Firefox rejects ports there. */
export function originPattern(baseUrl: string): string {
  const url = new URL(baseUrl);
  return `${url.protocol}//${url.hostname}/*`;
}

/**
 * The saved site a page belongs to: same origin (scheme, host and port) and a path equal to the base path or
 * under it at a `/` boundary; the longest such base path. Null when none matches.
 */
export function findSite(sites: readonly string[], pageUrl: string): string | null {
  const page = parse(pageUrl);
  if (!page) return null;
  let best: { site: string; length: number } | null = null;
  for (const site of sites) {
    const base = parse(site);
    if (!base || base.origin !== page.origin) continue;
    const path = basePath(base);
    const inside = path === '' || page.pathname === path || page.pathname.startsWith(`${path}/`);
    // Nested sites (`/` and `/redmine`): the longest base path wins, whatever the order.
    if (inside && (!best || path.length > best.length)) best = { site, length: path.length };
  }
  return best?.site ?? null;
}
