// Typed endpoint functions on the REST client. Each one checks the response shape and maps Redmine's
// snake_case JSON into plain models; a response of the wrong shape is a RedmineError `invalid_response`.
import { isRecord, RedmineError, type Params, type RedmineClient } from './client';

export interface IdName {
  id: number;
  name: string;
}

export interface IssueStatus extends IdName {
  isClosed: boolean;
}

export interface IssuePriority extends IdName {
  isDefault: boolean;
  /** Inactive priorities are listed too: an issue can still carry one, but it cannot be picked. */
  active: boolean;
}

export interface Tracker extends IdName {
  defaultStatusId?: number;
  /** Core fields the tracker shows (`due_date`, `assigned_to_id`, ...). Absent when the API does not say. */
  enabledStandardFields?: string[];
}

export interface Project extends IdName {
  identifier: string;
  trackers: IdName[];
  issueCategories: IdName[];
  /** Module names, e.g. `issue_tracking`, `time_tracking`. */
  enabledModules: string[];
}

export interface Version extends IdName {
  /** `open`, `locked` or `closed`. */
  status: string;
  /** Redmine's `effective_date` (shown as "due date"), `YYYY-MM-DD`. */
  dueDate: string | null;
  /** The owning project: a shared version can belong to another project. */
  projectId?: number;
  projectName?: string;
}

export type PrincipalType = 'user' | 'group';

export interface Principal extends IdName {
  type: PrincipalType;
}

export interface Membership {
  id: number;
  principal: Principal;
  roles: IdName[];
}

export interface CurrentUser extends IdName {
  login: string;
  admin: boolean;
  memberships: { projectId: number; roleIds: number[] }[];
}

export interface Issue {
  id: number;
  subject: string;
  projectId: number;
  tracker: IdName;
  status: IssueStatus;
  priority: IdName;
  author: IdName;
  /** User or group; absent when unassigned. */
  assignee?: IdName;
  /** Empty when the issue has none. */
  description: string;
  startDate: string | null;
  dueDate: string | null;
  doneRatio: number;
  updatedOn: string;
  closedOn: string | null;
  version?: IdName;
  category?: IdName;
  estimatedHours?: number;
  /** Absent when the user may not view time entries in the project. */
  spentHours?: number;
}

/** Filters for the issue list, as Redmine query params (`status_id`, `tracker_id`, ...). */
export type IssueParams = Params;

const num = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
const dateOrNull = (value: unknown): string | null => str(value) ?? null;

function idName(value: unknown): IdName | undefined {
  if (!isRecord(value)) return undefined;
  const id = num(value['id']);
  const name = str(value['name']);
  return id === undefined || name === undefined ? undefined : { id, name };
}

function invalid(what: string): RedmineError {
  return new RedmineError('invalid_response', 200, `${what}: unexpected response`);
}

/** Maps every item with `parse`; one item that does not parse fails the whole list. */
function parseList<T>(items: unknown, parse: (item: unknown) => T | undefined, what: string): T[] {
  if (!Array.isArray(items)) throw invalid(what);
  return items.map((item: unknown) => {
    const parsed = parse(item);
    if (parsed === undefined) throw invalid(what);
    return parsed;
  });
}

function field(body: unknown, key: string): unknown {
  return isRecord(body) ? body[key] : undefined;
}

/** Path segment for a project id or identifier. `.` and `..` would resolve to another path: refused. */
function projectPath(projectId: string | number): string {
  const id = String(projectId);
  if (id === '' || id === '.' || id === '..') throw new TypeError('Not a project id');
  return `/projects/${encodeURIComponent(id)}`;
}

function parseStatus(value: unknown): IssueStatus | undefined {
  const base = idName(value);
  if (!base || !isRecord(value)) return undefined;
  return { ...base, isClosed: value['is_closed'] === true };
}

export async function fetchIssueStatuses(client: RedmineClient): Promise<IssueStatus[]> {
  const body = await client.get('/issue_statuses.json');
  return parseList(field(body, 'issue_statuses'), parseStatus, 'issue statuses');
}

