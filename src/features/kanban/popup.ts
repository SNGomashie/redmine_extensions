// Card details popup: one shared `#rb-card-popup` tooltip with an issue's details. The mouse shows it after resting
// on a card; a touch tap on a card (outside its subject link) toggles it; a tap on a lane avatar shows the assignee
// name. Never during a drag. Built with h() only: Redmine data always ends up as text nodes.
import { h } from '../../lib/dom';
import { t } from '../../lib/i18n';
import type { Issue, IssueStatus, Principal } from '../../lib/redmine/endpoints';
import type { Box } from './drag';
import type { Card } from './board';

export const POPUP_ID = 'rb-card-popup';
const EXCERPT_MAX = 300;
const HOVER_DELAY_MS = 400;
/** Space between the popup and its card, and between the popup and the viewport edges. */
const GAP = 8;

/** Plain text, whitespace collapsed, at most `max` characters (code points) plus "…". */
export function excerpt(text: string, max = EXCERPT_MAX): string {
  const plain = text.replace(/\s+/g, ' ').trim();
  const chars = [...plain];
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : plain;
}

/** Popup rows in display order. Tracker fields carry Redmine's `enabled_standard_fields` names. */
export type PopupField =
  | 'description'
  | 'assigned_to_id'
  | 'author'
  | 'start_date'
  | 'due_date'
  | 'done_ratio'
  | 'updated'
  | 'fixed_version_id'
  | 'category_id'
  | 'estimated_hours'
  | 'spent_hours';

export interface PopupRow {
  field: PopupField;
  value: string;
  /** Due date only: past and the issue is open. */
  overdue?: boolean;
}

/** Fields a tracker can switch off; the others are always shown when filled. */
const TRACKER_FIELDS: ReadonlySet<PopupField> = new Set([
  'description',
  'assigned_to_id',
  'start_date',
  'due_date',
  'done_ratio',
  'estimated_hours',
  'fixed_version_id',
  'category_id',
]);

/**
 * The rows for `card`. `enabled`: the tracker's enabled standard fields, `null` when unknown (all shown).
 * `today`: `YYYY-MM-DD`, for the overdue mark.
 */
export function popupRows(card: Card, enabled: ReadonlySet<string> | null, today: string): PopupRow[] {
  const candidates: (PopupRow | null)[] = [
    { field: 'description', value: excerpt(card.description) },
    { field: 'assigned_to_id', value: card.assignee?.name ?? '' },
    { field: 'author', value: card.author.name },
    { field: 'start_date', value: card.startDate ?? '' },
    card.dueDate
      ? { field: 'due_date', value: card.dueDate, overdue: !card.isClosed && card.dueDate < today }
      : null,
    { field: 'done_ratio', value: String(card.doneRatio) },
    { field: 'updated', value: card.updatedOn },
    { field: 'fixed_version_id', value: card.version?.name ?? '' },
    { field: 'category_id', value: card.category?.name ?? '' },
    { field: 'estimated_hours', value: card.estimatedHours === undefined ? '' : String(card.estimatedHours) },
    { field: 'spent_hours', value: card.spentHours === undefined ? '' : String(card.spentHours) },
  ];
  return candidates.filter(
    (row): row is PopupRow =>
      row !== null && row.value !== '' && (enabled === null || !TRACKER_FIELDS.has(row.field) || enabled.has(row.field)),
  );
}

export interface CardPlace {
  /** `data-status-id` of the card's cell. */
  statusId: string | undefined;
  /** `data-assignee-id` of the card's cell (`''` in the Unassigned lane). */
  assigneeId: string | undefined;
  /** The card's `data-updated-on` (changes after a save). */
  updatedOn: string | undefined;
}

/** The card model as the card is now on the board: a moved card has another status, assignee and updated_on. */
export function currentCard(
  model: Card,
  place: CardPlace,
  statuses: readonly IssueStatus[],
  lanes: readonly Principal[],
): Card {
  const card: Card = { ...model };
  const status = statuses.find((s) => String(s.id) === place.statusId);
  if (status) {
    card.status = status;
    card.isClosed = status.isClosed;
  }
  if (place.assigneeId === '') delete card.assignee;
  else {
    const assignee = lanes.find((lane) => String(lane.id) === place.assigneeId);
    if (assignee) card.assignee = assignee;
  }
  if (place.updatedOn) card.updatedOn = place.updatedOn;
  return card;
}

/**
 * `model` with the details of `issue` as Redmine re-read it after a save (Redmine may derive % done from the new
 * status, for example). Status and assignee still come from where the card is on the board (`currentCard`).
 */
export function refreshModel(model: Card, issue: Issue): Card {
  const card: Card = {
    ...model,
    description: issue.description,
    startDate: issue.startDate,
    dueDate: issue.dueDate,
    doneRatio: issue.doneRatio,
    updatedOn: issue.updatedOn,
  };
  delete card.version;
  delete card.category;
  delete card.estimatedHours;
  delete card.spentHours;
  if (issue.version) card.version = issue.version;
  if (issue.category) card.category = issue.category;
  if (issue.estimatedHours !== undefined) card.estimatedHours = issue.estimatedHours;
  if (issue.spentHours !== undefined) card.spentHours = issue.spentHours;
  return card;
}

