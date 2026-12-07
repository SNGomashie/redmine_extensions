// Board DOM: `table.rb-kanban` (columns = statuses, rows = assignee lanes, cells = cards). Built with h() only:
// Redmine data always ends up as text nodes.
import { h } from '../../lib/dom';
import { t } from '../../lib/i18n';
import type { IssuePriority, Principal } from '../../lib/redmine/endpoints';
import { cardsAt, type Board, type Card, type Lane } from './board';

export interface RenderOptions {
  /** Configured site base URL (may carry a sub-path). */
  baseUrl: string;
  /** In API order: lowest priority first. */
  priorities: readonly IssuePriority[];
  /** Whether the user may move this card (a hint from roles; Redmine has the last word). */
  canEdit: (card: Card) => boolean;
}

/**
 * Redmine's `IssuePriority#position_name` for the active priorities: `default` (the default one, or the middle one
 * without a default), `lowest` / `lowN` below it, `highest` / `highN` above it. Themes color `priority-<name>`.
 */
export function priorityPositionNames(priorities: readonly IssuePriority[]): Map<number, string> {
  // Position = index in the full list (API order). The default counts even when inactive, as in Redmine.
  const active = priorities.map((p, position) => ({ p, position })).filter(({ p }) => p.active);
  const names = new Map<number, string>();
  if (active.length === 0) return names;
  const found = priorities.findIndex((p) => p.isDefault);
  const baseline = found >= 0 ? found : (active[Math.floor((active.length - 1) / 2)]?.position ?? 0);
  active.forEach(({ p, position }, index) => {
    let name: string;
    if (position === baseline) name = 'default';
    else if (position < baseline) name = index === 0 ? 'lowest' : `low${index + 1}`;
    else name = index === active.length - 1 ? 'highest' : `high${active.length - index}`;
    names.set(p.id, name);
  });
  return names;
}

/** First letters of the first and last words, upper case: "Alice Demo" → "AD". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0];
  if (!first) return '';
  const last = words.length > 1 ? words[words.length - 1] : undefined;
  return [first, last]
    .map((word) => (word ? ([...word][0] ?? '') : ''))
    .join('')
    .toUpperCase();
}

const AVATAR_COLORS = 8;

function avatar(assignee: Principal | null): HTMLElement {
  if (!assignee) {
    return h('span', { class: 'rb-avatar rb-avatar-unassigned', title: t('kanban_unassigned') });
  }
  const color = `rb-avatar-c${Math.abs(assignee.id) % AVATAR_COLORS}`;
  return h('span', { class: `rb-avatar ${color}`, title: assignee.name, 'aria-hidden': 'true' }, initials(assignee.name));
}

function laneHeader(lane: Lane): HTMLElement {
  const name = lane.assignee ? lane.assignee.name : t('kanban_unassigned');
  return h('th', { class: 'rb-lane', title: name }, avatar(lane.assignee), h('span', { class: 'hidden-for-sighted' }, name));
}

function card(item: Card, options: RenderOptions, positions: ReadonlyMap<number, string>): HTMLElement {
  const position = positions.get(item.priority.id);
  const editable = options.canEdit(item);
  const classes = [
    'rb-card',
    `priority-${item.priority.id}`,
    position ? `priority-${position}` : '',
    editable ? '' : 'rb-card-readonly',
  ];
  const href = `${options.baseUrl.replace(/\/+$/, '')}/issues/${item.id}`;
  return h(
    'div',
    {
      class: classes.filter(Boolean).join(' '),
      'data-issue-id': item.id,
      // Drag hooks: the rank sorts a dropped card into its cell; updated_on detects a change before a save.
      'data-priority-rank': item.priority.rank,
      'data-editable': editable ? 'true' : 'false',
      'data-updated-on': item.updatedOn,
    },
    h(
      'div',
      { class: 'rb-card-header' },
      h('span', { class: 'rb-card-id' }, `#${item.id}`),
      ' ',
      h('span', { class: 'rb-card-tracker' }, item.tracker.name),
    ),
    h('div', { class: 'rb-card-subject' }, h('a', { href }, item.subject)),
    h('div', { class: 'rb-card-priority' }, item.priority.name),
  );
}

/** The board table, or Redmine's "No data to display" paragraph when the board has no card. */
export function renderBoard(board: Board, options: RenderOptions): HTMLElement {
  if (board.columns.every((column) => column.count === 0)) {
    return h('p', { class: 'nodata' }, t('kanban_no_data'));
  }
  const positions = priorityPositionNames(options.priorities);
  const head = h(
    'tr',
    {},
    h('th', { class: 'rb-corner' }),
    ...board.columns.map((column) =>
      h(
        'th',
        { class: 'rb-column', 'data-status-id': column.status.id },
        h('span', { class: 'rb-status-name' }, column.status.name),
        ' ',
        h('span', { class: 'badge badge-count rb-count' }, String(column.count)),
      ),
    ),
  );
  const rows = board.lanes.map((lane) => {
    const assigneeId = lane.assignee ? String(lane.assignee.id) : '';
    return h(
      'tr',
      { class: 'rb-row', 'data-assignee-id': assigneeId },
      laneHeader(lane),
      ...board.columns.map((column) =>
        h(
          'td',
          { class: 'rb-cell', 'data-status-id': column.status.id, 'data-assignee-id': assigneeId },
          ...cardsAt(board, lane.key, column.status.id).map((item) => card(item, options, positions)),
        ),
      ),
    );
  });
  return h(
    'div',
    { class: 'autoscroll rb-kanban-scroll' },
    h('table', { class: 'list rb-kanban' }, h('thead', {}, head), h('tbody', {}, ...rows)),
  );
}