/** All priorities (active and inactive) in Redmine's position order: lowest priority first. */
export async function fetchIssuePriorities(client: RedmineClient): Promise<IssuePriority[]> {
  const body = await client.get('/enumerations/issue_priorities.json');
  return parseList(
    field(body, 'issue_priorities'),
    (item) => {
      const base = idName(item);
      return base && isRecord(item) ? { ...base, isDefault: item['is_default'] === true, active: item['active'] !== false } : undefined;
    },
    'issue priorities',
  );
}

export async function fetchTrackers(client: RedmineClient): Promise<Tracker[]> {
  const body = await client.get('/trackers.json');
  return parseList(
    field(body, 'trackers'),
    (item): Tracker | undefined => {
      const base = idName(item);
      if (!base || !isRecord(item)) return undefined;
      const tracker: Tracker = { ...base };
      const defaultStatus = idName(item['default_status']);
      if (defaultStatus) tracker.defaultStatusId = defaultStatus.id;
      const fields: unknown = item['enabled_standard_fields'];
      if (Array.isArray(fields)) tracker.enabledStandardFields = fields.filter((f): f is string => typeof f === 'string');
      return tracker;
    },
    'trackers',
  );
}

export async function fetchProject(client: RedmineClient, projectId: string | number): Promise<Project> {
  const body = await client.get(`${projectPath(projectId)}.json`, {
    include: 'trackers,issue_categories,enabled_modules',
  });
  const project = field(body, 'project');
  const base = idName(project);
  const identifier = str(field(project, 'identifier'));
  if (!base || identifier === undefined) throw invalid('project');
  const optionalList = (key: string): unknown => field(project, key) ?? [];
  return {
    ...base,
    identifier,
    trackers: parseList(optionalList('trackers'), idName, 'project trackers'),
    issueCategories: parseList(optionalList('issue_categories'), idName, 'project categories'),
    enabledModules: parseList(optionalList('enabled_modules'), (m) => str(field(m, 'name')), 'project modules'),
  };
}

export async function fetchVersions(client: RedmineClient, projectId: string | number): Promise<Version[]> {
  const body = await client.get(`${projectPath(projectId)}/versions.json`);
  return parseList(
    field(body, 'versions'),
    (item): Version | undefined => {
      const base = idName(item);
      const status = str(field(item, 'status'));
      if (!base || status === undefined) return undefined;
      const version: Version = { ...base, status, dueDate: dateOrNull(field(item, 'due_date')) };
      const owner = idName(field(item, 'project'));
      return owner ? { ...version, projectId: owner.id, projectName: owner.name } : version;
    },
    'versions',
  );
}

function parseMembership(item: unknown): Membership | undefined {
  const id = num(field(item, 'id'));
  const user = idName(field(item, 'user'));
  const group = idName(field(item, 'group'));
  const roles = field(item, 'roles');
  if (id === undefined || (!user && !group) || !Array.isArray(roles)) return undefined;
  const principal: Principal = user ? { ...user, type: 'user' } : { ...(group as IdName), type: 'group' };
  // A role inherited from a group shows up twice (once with `inherited: true`): keep each role once.
  const unique = new Map<number, IdName>();
  for (const role of roles) {
    const parsed = idName(role);
    if (!parsed) return undefined;
    if (!unique.has(parsed.id)) unique.set(parsed.id, parsed);
  }
  return { id, principal, roles: [...unique.values()] };
}

/** Every membership of the project, over all pages. Needs `view_members` (public by default). */
export async function fetchMemberships(client: RedmineClient, projectId: string | number): Promise<Membership[]> {
  const items = await client.getAll(`${projectPath(projectId)}/memberships.json`, 'memberships');
  return parseList(items, parseMembership, 'memberships');
}