/** Popup position: right of `anchor`, else left of it, always inside `view` (GAP px from its edges). */
export function placePopup(
  anchor: Box,
  size: { width: number; height: number },
  view: { width: number; height: number },
): { left: number; top: number } {
  const clamp = (value: number, length: number, limit: number): number =>
    Math.max(GAP, Math.min(value, limit - length - GAP));
  const right = anchor.right + GAP;
  const left = anchor.left - GAP - size.width;
  let x: number;
  if (right + size.width <= view.width - GAP) x = right;
  else if (left >= GAP) x = left;
  else x = clamp(right, size.width, view.width);
  return { left: x, top: clamp(anchor.top, size.height, view.height) };
}

const FIELD_CLASS: Record<Exclude<PopupField, 'description'>, string> = {
  assigned_to_id: 'assigned-to',
  author: 'author',
  start_date: 'start-date',
  due_date: 'due-date',
  done_ratio: 'progress',
  updated: 'updated',
  fixed_version_id: 'fixed-version',
  category_id: 'category',
  estimated_hours: 'estimated-hours',
  spent_hours: 'spent-time',
};

// Thunks with literal keys: the i18n check finds each `t('…')` call.
const FIELD_LABEL: Record<Exclude<PopupField, 'description'>, () => string> = {
  assigned_to_id: () => t('kanban_popup_assignee'),
  author: () => t('kanban_popup_author'),
  start_date: () => t('kanban_popup_start_date'),
  due_date: () => t('kanban_popup_due_date'),
  done_ratio: () => t('kanban_popup_done_ratio'),
  updated: () => t('kanban_popup_updated'),
  fixed_version_id: () => t('kanban_popup_version'),
  category_id: () => t('kanban_popup_category'),
  estimated_hours: () => t('kanban_popup_estimated_hours'),
  spent_hours: () => t('kanban_popup_spent_hours'),
};

/** Redmine's `progress_bar` markup: `table.progress.progress-<n>` with the done and todo parts, then the number. */
function progress(ratio: number): Node[] {
  const done = Math.max(0, Math.min(100, Math.floor(ratio)));
  const row = h('tr', {});
  const part = (width: number, cls: string, title?: string): void => {
    if (width <= 0) return;
    const td = h('td', { class: cls, title });
    // Through the CSSOM: a style attribute could be refused by the page's Content Security Policy.
    td.style.width = `${width}%`;
    row.append(td);
  };
  part(done, 'closed', `${done}%`);
  part(100 - done, 'todo');
  return [h('table', { class: `progress progress-${done}` }, h('tbody', {}, row)), h('p', { class: 'percent' }, `${done}%`)];
}

function formatValue(row: PopupRow): Node[] | string {
  switch (row.field) {
    case 'done_ratio':
      return progress(Number(row.value));
    case 'updated': {
      const date = new Date(row.value);
      return Number.isNaN(date.getTime()) ? row.value : date.toLocaleString();
    }
    case 'estimated_hours':
    case 'spent_hours':
      return t('kanban_popup_hours', Number(row.value).toFixed(2));
    default:
      return row.value;
  }
}

/** The popup's content for `rows`: the description excerpt, then Redmine's `.attributes` markup. */
export function renderPopupContent(rows: readonly PopupRow[]): Node[] {
  const nodes: Node[] = [];
  const attributes = h('div', { class: 'attributes' });
  for (const row of rows) {
    if (row.field === 'description') {
      nodes.push(h('p', { class: 'rb-popup-description' }, row.value));
      continue;
    }
    const value = formatValue(row);
    attributes.append(
      h(
        'div',
        { class: `attribute ${FIELD_CLASS[row.field]}` },
        h('div', { class: 'label' }, FIELD_LABEL[row.field]()),
        h('div', { class: row.overdue ? 'value overdue' : 'value' }, ...(typeof value === 'string' ? [value] : value)),
      ),
    );
  }
  nodes.push(attributes);
  return nodes;
}

export interface PopupOptions {
  /** The model of a card element, as the card is now; undefined for an unknown card. */
  model: (card: HTMLElement) => Card | undefined;
  /** The enabled standard fields of a tracker; `null` when unknown. */
  enabledFields: (trackerId: number) => ReadonlySet<string> | null;
  /** Today as `YYYY-MM-DD`. */
  today: () => string;
}

export interface PopupEngine {
  /**
   * Hides the popup and drops a pending one. `untilLeave` (a drag starts): the card under the pointer when the drag
   * ends shows nothing until the pointer leaves it.
   */
  hide(options?: { untilLeave?: boolean }): void;
  destroy(): void;
}

