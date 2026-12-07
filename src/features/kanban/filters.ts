// Pure board filters: the options of each filter, the `rb_*` URL params and their validation. No DOM, no chrome.*.
import type { IdName, Membership, Version } from '../../lib/redmine/endpoints';
import type { BoardFilters } from './load';

export type FilterName = 'tracker' | 'version' | 'assignee';

export const FILTER_NAMES: readonly FilterName[] = ['tracker', 'version', 'assignee'];

/** The URL param of each filter. Redmine ignores `rb_*` params and never saves them into the issue query. */
export const FILTER_PARAMS: Readonly<Record<FilterName, string>> = {
  tracker: 'rb_tracker',
  version: 'rb_version',
  assignee: 'rb_assignee',
};

/** The closed-issue windows a board offers, in days (`0`: no closed issues). */
export const CLOSED_WINDOWS: readonly number[] = [0, 7, 14, 30, 90, 365];

/** The window when none is chosen. */
export const DEFAULT_CLOSED_WINDOW = 14;

/** The URL param of the closed-issue window. */
export const CLOSED_PARAM = 'rb_closed';

export interface FilterOption {
  value: string;
  label: string;
}

/** The values each filter accepts ("All" not included). */
export type FilterOptions = Record<FilterName, FilterOption[]>;

/** The filters in effect: only valid values, absent when not set. `closed`: the closed-issue window in days. */
export type FilterValues = Partial<Record<FilterName, string>> & { closed?: number };

export interface FilterOptionsInput {
  /** The project's trackers. */
  trackers: readonly IdName[];
  /** The project's versions, shared ones included. */
  versions: readonly Version[];
  memberships: readonly Membership[];
  /** Label of the "me" assignee option. */
  meLabel: string;
}

const VERSION_STATUS_ORDER = ['open', 'locked', 'closed'];

const option = (item: IdName): FilterOption => ({ value: String(item.id), label: item.name });

const byLabel = (a: FilterOption, b: FilterOption): number => a.label.localeCompare(b.label);

function statusRank(status: string): number {
  const rank = VERSION_STATUS_ORDER.indexOf(status);
  return rank === -1 ? VERSION_STATUS_ORDER.length : rank;
}

const compare = <T extends string | number>(a: T, b: T): number => (a < b ? -1 : a > b ? 1 : 0);

/** Redmine's `Version.sort_by_status`: by status, then dated versions by date, then undated; then name, id. */
function compareVersions(a: Version, b: Version): number {
  return (
    statusRank(a.status) - statusRank(b.status) ||
    compare(a.dueDate === null ? 1 : 0, b.dueDate === null ? 1 : 0) ||
    compare(a.dueDate ?? '', b.dueDate ?? '') ||
    compare(a.name, b.name) ||
    a.id - b.id
  );
}

/** Redmine labels versions `<project> - <version>` in its filters: shared versions with one name stay apart. */
const versionOption = (version: Version): FilterOption => ({
  value: String(version.id),
  label: version.projectName === undefined ? version.name : `${version.projectName} - ${version.name}`,
});

export function filterOptions({ trackers, versions, memberships, meLabel }: FilterOptionsInput): FilterOptions {
  const sortedVersions = [...versions].sort(compareVersions);
  const users = new Map<number, FilterOption>();
  const groups = new Map<number, FilterOption>();
  for (const { principal } of memberships) {
    (principal.type === 'group' ? groups : users).set(principal.id, option(principal));
  }
  return {
    tracker: trackers.map(option),
    version: sortedVersions.map(versionOption),
    assignee: [
      { value: 'me', label: meLabel },
      ...[...users.values()].sort(byLabel),
      ...[...groups.values()].sort(byLabel),
    ],
  };
}

/** The filters set in the route params whose value is in its list; any other value is ignored. */
export function parseFilters(params: Readonly<Record<string, string>>, options: FilterOptions): FilterValues {
  const values: FilterValues = {};
  for (const name of FILTER_NAMES) {
    const value = params[FILTER_PARAMS[name]];
    if (value !== undefined && options[name].some((o) => o.value === value)) values[name] = value;
  }
  const closed = params[CLOSED_PARAM];
  if (closed !== undefined) {
    const days = CLOSED_WINDOWS.find((d) => String(d) === closed);
    if (days !== undefined) values.closed = days;
  }
  return values;
}

/** The issue list filters for valid filter values. `me` stays `me`: Redmine adds the user's groups. */
export function toBoardFilters(values: FilterValues): BoardFilters {
  const filters: BoardFilters = {};
  if (values.tracker !== undefined) filters.trackerId = values.tracker;
  if (values.version !== undefined) filters.versionId = values.version;
  if (values.assignee !== undefined) filters.assigneeId = values.assignee;
  return filters;
}

/** The board route of a project under the site base URL, with the set filters only. */
export function boardUrl(baseUrl: string, projectId: string, values: FilterValues): string {
  const base = baseUrl.replace(/\/+$/, '');
  const query = new URLSearchParams({ rb_view: 'kanban' });
  for (const name of FILTER_NAMES) {
    const value = values[name];
    if (value) query.set(FILTER_PARAMS[name], value);
  }
  if (values.closed !== undefined) query.set(CLOSED_PARAM, String(values.closed));
  return `${base}/projects/${encodeURIComponent(projectId)}/issues?${query.toString()}`;
}
