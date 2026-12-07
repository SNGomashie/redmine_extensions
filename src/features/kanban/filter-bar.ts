// The filter bar above the board, styled like Redmine's query form: Tracker, Target version, Assignee, Closed issues.
import { h } from '../../lib/dom';
import { t } from '../../lib/i18n';
import { spriteIcon } from './icon';
import {
  boardUrl,
  CLOSED_PARAM,
  CLOSED_WINDOWS,
  FILTER_NAMES,
  FILTER_PARAMS,
  type FilterName,
  type FilterOptions,
  type FilterValues,
} from './filters';

export interface FilterBarInput {
  options: FilterOptions;
  values: FilterValues;
  /** The project's default closed-issue window, named in the closed select's first option. */
  closedDefault: number;
  baseUrl: string;
  projectId: string;
  /** Opens a URL in the page (Apply). */
  navigate: (url: string) => void;
}

// Literal `t()` calls: the i18n check finds used keys by name.
const LABELS: Readonly<Record<FilterName, () => string>> = {
  tracker: () => t('kanban_filter_tracker'),
  version: () => t('kanban_filter_version'),
  assignee: () => t('kanban_filter_assignee'),
};

const CLOSED_LABELS: Readonly<Record<number, () => string>> = {
  0: () => t('kanban_filter_closed_none'),
  7: () => t('kanban_filter_closed_7'),
  14: () => t('kanban_filter_closed_14'),
  30: () => t('kanban_filter_closed_30'),
  90: () => t('kanban_filter_closed_90'),
  365: () => t('kanban_filter_closed_365'),
};

/** The label of a closed-issue window: "None", "Last <n> days". */
export const closedWindowLabel = (days: number): string => CLOSED_LABELS[days]?.() ?? String(days);

const closedDefaultLabel = (days: number): string =>
  days === 0 ? t('kanban_filter_closed_default_none') : t('kanban_filter_closed_default', String(days));

/** Names a new project default in the closed select's first option ("Default (<n> days)"). */
export function showClosedDefault(form: HTMLFormElement, days: number): void {
  const option = form.querySelector<HTMLOptionElement>('select#rb-filter-closed option[value=""]');
  if (option) option.textContent = closedDefaultLabel(days);
}

function closedSelect(values: FilterValues, closedDefault: number): HTMLSelectElement {
  const select = h(
    'select',
    { id: 'rb-filter-closed', name: CLOSED_PARAM },
    h('option', { value: '' }, closedDefaultLabel(closedDefault)),
    ...CLOSED_WINDOWS.map((days) => h('option', { value: String(days) }, closedWindowLabel(days))),
  );
  select.value = values.closed === undefined ? '' : String(values.closed);
  return select;
}

function filterSelect(name: FilterName, input: FilterBarInput): HTMLSelectElement {
  const select = h(
    'select',
    { id: `rb-filter-${name}`, name: FILTER_PARAMS[name] },
    h('option', { value: '' }, t('kanban_filter_all')),
    ...input.options[name].map((o) => h('option', { value: o.value }, o.label)),
  );
  select.value = input.values[name] ?? '';
  return select;
}

export function renderFilterBar(input: FilterBarInput): HTMLFormElement {
  const selects = new Map<FilterName, HTMLSelectElement>(FILTER_NAMES.map((name) => [name, filterSelect(name, input)]));
  const closed = closedSelect(input.values, input.closedDefault);
  const onsubmit = (event: Event): void => {
    event.preventDefault();
    const values: FilterValues = {};
    for (const [name, select] of selects) if (select.value) values[name] = select.value;
    if (closed.value) values.closed = Number(closed.value);
    input.navigate(boardUrl(input.baseUrl, input.projectId, values));
  };
  const icon = spriteIcon('reload');
  const clearLabel = t('kanban_filter_clear');
  return h(
    'form',
    { class: 'rb-filters', onsubmit },
    h(
      'fieldset',
      {},
      h('legend', {}, t('kanban_filters')),
      ...FILTER_NAMES.map((name) =>
        h(
          'span',
          { class: 'rb-filter' },
          h('label', { for: `rb-filter-${name}` }, LABELS[name]()),
          selects.get(name),
        ),
      ),
      h(
        'span',
        { class: 'rb-filter' },
        h('label', { for: 'rb-filter-closed' }, t('kanban_filter_closed')),
        closed,
      ),
      h(
        'span',
        { class: 'rb-filter-buttons' },
        h('input', { type: 'submit', class: 'button-small', value: t('kanban_filter_apply') }),
        ' ',
        h(
          'a',
          { class: 'icon icon-reload', href: boardUrl(input.baseUrl, input.projectId, {}) },
          icon,
          icon ? h('span', { class: 'icon-label' }, clearLabel) : clearLabel,
        ),
      ),
    ),
  );
}
