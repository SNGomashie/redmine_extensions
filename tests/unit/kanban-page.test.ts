// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h } from '../../src/lib/dom';
import { kanban } from '../../src/features/kanban/index';
import { kanbanTitle } from '../../src/features/kanban/page';
import { parseRoute, type Route } from '../../src/lib/route';
import { flush, installChromeFake, uninstallChromeFake, type ChromeFake } from './fakes/chrome';
import { fixture, jsonResponse, requestedUrls, routeFetch } from './fakes/redmine';

const SITE = 'http://redmine:3000';
const BOARD = `${SITE}/projects/boards-demo/issues?rb_view=kanban`;

let signedIn = 'alice';
let rolePermissions: string[] = ['view_issues', 'edit_issues'];

/** The board's REST API: user and role answers here, everything else from `respond`. */
function boardApi(respond: (url: URL) => unknown) {
  return routeFetch((url) => {
    if (url.pathname === '/users/current.json') return fixture('current-user');
    if (url.pathname === '/roles/4.json') return { role: { id: 4, name: 'Developer', permissions: rolePermissions } };
    return respond(url);
  });
}

function page(): void {
  const content = h('div', { id: 'content' }, h('table', { class: 'list issues' }));
  const main = h('div', { id: 'main', class: 'collapsiblesidebar' }, h('div', { id: 'sidebar' }, 'side'), content);
  const account = h('div', { id: 'account' }, h('span', { class: 'user-login' }, `@${signedIn}`));
  document.body.replaceChildren(...(signedIn ? [account] : []), main);
  document.title = 'Issues - Boards Demo - Redmine';
}

function boardFixtures(url: URL): unknown {
  if (url.pathname === '/issue_statuses.json') return fixture('issue-statuses');
  if (url.pathname === '/trackers.json') return fixture('trackers');
  if (url.pathname === '/enumerations/issue_priorities.json') return fixture('issue-priorities');
  if (url.pathname === '/projects/boards-demo/memberships.json') return fixture('memberships');
  if (url.pathname === '/projects/boards-demo.json') return fixture('project');
  if (url.pathname === '/projects/boards-demo/versions.json') return fixture('versions');
  return fixture(url.searchParams.get('status_id') === 'open' ? 'issues-open' : 'issues-closed');
}