/** Shows card details for the cards inside `root`, and the assignee name for a tap on a lane header. */
export function attachPopup(root: HTMLElement, options: PopupOptions): PopupEngine {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? window;
  let popup: HTMLElement | null = null;
  let anchor: HTMLElement | null = null;
  // After a drag: no hover popup until the pointer leaves the card it is on (or is over no card).
  let suppressed = false;
  let timer: number | null = null;
  let lastPointerType = '';

  const dragging = (): boolean => doc.body.classList.contains('rb-kanban-dragging');

  const element = (): HTMLElement => {
    if (popup?.isConnected) return popup;
    popup = h('div', { id: POPUP_ID, role: 'tooltip', hidden: true });
    root.append(popup);
    return popup;
  };

  const cancelTimer = (): void => {
    if (timer !== null) win.clearTimeout(timer);
    timer = null;
  };

  const hide = (options: { untilLeave?: boolean } = {}): void => {
    if (options.untilLeave) suppressed = true;
    cancelTimer();
    anchor?.removeAttribute('aria-describedby');
    anchor = null;
    if (popup) popup.hidden = true;
  };

  const show = (target: HTMLElement, content: Node[]): void => {
    if (dragging() || !target.isConnected) return;
    const el = element();
    anchor?.removeAttribute('aria-describedby');
    el.replaceChildren(...content);
    // Measured at the origin: at its last place, a fixed auto-width box would be squeezed by the viewport edge.
    el.style.left = '0px';
    el.style.top = '0px';
    el.hidden = false;
    anchor = target;
    target.setAttribute('aria-describedby', POPUP_ID);
    const view = { width: doc.documentElement.clientWidth || win.innerWidth, height: win.innerHeight };
    const rect = el.getBoundingClientRect();
    const place = placePopup(target.getBoundingClientRect(), { width: rect.width, height: rect.height }, view);
    el.style.left = `${place.left}px`;
    el.style.top = `${place.top}px`;
  };

  const showCard = (card: HTMLElement): void => {
    const model = options.model(card);
    if (!model) return;
    show(card, renderPopupContent(popupRows(model, options.enabledFields(model.tracker.id), options.today())));
  };

  const cardAt = (target: EventTarget | null): HTMLElement | null => {
    if (!(target instanceof Element)) return null;
    const card = target.closest<HTMLElement>('.rb-card');
    return card && root.contains(card) && card.closest('td.rb-cell') ? card : null;
  };
  const laneAt = (target: EventTarget | null): HTMLElement | null => {
    if (!(target instanceof Element)) return null;
    const lane = target.closest<HTMLElement>('th.rb-lane');
    return lane && root.contains(lane) ? lane : null;
  };

  const onOver = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse') return;
    const card = cardAt(event.target);
    if (suppressed) {
      if (!card) suppressed = false;
      return;
    }
    if (!card || card === anchor || dragging()) return;
    cancelTimer();
    timer = win.setTimeout(() => {
      timer = null;
      showCard(card);
    }, HOVER_DELAY_MS);
  };

  const onOut = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse') return;
    const card = cardAt(event.target);
    if (!card) return;
    // Still inside the same card: moving between its children.
    if (event.relatedTarget instanceof Node && card.contains(event.relatedTarget)) return;
    suppressed = false;
    cancelTimer();
    if (anchor === card) hide();
  };

  const onDown = (event: PointerEvent): void => {
    lastPointerType = event.pointerType;
    if (event.pointerType === 'mouse') return;
    // A tap elsewhere hides it; a tap on the shown card toggles it on click.
    const target = event.target;
    if (anchor && !(target instanceof Node && anchor.contains(target))) hide();
  };

  const onClick = (event: MouseEvent): void => {
    if (lastPointerType !== 'touch' && lastPointerType !== 'pen') return;
    const target = event.target;
    const card = cardAt(target);
    if (card) {
      // The subject link opens the issue.
      if (target instanceof Element && target.closest('a')) return;
      if (anchor === card) hide();
      else showCard(card);
      return;
    }
    const lane = laneAt(target);
    if (lane) {
      if (anchor === lane) hide();
      else show(lane, [h('span', { class: 'rb-popup-name' }, lane.title)]);
      return;
    }
    hide();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' || event.key === 'Esc') hide();
  };
  const onScroll = (): void => {
    if (anchor || timer !== null) hide();
  };

  root.addEventListener('pointerover', onOver);
  root.addEventListener('pointerout', onOut);
  doc.addEventListener('pointerdown', onDown, true);
  doc.addEventListener('click', onClick);
  doc.addEventListener('keydown', onKeyDown);
  doc.addEventListener('scroll', onScroll, { capture: true, passive: true });

  return {
    hide,
    destroy(): void {
      hide();
      root.removeEventListener('pointerover', onOver);
      root.removeEventListener('pointerout', onOut);
      doc.removeEventListener('pointerdown', onDown, true);
      doc.removeEventListener('click', onClick);
      doc.removeEventListener('keydown', onKeyDown);
      doc.removeEventListener('scroll', onScroll, { capture: true });
      popup?.remove();
      popup = null;
    },
  };
}
