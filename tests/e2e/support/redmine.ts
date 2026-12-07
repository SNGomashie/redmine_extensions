// REST factory for e2e test data, acting as the Redmine admin (API key from the global setup).
// Each spec creates its own project with createProject() and deletes it in afterAll. Never use or change
// data another spec (or the boards-demo project) relies on.
import { adminApiKey, redmineUrl } from './env';

export interface Project {
  id: number;
  identifier: string;
  name: string;
}

export interface Issue {
  id: number;
  subject: string;
  [field: string]: unknown;
}

/** Issue fields as the REST API takes them (`subject`, `tracker_id`, `status_id`, `assigned_to_id`, ...). */
export type IssueAttributes = Record<string, unknown>;

type Json = Record<string, unknown>;

/** A project identifier no other run uses: `e2e-<timestamp>-<random>`. */
export function uniqueIdentifier(now: number = Date.now(), random: number = Math.random()): string {
  const suffix = Math.floor(random * 36 ** 6).toString(36).padStart(6, '0');
  return `e2e-${now}-${suffix}`;
}

async function api(method: string, path: string, body?: Json): Promise<Json | undefined> {
  const url = `${redmineUrl()}${path}`;
  const init: RequestInit = {
    method,
    headers: { 'X-Redmine-API-Key': adminApiKey(), 'Content-Type': 'application/json', Accept: 'application/json' },
  };
  if (body) init.body = JSON.stringify(body);
  const response = await fetch(url, init);
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path}: HTTP ${response.status} ${text.slice(0, 500)}`);
  if (text.trim() === '') return undefined; // 204 / empty 200 on PUT and DELETE
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) throw new Error(`${method} ${path}: unexpected JSON ${text.slice(0, 200)}`);
  return parsed;
}

async function get(path: string): Promise<Json> {
  const body = await api('GET', path);
  if (!body) throw new Error(`GET ${path}: empty body`);
  return body;
}

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function records(body: Json, key: string): Json[] {
  const list = body[key];
  return Array.isArray(list) ? list.filter(isRecord) : [];
}

function record(body: Json | undefined, key: string): Json {
  const value = body?.[key];
  if (!isRecord(value)) throw new Error(`Response has no "${key}" object`);
  return value;
}

function numberField(value: Json, key: string): number {
  const field = value[key];
  if (typeof field !== 'number') throw new Error(`Field "${key}" is not a number`);
  return field;
}

async function idByName(path: string, listKey: string, name: string, field = 'name'): Promise<number> {
  const match = records(await get(path), listKey).find((item) => item[field] === name);
  if (!match) throw new Error(`No ${listKey} entry with ${field} "${name}" in ${path}`);
  return numberField(match, 'id');
}

/** Creates a private project with every tracker and the issue + time tracking modules. */
export async function createProject(name?: string): Promise<Project> {
  const identifier = uniqueIdentifier();
  const trackerIds = records(await get('/trackers.json'), 'trackers').map((t) => numberField(t, 'id'));
  const projectName = name ?? `E2E ${identifier}`;
  const created = record(
    await api('POST', '/projects.json', {
      project: {
        name: projectName,
        identifier,
        is_public: false,
        tracker_ids: trackerIds,
        enabled_module_names: ['issue_tracking', 'time_tracking'],
      },
    }),
    'project',
  );
  return { id: numberField(created, 'id'), identifier, name: projectName };
}

async function addMembership(project: Project, principalId: number, roleName: string): Promise<void> {
  const roleId = await idByName('/roles.json', 'roles', roleName);
  await api('POST', `/projects/${project.identifier}/memberships.json`, {
    membership: { user_id: principalId, role_ids: [roleId] },
  });
}

/** Adds the user `login` to the project with the role `roleName` (for example "Developer"). */
export async function addMember(project: Project, login: string, roleName: string): Promise<void> {
  await addMembership(project, await userId(login), roleName);
}

/** Adds the group `groupName` (for example "Team Blue") to the project with the role `roleName`. */
export async function addGroupMember(project: Project, groupName: string, roleName: string): Promise<void> {
  await addMembership(project, await groupId(groupName), roleName);
}

export async function createIssue(project: Project, attrs: IssueAttributes): Promise<Issue> {
  const created = record(await api('POST', '/issues.json', { issue: { ...attrs, project_id: project.id } }), 'issue');
  return toIssue(created);
}

/** Updates an issue. Redmine answers 204 even when it drops a field: re-read with getIssue() to check. */
export async function updateIssue(id: number, attrs: IssueAttributes): Promise<void> {
  await api('PUT', `/issues/${id}.json`, { issue: attrs });
}

/** Reads an issue; `include` is passed through (for example "allowed_statuses,journals"). */
export async function getIssue(id: number, include?: string): Promise<Issue> {
  const query = include ? `?include=${encodeURIComponent(include)}` : '';
  return toIssue(record(await get(`/issues/${id}.json${query}`), 'issue'));
}

/** Deletes the project (Redmine schedules the deletion; the project is gone from the API at once). */
export async function deleteProject(project: Project): Promise<void> {
  await api('DELETE', `/projects/${project.identifier}.json`);
}

function toIssue(value: Json): Issue {
  const subject = value['subject'];
  return { ...value, id: numberField(value, 'id'), subject: typeof subject === 'string' ? subject : '' };
}

/** Sets the project's enabled modules (for example `['time_tracking']` turns issue tracking off). */
export async function setProjectModules(project: Project, moduleNames: string[]): Promise<void> {
  await api('PUT', `/projects/${project.identifier}.json`, { project: { enabled_module_names: moduleNames } });
}

/** The id of the user `login`. */
export async function userId(login: string): Promise<number> {
  return idByName(`/users.json?name=${encodeURIComponent(login)}&limit=100`, 'users', login, 'login');
}

/** The id of the group `groupName`. */
export async function groupId(groupName: string): Promise<number> {
  return idByName('/groups.json?limit=100', 'groups', groupName);
}
