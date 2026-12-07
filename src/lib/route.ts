// Pure route handling for extension views inside Redmine pages. No DOM, no chrome.*.

/** A page the extension takes over: `<base>/projects/<identifier>/issues?rb_view=kanban`. */
export interface Route {
  view: 'kanban';
  /** Project identifier (or id) as it appears in the path, decoded. */
  projectId: string;
  /** Every `rb_*` query parameter (first value of each), `rb_view` included. */
  params: Record<string, string>;
}

const VIEW_PARAM = 'rb_view';
const KANBAN = 'kanban';
/** `/projects/<one segment>/issues` at the end of a path. */
const ISSUES_PATH = /\/projects\/([^/]+)\/issues$/;

function parse(input: string): URL | null {
  try {
    return new URL(input);
  } catch {
    return null;
  }
}

function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

/** The board route of `url` under the site `baseUrl` (same origin, path below the base path), or null. */
export function parseRoute(url: string, baseUrl: string): Route | null {
  const page = parse(url);
  const base = parse(baseUrl);
  if (!page || !base || page.origin !== base.origin) return null;
  if (page.searchParams.get(VIEW_PARAM) !== KANBAN) return null;
  const basePath = base.pathname.replace(/\/+$/, '');
  if (!page.pathname.startsWith(`${basePath}/projects/`)) return null;
  const match = ISSUES_PATH.exec(page.pathname.slice(basePath.length));
  if (!match || match.index !== 0 || match[1] === undefined) return null;
  const projectId = decodeSegment(match[1]);
  if (!projectId) return null;
  const params: Record<string, string> = {};
  for (const [name, value] of page.searchParams) {
    if (name.startsWith('rb_') && !(name in params)) params[name] = value;
  }
  return { view: KANBAN, projectId, params };
}

/** Whether `url` looks like a board route, before the site is known (to hide Redmine's content at once). */
export function isBoardCandidate(url: string): boolean {
  const page = parse(url);
  return page !== null && page.searchParams.get(VIEW_PARAM) === KANBAN && ISSUES_PATH.test(page.pathname);
}

/**
 * The board route for a project's Issues tab URL: same path, query `rb_view=kanban`. Null when the tab does not
 * point to a project issue list of the site.
 */
export function boardUrlFromIssues(issuesUrl: string, baseUrl: string): string | null {
  const url = parse(issuesUrl);
  if (!url) return null;
  url.search = '';
  url.hash = '';
  url.searchParams.set(VIEW_PARAM, KANBAN);
  const board = url.toString();
  return parseRoute(board, baseUrl) ? board : null;
}