export async function fetchCurrentUser(client: RedmineClient): Promise<CurrentUser> {
  const body = await client.get('/users/current.json', { include: 'memberships' });
  const user = field(body, 'user');
  const id = num(field(user, 'id'));
  const login = str(field(user, 'login'));
  if (id === undefined || login === undefined) throw invalid('current user');
  const name = [str(field(user, 'firstname')), str(field(user, 'lastname'))].filter(Boolean).join(' ') || login;
  const memberships = parseList(
    field(user, 'memberships') ?? [],
    (item) => {
      const project = idName(field(item, 'project'));
      const roles = field(item, 'roles');
      if (!project || !Array.isArray(roles)) return undefined;
      const roleIds = parseList(roles, (role) => num(field(role, 'id')), 'current user roles');
      return { projectId: project.id, roleIds: [...new Set(roleIds)] };
    },
    'current user memberships',
  );
  return { id, name, login, admin: field(user, 'admin') === true, memberships };
}

/** Maps one issue of `/issues.json`; `undefined` when a required field is missing. */
export function parseIssue(item: unknown): Issue | undefined {
  if (!isRecord(item)) return undefined;
  const id = num(item['id']);
  const subject = str(item['subject']);
  const project = idName(item['project']);
  const tracker = idName(item['tracker']);
  const status = parseStatus(item['status']);
  const priority = idName(item['priority']);
  const author = idName(item['author']);
  const updatedOn = str(item['updated_on']);
  if (
    id === undefined ||
    subject === undefined ||
    !project ||
    !tracker ||
    !status ||
    !priority ||
    !author ||
    updatedOn === undefined
  ) {
    return undefined;
  }
  const issue: Issue = {
    id,
    subject,
    projectId: project.id,
    tracker,
    status,
    priority,
    author,
    description: str(item['description']) ?? '',
    startDate: dateOrNull(item['start_date']),
    dueDate: dateOrNull(item['due_date']),
    doneRatio: num(item['done_ratio']) ?? 0,
    updatedOn,
    closedOn: dateOrNull(item['closed_on']),
  };
  // Optional fields: Redmine leaves the key out (or sends null) when there is no value.
  const assignee = idName(item['assigned_to']);
  if (assignee) issue.assignee = assignee;
  const version = idName(item['fixed_version']);
  if (version) issue.version = version;
  const category = idName(item['category']);
  if (category) issue.category = category;
  const estimatedHours = num(item['estimated_hours']);
  if (estimatedHours !== undefined) issue.estimatedHours = estimatedHours;
  const spentHours = num(item['spent_hours']);
  if (spentHours !== undefined) issue.spentHours = spentHours;
  return issue;
}

/** Every issue matching `params`, over all pages. */
export async function fetchIssues(client: RedmineClient, params: IssueParams): Promise<Issue[]> {
  const items = await client.getAll('/issues.json', 'issues', params);
  return parseList(items, parseIssue, 'issues');
}

/** One issue, read fresh (`updated_on`, status and assignee as Redmine has them now). */
export async function fetchIssue(client: RedmineClient, id: number): Promise<Issue> {
  const body = await client.get(`/issues/${encodeURIComponent(String(id))}.json`);
  const issue = parseIssue(field(body, 'issue'));
  if (!issue) throw invalid('issue');
  return issue;
}

export interface IssueMove {
  statusId: number;
  /** `null` unassigns the issue. */
  assignedToId: number | null;
}

/**
 * Sets an issue's status and assignee. Redmine answers 204 even when it drops a value it does not allow (workflow,
 * permissions): re-read the issue to know what was saved.
 */
export async function updateIssue(client: RedmineClient, id: number, move: IssueMove): Promise<void> {
  await client.put(`/issues/${encodeURIComponent(String(id))}.json`, {
    issue: { status_id: move.statusId, assigned_to_id: move.assignedToId ?? '' },
  });
}

export interface Role extends IdName {
  /** Permission names, e.g. `edit_issues`. */
  permissions: string[];
}

export async function fetchRole(client: RedmineClient, id: number): Promise<Role> {
  const body = await client.get(`/roles/${encodeURIComponent(String(id))}.json`);
  const role = field(body, 'role');
  const base = idName(role);
  if (!base) throw invalid('role');
  return { ...base, permissions: parseList(field(role, 'permissions') ?? [], str, 'role permissions') };
}
