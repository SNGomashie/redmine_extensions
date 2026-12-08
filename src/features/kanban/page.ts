// The board page: replaces Redmine's issue list (`#content`) with `#rb-kanban` and loads the board.
import { readApiKey, type StoredApiKey } from '../../lib/api-key';
import { runtime } from '../../lib/browser';
import { h } from '../../lib/dom';
import { t } from '../../lib/i18n';
import { loggedInLogin } from '../../lib/redmine/api-key-page';
import { createClient, RedmineError } from '../../lib/redmine/client';
import {
  fetchCurrentUser,
  fetchIssuePriorities,
  fetchIssueStatuses,
  fetchMemberships,
  fetchProject,
  fetchRole,
  fetchTrackers,
  fetchVersions,
  type CurrentUser,
  type Principal,
} from '../../lib/redmine/endpoints';
import type { RedmineClient } from '../../lib/redmine/client';
import type { FeatureContext } from '../types';
import { buildBoard, type Board, type Card } from './board';
import { attachDrag } from './drag';
import { effectiveClosedWindow, readClosedDefault, writeClosedDefault } from './closed-default';
import { renderFilterBar, showClosedDefault } from './filter-bar';
import { readHiddenStatusIds, writeHiddenStatusIds } from './hidden-statuses';
import { spriteIcon } from './icon';
import { filterOptions, parseFilters, toBoardFilters } from './filters';
import { loadBoardIssues } from './load';
import { moveSaver } from './moves';
import { attachPopup, currentCard, refreshModel } from './popup';
import { canAddIssues, canEditIssue, roleIdsFor, type EditContext } from './permissions';
import { renderBoard } from './render';
import { saveMove } from './save';
import { openSettingsDialog } from './settings';
import { readStatusOrder, writeStatusOrder } from './status-order';

export const OPEN_OPTIONS_MESSAGE = 'rb-open-options';

/** Redmine's title is `<page> - <project> - <app>`: the first part becomes `label`. */
export function kanbanTitle(title: string, label: string): string {
  if (title === '') return label;
  const rest = title.split(' - ').slice(1);
  return [label, ...(rest.length ? rest : [title])].join(' - ');
}

function openOptions(): void {
  runtime.sendMessage({ type: OPEN_OPTIONS_MESSAGE }).catch(() => {
    // The background is gone (extension reloaded): nothing to do on this page.
  });
}

/**
 * The stored key, when it may act for the user signed in on this page: a key of that login, or a pasted key
 * Redmine has not confirmed yet. Nobody signed in: no key (never act as a previous user).
 */
function usableKey(key: StoredApiKey | null, doc: Document): StoredApiKey | null {
  const login = loggedInLogin(doc);
  if (!key || !login) return null;
  return key.login === login || (key.source === 'pasted' && key.login === '') ? key : null;
}

function showNoKey(root: HTMLElement): void {
  root.replaceChildren(
    h(
      'div',
      { class: 'flash warning' },
      t('kanban_no_api_key'),
      ' ',
      h('button', { type: 'button', class: 'rb-open-options', onclick: openOptions }, t('kanban_open_options')),
    ),
  );
}

/** The user and the permissions of their roles in `projectIds` (each role read once). */
async function editContext(client: RedmineClient, user: CurrentUser, projectIds: Iterable<number>): Promise<EditContext> {
  const roleIds = user.admin ? [] : roleIdsFor(user, projectIds);
  const roles = await Promise.all(roleIds.map((id) => fetchRole(client, id)));
  return { user, roles: new Map(roles.map((role) => [role.id, role.permissions])) };
}

function cardModels(board: Board): Map<number, Card> {
  const models = new Map<number, Card>();
  for (const cards of board.cells.values()) for (const card of cards) models.set(card.id, card);
  return models;
}