describe('Kanban board page', () => {
  let chrome: ChromeFake;
  let route: Route;

  beforeEach(() => {
    chrome = installChromeFake();
    route = parseRoute(BOARD, SITE)!;
    signedIn = 'alice';
    rolePermissions = ['view_issues', 'edit_issues'];
    page();
  });
  afterEach(() => {
    uninstallChromeFake();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  const root = (): HTMLElement => document.querySelector<HTMLElement>('#rb-kanban')!;

  it('matches the board route only', () => {
    expect(kanban.id).toBe('kanban');
    expect(kanban.matches(route)).toBe(true);
    expect(kanban.matches(null)).toBe(false);
  });

  it('replaces #content, hides the sidebar, sets the title and shows loading', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
    void kanban.mount({ site: SITE, route, document });
    await flush();
    expect(document.querySelector('#content')).toBeNull();
    expect(document.querySelector('table.issues')).toBeNull();
    expect(root().parentElement!.id).toBe('main');
    expect(document.querySelector('#main')!.classList.contains('nosidebar')).toBe(true);
    expect(document.title).toBe('kanban_tab - Boards Demo - Redmine');
    expect(root().textContent).toBe('kanban_loading');
  });

  it('renders the board with the stored key: statuses, priorities, memberships and issues', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'secret-key', source: 'page', login: 'alice' };
    const open = fixture('issues-open') as { issues: unknown[] };
    const closed = fixture('issues-closed') as { issues: unknown[] };
    const fetchMock = boardApi((url) => {
      if (url.pathname === '/issue_statuses.json') return fixture('issue-statuses');
      if (url.pathname === '/trackers.json') return fixture('trackers');
      if (url.pathname === '/enumerations/issue_priorities.json') return fixture('issue-priorities');
      if (url.pathname === '/projects/boards-demo/memberships.json') return fixture('memberships');
      if (url.pathname === '/projects/boards-demo.json') return fixture('project');
      if (url.pathname === '/projects/boards-demo/versions.json') return fixture('versions');
      return url.searchParams.get('status_id') === 'open' ? open : closed;
    });
    vi.stubGlobal('fetch', fetchMock);
    await kanban.mount({ site: SITE, route, document });
    const expected = new Set([...open.issues, ...closed.issues].map((i) => (i as { id: number }).id)).size;
    expect(root().querySelectorAll('table.rb-kanban .rb-card')).toHaveLength(expected);
    expect(root().querySelectorAll('table.rb-kanban thead th.rb-column')).toHaveLength(6);
    expect(root().querySelector('.rb-loading')).toBeNull();
    const issuesCall = fetchMock.mock.calls.find(([url]) => new URL(url).pathname === '/issues.json')!;
    expect(new URL(issuesCall[0]).searchParams.get('project_id')).toBe('boards-demo');
    for (const [, init] of fetchMock.mock.calls) {
      expect(new Headers(init?.headers).get('X-Redmine-API-Key')).toBe('secret-key');
    }
  });

  it('marks the cards the user may edit, from the current user and the roles (each role read once)', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    const fetchMock = boardApi(boardFixtures);
    vi.stubGlobal('fetch', fetchMock);
    await kanban.mount({ site: SITE, route, document });
    const cards = [...root().querySelectorAll<HTMLElement>('.rb-card')];
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.every((c) => c.dataset['editable'] === 'true')).toBe(true);
    const userCall = requestedUrls(fetchMock).find((url) => url.pathname === '/users/current.json')!;
    expect(userCall.searchParams.get('include')).toBe('memberships');
    expect(requestedUrls(fetchMock).filter((url) => url.pathname.startsWith('/roles/'))).toHaveLength(1);

    rolePermissions = ['view_issues', 'edit_own_issues'];
    page();
    await kanban.mount({ site: SITE, route, document });
    const own = [...root().querySelectorAll<HTMLElement>('.rb-card[data-editable="true"]')];
    const readonly = [...root().querySelectorAll<HTMLElement>('.rb-card.rb-card-readonly')];
    expect(own.length).toBeGreaterThan(0);
    expect(readonly.length).toBeGreaterThan(0);
    // Issue 28 is written by alice (fixture); issues by the admin stay read-only.
    expect(root().querySelector<HTMLElement>('.rb-card[data-issue-id="28"]')!.dataset['editable']).toBe('true');
  });

  it('shows the filter bar and loads issues with the valid filters of the route only', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    route = parseRoute(`${BOARD}&rb_tracker=2&rb_version=999999&rb_assignee=me`, SITE)!;
    const fetchMock = boardApi((url) => {
      if (url.pathname === '/issue_statuses.json') return fixture('issue-statuses');
      if (url.pathname === '/trackers.json') return fixture('trackers');
      if (url.pathname === '/enumerations/issue_priorities.json') return fixture('issue-priorities');
      if (url.pathname === '/projects/boards-demo/memberships.json') return fixture('memberships');
      if (url.pathname === '/projects/boards-demo.json') return fixture('project');
      if (url.pathname === '/projects/boards-demo/versions.json') return fixture('versions');
      return { issues: [], total_count: 0 };
    });
    vi.stubGlobal('fetch', fetchMock);
    await kanban.mount({ site: SITE, route, document });
    const form = root().querySelector('form.rb-filters')!;
    expect(form.nextElementSibling!.matches('p.nodata')).toBe(true);
    expect(form.querySelector<HTMLSelectElement>('select[name="rb_tracker"]')!.value).toBe('2');
    expect(form.querySelector<HTMLSelectElement>('select[name="rb_version"]')!.value).toBe('');
    expect(form.querySelector<HTMLSelectElement>('select[name="rb_assignee"]')!.value).toBe('me');
    expect(form.querySelectorAll('select[name="rb_version"] option')).toHaveLength(4);
    expect(form.querySelector('a.icon-reload')!.getAttribute('href')).toBe(BOARD);
    const issueCalls = requestedUrls(fetchMock).filter((url) => url.pathname === '/issues.json');
    expect(issueCalls).toHaveLength(2);
    for (const url of issueCalls) {
      expect(url.searchParams.get('tracker_id')).toBe('2');
      expect(url.searchParams.get('assigned_to_id')).toBe('me');
      expect(url.searchParams.has('fixed_version_id')).toBe(false);
    }
  });

  it('loads closed issues for the rb_closed window of the route: none, 90 days, or 14 days when invalid', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    const mountWith = async (query: string): Promise<{ closedOn: (string | null)[]; selected: string }> => {
      page();
      route = parseRoute(`${BOARD}${query}`, SITE)!;
      const fetchMock = boardApi(boardFixtures);
      vi.stubGlobal('fetch', fetchMock);
      await kanban.mount({ site: SITE, route, document });
      const closedOn = requestedUrls(fetchMock)
        .filter((url) => url.pathname === '/issues.json')
        .map((url) => url.searchParams.get('closed_on'))
        .sort();
      return { closedOn, selected: root().querySelector<HTMLSelectElement>('select[name="rb_closed"]')!.value };
    };
    const none = await mountWith('&rb_closed=0');
    expect(none).toEqual({ closedOn: [null], selected: '0' });
    expect(root().querySelectorAll('.rb-card')).not.toHaveLength(0);
    expect(await mountWith('&rb_closed=90')).toEqual({ closedOn: ['>t-90', null], selected: '90' });
    expect(await mountWith('&rb_closed=15')).toEqual({ closedOn: ['>t-14', null], selected: '' });
  });

  it('warns without an API key, with a button that asks the background to open the options', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await kanban.mount({ site: SITE, route, document });
    const flash = root().querySelector('.flash.warning')!;
    expect(flash.textContent).toContain('kanban_no_api_key');
    expect(fetchMock).not.toHaveBeenCalled();
    flash.querySelector<HTMLButtonElement>('button')!.click();
    await flush();
    expect(chrome.runtime.sent).toEqual([{ type: 'rb-open-options' }]);
  });

  it('shows an API error as a flash error with the error text', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(jsonResponse({}, 403))));
    await kanban.mount({ site: SITE, route, document });
    const flash = root().querySelector('.flash.error')!;
    expect(flash.textContent).toBe('kanban_load_error:GET /issue_statuses.json: HTTP 403');
  });

  it('does not use a key stored for another user, or any key when nobody is signed in', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'bobs-key', source: 'page', login: 'bob' };
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await kanban.mount({ site: SITE, route, document });
    expect(root().querySelector('.flash.warning')).not.toBeNull();

    signedIn = '';
    page();
    await kanban.mount({ site: SITE, route, document });
    expect(root().querySelector('.flash.warning')).not.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses a pasted key Redmine has not confirmed while someone is signed in', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'pasted', source: 'pasted', login: '' };
    vi.stubGlobal(
      'fetch',
      boardApi((url) =>
        url.pathname === '/issues.json' ? { issues: [], total_count: 0 } : fixture(url.pathname.includes('statuses') ? 'issue-statuses' : url.pathname.includes('priorities') ? 'issue-priorities' : url.pathname.endsWith('versions.json') ? 'versions' : url.pathname.endsWith('demo.json') ? 'project' : url.pathname === '/trackers.json' ? 'trackers' : 'memberships'),
      ),
    );
    await kanban.mount({ site: SITE, route, document });
    expect(root().querySelector('p.nodata')!.textContent).toBe('kanban_no_data');
  });

  it('shows an error when the stored key cannot be read', async () => {
    chrome.storage.local.get = () => Promise.reject(new Error('storage broken'));
    await kanban.mount({ site: SITE, route, document });
    expect(root().querySelector('.flash.error')!.textContent).toBe('kanban_load_error:kanban_unexpected_error');
  });

  it('leaves out the statuses hidden for this project, read from storage.sync', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    chrome.storage.sync.data[`kanban:hidden:${SITE}:boards-demo`] = [4, 77];
    chrome.storage.sync.data[`kanban:hidden:${SITE}:other`] = [1];
    vi.stubGlobal('fetch', boardApi(boardFixtures));
    await kanban.mount({ site: SITE, route, document });
    const columns = [...root().querySelectorAll<HTMLElement>('th.rb-column')].map((th) => th.dataset['statusId']);
    expect(columns).toEqual(['1', '2', '3', '5', '6']);
    expect(root().querySelectorAll('td.rb-cell[data-status-id="4"]')).toHaveLength(0);
    expect(root().querySelector('.rb-card[data-issue-id="28"]')).toBeNull();
    expect(root().querySelector('.rb-card[data-issue-id="27"]')).not.toBeNull();
  });

  it('a "New issue" link opens the issue form of the project in a new tab, for a role with add_issues', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    rolePermissions = ['view_issues', 'add_issues'];
    vi.stubGlobal('fetch', boardApi(boardFixtures));
    await kanban.mount({ site: SITE, route, document });
    const links = [...root().querySelectorAll<HTMLAnchorElement>('div.contextual a')];
    expect(links.map((a) => a.className)).toEqual(['icon icon-add new-issue', 'icon icon-settings']);
    const link = links[0]!;
    expect(link.textContent).toBe('kanban_new_issue');
    expect(link.href).toBe(`${SITE}/projects/boards-demo/issues/new`);
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener');
  });

  it('has no "New issue" link without add_issues', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    rolePermissions = ['view_issues', 'edit_issues'];
    vi.stubGlobal('fetch', boardApi(boardFixtures));
    await kanban.mount({ site: SITE, route, document });
    expect(root().querySelector('div.contextual a.icon-settings')).not.toBeNull();
    expect(root().querySelector('a.new-issue')).toBeNull();
  });

  it('a Settings link in the contextual area hides a status and re-renders the board without a reload', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    const fetchMock = boardApi(boardFixtures);
    vi.stubGlobal('fetch', fetchMock);
    await kanban.mount({ site: SITE, route, document });
    const link = root().querySelector<HTMLAnchorElement>('div.contextual a.icon-settings')!;
    expect(link.textContent).toBe('kanban_settings');
    expect(root().firstElementChild!.matches('div.contextual')).toBe(true);
    link.click();
    const dialog = document.querySelector<HTMLDialogElement>('dialog#rb-kanban-settings')!;
    expect(dialog.open).toBe(true);
    dialog.querySelector<HTMLInputElement>('input[type="checkbox"][value="4"]')!.click();
    dialog.querySelector<HTMLInputElement>('input[type="submit"]')!.click();
    await flush();
    expect(chrome.storage.sync.data[`kanban:hidden:${SITE}:boards-demo`]).toEqual([4]);
    expect(document.querySelector('dialog')).toBeNull();
    expect(root().querySelectorAll('th.rb-column[data-status-id="4"]')).toHaveLength(0);
    expect(root().querySelector('.rb-card[data-issue-id="28"]')).toBeNull();
    expect(root().querySelectorAll('form.rb-filters')).toHaveLength(1);
    expect(root().querySelectorAll('table.rb-kanban')).toHaveLength(1);
    // Nothing is written to Redmine.
    for (const [, init] of fetchMock.mock.calls) expect(init?.method ?? 'GET').toBe('GET');

    // Showing it again brings the column back, with the dialog reflecting the saved state.
    root().querySelector<HTMLAnchorElement>('div.contextual a.icon-settings')!.click();
    const again = document.querySelector<HTMLDialogElement>('dialog#rb-kanban-settings')!;
    const feedback = again.querySelector<HTMLInputElement>('input[type="checkbox"][value="4"]')!;
    expect(feedback.checked).toBe(false);
    feedback.click();
    again.querySelector<HTMLInputElement>('input[type="submit"]')!.click();
    await flush();
    expect(chrome.storage.sync.data).toEqual({});
    expect(root().querySelectorAll('th.rb-column[data-status-id="4"]')).toHaveLength(1);
    expect(root().querySelector('.rb-card[data-issue-id="28"]')).not.toBeNull();
  });

  it('builds the columns in the order stored for this project, hidden statuses still left out', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    chrome.storage.sync.data[`kanban:order:${SITE}:boards-demo`] = [3, 1, 77, 2];
    chrome.storage.sync.data[`kanban:order:${SITE}:other`] = [6, 5];
    chrome.storage.sync.data[`kanban:hidden:${SITE}:boards-demo`] = [5];
    vi.stubGlobal('fetch', boardApi(boardFixtures));
    await kanban.mount({ site: SITE, route, document });
    const columns = [...root().querySelectorAll<HTMLElement>('th.rb-column')].map((th) => th.dataset['statusId']);
    expect(columns).toEqual(['3', '1', '2', '4', '6']);
    const firstRow = root().querySelector('tbody tr')!;
    expect([...firstRow.querySelectorAll<HTMLElement>('td.rb-cell')].map((td) => td.dataset['statusId'])).toEqual(columns);
  });

  it('Settings saves a new column order with the hidden statuses and re-renders; Redmine order removes it', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    vi.stubGlobal('fetch', boardApi(boardFixtures));
    await kanban.mount({ site: SITE, route, document });
    const columns = () => [...root().querySelectorAll<HTMLElement>('th.rb-column')].map((th) => th.dataset['statusId']);
    const openDialog = () => {
      root().querySelector<HTMLAnchorElement>('div.contextual a.icon-settings')!.click();
      return document.querySelector<HTMLDialogElement>('dialog#rb-kanban-settings')!;
    };
    let dialog = openDialog();
    dialog.querySelector<HTMLButtonElement>('[data-status-id="3"] button.rb-settings-up')!.click();
    dialog.querySelector<HTMLInputElement>('input[type="checkbox"][value="6"]')!.click();
    dialog.querySelector<HTMLInputElement>('input[type="submit"]')!.click();
    await flush();
    expect(chrome.storage.sync.data).toEqual({
      [`kanban:order:${SITE}:boards-demo`]: [1, 3, 2, 4, 5, 6],
      [`kanban:hidden:${SITE}:boards-demo`]: [6],
    });
    expect(columns()).toEqual(['1', '3', '2', '4', '5']);

    // The dialog opens in the saved order; Redmine order + Save removes the key.
    dialog = openDialog();
    const rowIds = [...dialog.querySelectorAll<HTMLElement>('.rb-settings-status')].map((row) => row.dataset['statusId']);
    expect(rowIds).toEqual(['1', '3', '2', '4', '5', '6']);
    dialog.querySelector<HTMLButtonElement>('button.rb-settings-reset')!.click();
    dialog.querySelector<HTMLInputElement>('input[type="submit"]')!.click();
    await flush();
    expect(chrome.storage.sync.data).toEqual({ [`kanban:hidden:${SITE}:boards-demo`]: [6] });
    expect(columns()).toEqual(['1', '2', '3', '4', '5']);
  });

  it('Cancel and Escape discard a moved order and unticked status: the dialog reopens with the saved settings', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    vi.stubGlobal('fetch', boardApi(boardFixtures));
    await kanban.mount({ site: SITE, route, document });
    const openDialog = () => {
      root().querySelector<HTMLAnchorElement>('div.contextual a.icon-settings')!.click();
      return document.querySelector<HTMLDialogElement>('dialog#rb-kanban-settings')!;
    };
    const rowIds = (dialog: HTMLElement) =>
      [...dialog.querySelectorAll<HTMLElement>('.rb-settings-status')].map((row) => row.dataset['statusId']);
    for (const dismiss of [
      (dialog: HTMLDialogElement) => dialog.querySelector<HTMLButtonElement>('button.rb-settings-cancel')!.click(),
      // What the browser does on Escape: a cancelable `cancel` event, then close.
      (dialog: HTMLDialogElement) => {
        if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
      },
    ]) {
      const dialog = openDialog();
      dialog.querySelector<HTMLButtonElement>('[data-status-id="1"] button.rb-settings-down')!.click();
      dialog.querySelector<HTMLInputElement>('input[type="checkbox"][value="4"]')!.click();
      dismiss(dialog);
      await flush();
      expect(document.querySelector('dialog')).toBeNull();
      const again = openDialog();
      expect(rowIds(again)).toEqual(['1', '2', '3', '4', '5', '6']);
      expect(again.querySelector<HTMLInputElement>('input[type="checkbox"][value="4"]')!.checked).toBe(true);
      again.querySelector<HTMLButtonElement>('button.rb-settings-cancel')!.click();
    }
    expect(chrome.storage.sync.data).toEqual({});
  });

  it('keeps the old settings everywhere when storing them fails after the board re-rendered', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    vi.stubGlobal('fetch', boardApi(boardFixtures));
    await kanban.mount({ site: SITE, route, document });
    const columns = () => [...root().querySelectorAll<HTMLElement>('th.rb-column')].map((th) => th.dataset['statusId']);
    const sync = chrome.storage.sync;
    const set = sync.set.bind(sync);
    sync.set = (items: Record<string, unknown>) =>
      Object.keys(items).some((key) => key.startsWith('kanban:order:')) ? Promise.reject(new Error('quota')) : set(items);
    root().querySelector<HTMLAnchorElement>('div.contextual a.icon-settings')!.click();
    const dialog = document.querySelector<HTMLDialogElement>('dialog#rb-kanban-settings')!;
    dialog.querySelector<HTMLButtonElement>('[data-status-id="3"] button.rb-settings-up')!.click();
    dialog.querySelector<HTMLInputElement>('input[type="checkbox"][value="6"]')!.click();
    dialog.querySelector<HTMLInputElement>('input[type="submit"]')!.click();
    await flush();
    await flush();
    expect(dialog.isConnected).toBe(true);
    expect(dialog.querySelector<HTMLElement>('.rb-settings-error')!.hidden).toBe(false);
    // Not half saved: the hidden statuses are not stored without the order.
    expect(sync.data).toEqual({});
    expect(columns()).toEqual(['1', '2', '3', '4', '5', '6']);
    dialog.querySelector<HTMLButtonElement>('button.rb-settings-cancel')!.click();
    root().querySelector<HTMLAnchorElement>('div.contextual a.icon-settings')!.click();
    const again = document.querySelector<HTMLDialogElement>('dialog#rb-kanban-settings')!;
    expect([...again.querySelectorAll<HTMLElement>('.rb-settings-status')].map((row) => row.dataset['statusId'])).toEqual(
      ['1', '2', '3', '4', '5', '6'],
    );
    expect(again.querySelector<HTMLInputElement>('input[type="checkbox"][value="6"]')!.checked).toBe(true);
  });

  it('keeps the old setting when the board cannot reload after Save', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    let issuesDown = false;
    vi.stubGlobal(
      'fetch',
      boardApi((url) => (issuesDown && url.pathname === '/issues.json' ? new Response('', { status: 500 }) : boardFixtures(url))),
    );
    await kanban.mount({ site: SITE, route, document });
    root().querySelector<HTMLAnchorElement>('div.contextual a.icon-settings')!.click();
    const dialog = document.querySelector<HTMLDialogElement>('dialog#rb-kanban-settings')!;
    dialog.querySelector<HTMLInputElement>('input[type="checkbox"][value="4"]')!.click();
    dialog.querySelector<HTMLButtonElement>('[data-status-id="2"] button.rb-settings-up')!.click();
    issuesDown = true;
    dialog.querySelector<HTMLInputElement>('input[type="submit"]')!.click();
    await flush();
    expect(dialog.isConnected).toBe(true);
    expect(dialog.querySelector<HTMLElement>('.rb-settings-error')!.hidden).toBe(false);
    expect(chrome.storage.sync.data).toEqual({});
    expect([...root().querySelectorAll<HTMLElement>('th.rb-column')].map((th) => th.dataset['statusId'])).toEqual(
      ['1', '2', '3', '4', '5', '6'],
    );
    // The unsaved order is not kept either: Cancel, reopen, the rows are in the board order again.
    dialog.querySelector<HTMLButtonElement>('button.rb-settings-cancel')!.click();
    root().querySelector<HTMLAnchorElement>('div.contextual a.icon-settings')!.click();
    const again = document.querySelector<HTMLDialogElement>('dialog#rb-kanban-settings')!;
    expect([...again.querySelectorAll<HTMLElement>('.rb-settings-status')].map((row) => row.dataset['statusId'])).toEqual(
      ['1', '2', '3', '4', '5', '6'],
    );
    expect(again.querySelector<HTMLInputElement>('input[type="checkbox"][value="4"]')!.checked).toBe(true);
    issuesDown = false;
    again.querySelector<HTMLInputElement>('input[type="submit"]')!.click();
    await flush();
    expect([...root().querySelectorAll<HTMLElement>('th.rb-column')].map((th) => th.dataset['statusId'])).toEqual(
      ['1', '2', '3', '4', '5', '6'],
    );
    expect(root().querySelectorAll('th.rb-column[data-status-id="4"]')).toHaveLength(1);
  });

  it('uses the project default closed window without rb_closed, and rb_closed over it', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    chrome.storage.sync.data[`kanban:closed:${SITE}:boards-demo`] = 90;
    const mountWith = async (query: string) => {
      page();
      route = parseRoute(`${BOARD}${query}`, SITE)!;
      const fetchMock = boardApi(boardFixtures);
      vi.stubGlobal('fetch', fetchMock);
      await kanban.mount({ site: SITE, route, document });
      const closedOn = requestedUrls(fetchMock)
        .filter((url) => url.pathname === '/issues.json')
        .map((url) => url.searchParams.get('closed_on'))
        .sort();
      const select = root().querySelector<HTMLSelectElement>('select[name="rb_closed"]')!;
      return { closedOn, selected: select.value, first: select.options[0]!.textContent };
    };
    expect(await mountWith('')).toEqual({ closedOn: ['>t-90', null], selected: '', first: 'kanban_filter_closed_default:90' });
    expect(await mountWith('&rb_closed=0')).toEqual({ closedOn: [null], selected: '0', first: 'kanban_filter_closed_default:90' });
    expect(await mountWith('&rb_closed=7')).toEqual({ closedOn: ['>t-7', null], selected: '7', first: 'kanban_filter_closed_default:90' });
    chrome.storage.sync.data[`kanban:closed:${SITE}:boards-demo`] = 0;
    expect(await mountWith('')).toEqual({ closedOn: [null], selected: '', first: 'kanban_filter_closed_default_none' });
  });

  it('Settings saves the closed default, reloads the issues and relabels the filter; 14 days removes the key', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    const fetchMock = boardApi(boardFixtures);
    vi.stubGlobal('fetch', fetchMock);
    await kanban.mount({ site: SITE, route, document });
    const closedRequests = () =>
      requestedUrls(fetchMock).filter((url) => url.pathname === '/issues.json' && url.searchParams.get('status_id') === 'closed');
    const firstOption = () => root().querySelector<HTMLSelectElement>('select[name="rb_closed"]')!.options[0]!.textContent;
    const saveClosed = async (value: string) => {
      root().querySelector<HTMLAnchorElement>('div.contextual a.icon-settings')!.click();
      const dialog = document.querySelector<HTMLDialogElement>('dialog#rb-kanban-settings')!;
      const select = dialog.querySelector<HTMLSelectElement>('select#rb-settings-closed')!;
      const shown = select.value;
      select.value = value;
      dialog.querySelector<HTMLInputElement>('input[type="submit"]')!.click();
      await flush();
      expect(dialog.isConnected).toBe(false);
      return shown;
    };
    expect(closedRequests().map((url) => url.searchParams.get('closed_on'))).toEqual(['>t-14']);
    const cards = root().querySelectorAll('.rb-card').length;

    expect(await saveClosed('0')).toBe('14');
    expect(chrome.storage.sync.data).toEqual({ [`kanban:closed:${SITE}:boards-demo`]: 0 });
    expect(closedRequests()).toHaveLength(1);
    expect(root().querySelectorAll('.rb-card').length).toBeLessThan(cards);
    expect(firstOption()).toBe('kanban_filter_closed_default_none');

    expect(await saveClosed('365')).toBe('0');
    expect(chrome.storage.sync.data).toEqual({ [`kanban:closed:${SITE}:boards-demo`]: 365 });
    expect(closedRequests().map((url) => url.searchParams.get('closed_on'))).toEqual(['>t-14', '>t-365']);
    expect(root().querySelectorAll('.rb-card')).toHaveLength(cards);
    expect(firstOption()).toBe('kanban_filter_closed_default:365');

    expect(await saveClosed('14')).toBe('365');
    expect(chrome.storage.sync.data).toEqual({});
    expect(firstOption()).toBe('kanban_filter_closed_default:14');
  });

  it('Settings saves the closed default while rb_closed in the URL still sets the board window', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    route = parseRoute(`${BOARD}&rb_closed=30`, SITE)!;
    const fetchMock = boardApi(boardFixtures);
    vi.stubGlobal('fetch', fetchMock);
    await kanban.mount({ site: SITE, route, document });
    root().querySelector<HTMLAnchorElement>('div.contextual a.icon-settings')!.click();
    const dialog = document.querySelector<HTMLDialogElement>('dialog#rb-kanban-settings')!;
    dialog.querySelector<HTMLSelectElement>('select#rb-settings-closed')!.value = '0';
    dialog.querySelector<HTMLInputElement>('input[type="submit"]')!.click();
    await flush();
    expect(chrome.storage.sync.data).toEqual({ [`kanban:closed:${SITE}:boards-demo`]: 0 });
    const closedOn = requestedUrls(fetchMock)
      .filter((url) => url.pathname === '/issues.json' && url.searchParams.get('status_id') === 'closed')
      .map((url) => url.searchParams.get('closed_on'));
    expect(closedOn).toEqual(['>t-30', '>t-30']);
    const select = root().querySelector<HTMLSelectElement>('select[name="rb_closed"]')!;
    expect([select.value, select.options[0]!.textContent]).toEqual(['30', 'kanban_filter_closed_default_none']);
  });

  it('puts the closed default back with the other settings when storing fails', async () => {
    chrome.storage.local.data[`apiKey:${SITE}`] = { key: 'k', source: 'page', login: 'alice' };
    chrome.storage.sync.data[`kanban:closed:${SITE}:boards-demo`] = 30;
    vi.stubGlobal('fetch', boardApi(boardFixtures));
    await kanban.mount({ site: SITE, route, document });
    const sync = chrome.storage.sync;
    const set = sync.set.bind(sync);
    const closedWrites: unknown[] = [];
    sync.set = (items: Record<string, unknown>) => {
      const closedKey = `kanban:closed:${SITE}:boards-demo`;
      if (closedKey in items) closedWrites.push(items[closedKey]);
      return Object.keys(items).some((key) => key.startsWith('kanban:order:')) ? Promise.reject(new Error('quota')) : set(items);
    };
    root().querySelector<HTMLAnchorElement>('div.contextual a.icon-settings')!.click();
    const dialog = document.querySelector<HTMLDialogElement>('dialog#rb-kanban-settings')!;
    dialog.querySelector<HTMLButtonElement>('[data-status-id="3"] button.rb-settings-up')!.click();
    dialog.querySelector<HTMLSelectElement>('select#rb-settings-closed')!.value = '90';
    dialog.querySelector<HTMLInputElement>('input[type="submit"]')!.click();
    await flush();
    await flush();
    expect(dialog.querySelector<HTMLElement>('.rb-settings-error')!.hidden).toBe(false);
    // Written, then put back.
    expect(closedWrites).toEqual([90, 30]);
    expect(sync.data).toEqual({ [`kanban:closed:${SITE}:boards-demo`]: 30 });
    expect(root().querySelector<HTMLSelectElement>('select[name="rb_closed"]')!.options[0]!.textContent).toBe(
      'kanban_filter_closed_default:30',
    );
    dialog.querySelector<HTMLButtonElement>('button.rb-settings-cancel')!.click();
    root().querySelector<HTMLAnchorElement>('div.contextual a.icon-settings')!.click();
    const again = document.querySelector<HTMLDialogElement>('dialog#rb-kanban-settings')!;
    expect(again.querySelector<HTMLSelectElement>('select#rb-settings-closed')!.value).toBe('30');
  });

  it('builds the title from Redmine\'s', () => {
    expect(kanbanTitle('Issues - Demo - Redmine', 'Kanban')).toBe('Kanban - Demo - Redmine');
    expect(kanbanTitle('Redmine', 'Kanban')).toBe('Kanban - Redmine');
    expect(kanbanTitle('', 'Kanban')).toBe('Kanban');
  });
});
