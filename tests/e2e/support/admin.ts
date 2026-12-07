// Admin-only setup that Redmine's REST API cannot do, through its HTML forms with an admin session.
// Trackers are global: create them once under a fixed name and reuse them on later runs.
import { request, type APIRequestContext } from '@playwright/test';
import { adminApiKey, redmineUrl } from './env';

const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };

const CORE_FIELDS = [
  'assigned_to_id',
  'category_id',
  'fixed_version_id',
  'parent_issue_id',
  'start_date',
  'due_date',
  'estimated_hours',
  'done_ratio',
  'description',
  'priority_id',
];

function authenticityToken(html: string): string {
  const match = /name="authenticity_token" value="([^"]+)"/.exec(html);
  if (!match?.[1]) throw new Error('No authenticity_token on the page');
  return match[1];
}

async function adminSession(): Promise<APIRequestContext> {
  const session = await request.newContext();
  const login = await session.get(`${redmineUrl()}/login`);
  const form = new URLSearchParams({
    authenticity_token: authenticityToken(await login.text()),
    username: 'admin',
    password: 'admin',
  });
  const done = await session.post(`${redmineUrl()}/login`, { data: form.toString(), headers: FORM });
  if (!(await done.text()).includes('@admin')) throw new Error('Admin login failed');
  return session;
}

function trackerForm(token: string, disabled: readonly string[]): URLSearchParams {
  const form = new URLSearchParams({ authenticity_token: token });
  for (const field of CORE_FIELDS) if (!disabled.includes(field)) form.append('tracker[core_fields][]', field);
  form.append('tracker[core_fields][]', '');
  return form;
}

/**
 * The id of the tracker `name` (created with default status New when it does not exist), with every core field
 * enabled except `disabled`. Create it before createProject(): new projects get every tracker. Redmine clears a
 * disabled field whenever an issue is saved: to keep a value in a disabled field, set it while the field is
 * enabled, then disable the field.
 */
export async function ensureTracker(name: string, disabled: readonly string[] = []): Promise<number> {
  const session = await adminSession();
  try {
    const find = async (): Promise<number | undefined> => {
      // JSON requests ignore the session cookie: they need the API key.
      const list = await session.get(`${redmineUrl()}/trackers.json`, { headers: { 'X-Redmine-API-Key': adminApiKey() } });
      const body = (await list.json()) as { trackers: { id: number; name: string }[] };
      return body.trackers.find((tracker) => tracker.name === name)?.id;
    };
    const existing = await find();
    if (existing !== undefined) {
      const page = await session.get(`${redmineUrl()}/trackers/${existing}/edit`);
      const form = trackerForm(authenticityToken(await page.text()), disabled);
      form.append('_method', 'patch');
      const saved = await session.post(`${redmineUrl()}/trackers/${existing}`, { data: form.toString(), headers: FORM });
      if (!saved.ok()) throw new Error(`Tracker "${name}" was not updated: HTTP ${saved.status()}`);
      return existing;
    }
    const page = await session.get(`${redmineUrl()}/trackers/new`);
    const form = trackerForm(authenticityToken(await page.text()), disabled);
    form.append('tracker[name]', name);
    form.append('tracker[default_status_id]', '1');
    await session.post(`${redmineUrl()}/trackers`, { data: form.toString(), headers: FORM });
    const created = await find();
    if (created === undefined) throw new Error(`Tracker "${name}" was not created`);
    return created;
  } finally {
    await session.dispose();
  }
}