/** `YYYY-MM-DD` in the browser's time zone. */
export function localDate(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export async function mountBoardPage({ site, route, document }: FeatureContext): Promise<void> {
  const content = document.getElementById('content');
  if (!route || !content) return;
  const root = h('div', { id: 'rb-kanban' }, h('p', { class: 'rb-loading' }, t('kanban_loading')));
  content.replaceWith(root);
  document.getElementById('main')?.classList.add('nosidebar');
  document.title = kanbanTitle(document.title, t('kanban_tab'));

  try {
    const key = usableKey(await readApiKey(site), document);
    if (!key) {
      showNoKey(root);
      return;
    }
    const client = createClient({ baseUrl: site, apiKey: key.key });
    const [statuses, priorities, memberships, project, versions, user, trackers] = await Promise.all([
      fetchIssueStatuses(client),
      fetchIssuePriorities(client),
      fetchMemberships(client, route.projectId),
      fetchProject(client, route.projectId),
      fetchVersions(client, route.projectId),
      fetchCurrentUser(client),
      fetchTrackers(client),
    ]);
    // Filter values are checked against the project's lists before they reach the issue query.
    const options = filterOptions({ trackers: project.trackers, versions, memberships, meLabel: t('kanban_filter_me') });
    const values = parseFilters(route.params, options);
    const filters = toBoardFilters(values);
    const statusIds = statuses.map((status) => status.id);
    let [hiddenStatusIds, statusOrder, closedDays] = await Promise.all([
      readHiddenStatusIds(site, project.identifier, statusIds),
      readStatusOrder(site, project.identifier, statuses),
      readClosedDefault(site, project.identifier),
    ]);
    const navigate = (url: string): void => document.location.assign(url);
    const filterBar = renderFilterBar({
      options,
      values,
      closedDefault: closedDays,
      baseUrl: site,
      projectId: route.projectId,
      navigate,
    });
    // Read by the popup and the save wrapper; rebuilt with the board.
    const models = new Map<number, Card>();
    let lanes: Principal[] = [];
    let boardElement: HTMLElement | null = null;
    // The roles of the last load: the board's project and the projects of its issues.
    let access: EditContext = { user, roles: new Map() };

    /** Loads the issues and (re)builds the board below the filter bar. */
    const showBoard = async (): Promise<void> => {
      const days = effectiveClosedWindow(values, closedDays);
      const issues = await loadBoardIssues(client, route.projectId, filters, days);
      const board = buildBoard({ statuses, priorities, memberships, issues, hiddenStatusIds, statusOrder });
      access = await editContext(client, user, [project.id, ...issues.map((issue) => issue.projectId)]);
      const element = renderBoard(board, { baseUrl: site, priorities, canEdit: (card) => canEditIssue(access, card) });
      models.clear();
      for (const [id, card] of cardModels(board)) models.set(id, card);
      lanes = board.lanes.flatMap((lane) => (lane.assignee ? [lane.assignee] : []));
      if (boardElement) boardElement.replaceWith(element);
      else filterBar.after(element);
      boardElement = element;
    };

    const openSettings = (event: Event): void => {
      event.preventDefault();
      openSettingsDialog(document, {
        statuses,
        statusOrder,
        hiddenStatusIds,
        closedDays,
        onSave: async (settings) => {
          // Rebuilt from Redmine once the drops being saved have their answer, else a card shows its old place.
          await onMove.idle();
          const previous = { hiddenStatusIds, statusOrder, closedDays };
          const store = (saved: typeof previous): Promise<unknown> =>
            Promise.all([
              writeHiddenStatusIds(site, project.identifier, saved.hiddenStatusIds),
              writeStatusOrder(site, project.identifier, saved.statusOrder, statuses),
              writeClosedDefault(site, project.identifier, saved.closedDays),
            ]);
          const use = (settings: typeof previous): void => {
            ({ hiddenStatusIds, statusOrder, closedDays } = settings);
            showClosedDefault(filterBar, closedDays);
          };
          use(settings);
          popup.hide();
          try {
            await showBoard();
          } catch (error) {
            use(previous);
            throw error;
          }
          // Stored once the board shows it: a failed reload leaves the old settings in place.
          try {
            await store(settings);
          } catch (error) {
            // Several keys: some may be written, others not. Put all back, and the board with them.
            use(previous);
            await store(previous).catch(() => undefined);
            await showBoard().catch(() => undefined);
            throw error;
          }
        },
      });
    };
    root.replaceChildren(filterBar);
    await showBoard();
    // The popup shows what Redmine has after a save (it may derive % done from the new status).
    const save = async (move: Parameters<typeof saveMove>[1]): ReturnType<typeof saveMove> => {
      const result = await saveMove(client, move);
      const model = models.get(move.issueId);
      if ('issue' in result && model) models.set(move.issueId, refreshModel(model, result.issue));
      return result;
    };
    const onMove = moveSaver({ root, save, reloadUrl: document.location.href });
    const fields = new Map(
      trackers.flatMap((tracker) =>
        tracker.enabledStandardFields ? [[tracker.id, new Set(tracker.enabledStandardFields)] as const] : [],
      ),
    );
    const popup = attachPopup(root, {
      model: (el) => {
        const model = models.get(Number(el.dataset['issueId']));
        const cell = el.closest<HTMLElement>('td.rb-cell');
        if (!model || !cell) return undefined;
        const place = {
          statusId: cell.dataset['statusId'],
          assigneeId: cell.dataset['assigneeId'],
          updatedOn: el.dataset['updatedOn'],
        };
        return currentCard(model, place, statuses, lanes);
      },
      enabledFields: (trackerId) => fields.get(trackerId) ?? null,
      today: () => localDate(new Date()),
    });
    attachDrag(root, {
      onMove: (card, from, to) => {
        void onMove(card, from, to);
      },
      onStart: () => popup.hide({ untilLeave: true }),
    });
    const settingsIcon = spriteIcon('settings');
    const settingsLabel = t('kanban_settings');
    // Redmine's own "New issue" link, in a new tab so the board stays open. A hint from roles, as for dragging.
    const adding = project.trackers.length > 0 && canAddIssues(access, project.id);
    const addIcon = spriteIcon('add');
    const newIssue = adding
      ? h(
          'a',
          {
            class: 'icon icon-add new-issue',
            href: `${site.replace(/\/+$/, '')}/projects/${encodeURIComponent(project.identifier)}/issues/new`,
            target: '_blank',
            rel: 'noopener',
          },
          addIcon,
          addIcon ? h('span', { class: 'icon-label' }, t('kanban_new_issue')) : t('kanban_new_issue'),
        )
      : null;
    // Added once the board works: Save re-renders it with the popup and drag engine in place.
    root.prepend(
      h(
        'div',
        { class: 'contextual' },
        ...(newIssue ? [newIssue] : []),
        h(
          'a',
          { class: 'icon icon-settings', href: '#', role: 'button', onclick: openSettings },
          settingsIcon,
          settingsIcon ? h('span', { class: 'icon-label' }, settingsLabel) : settingsLabel,
        ),
      ),
    );
  } catch (error) {
    const text = error instanceof RedmineError ? error.message : t('kanban_unexpected_error');
    root.replaceChildren(h('div', { class: 'flash error' }, t('kanban_load_error', text)));
  }
}
