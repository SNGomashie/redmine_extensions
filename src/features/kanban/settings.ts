// The board settings dialog: a native modal `<dialog>` with one row per status, in the board's column order: a
// checkbox (shown as a column or not) and Move up / Move down buttons; and the project's closed-issue window.
import { h } from '../../lib/dom';
import { t } from '../../lib/i18n';
import type { IssueStatus } from '../../lib/redmine/endpoints';
import { closedWindowLabel } from './filter-bar';
import { CLOSED_WINDOWS } from './filters';
import { spriteIcon } from './icon';
import { applyStatusOrder } from './status-order';

export interface BoardSettings {
  /** In Redmine's order. */
  hiddenStatusIds: number[];
  /** Every status id, in column order. */
  statusOrder: number[];
  /** The project's default closed-issue window, in days (`0`: none). */
  closedDays: number;
}

export interface SettingsInput {
  /** In API order (Redmine's order). */
  statuses: readonly IssueStatus[];
  /** The board's current column order, as status ids. */
  statusOrder: readonly number[];
  hiddenStatusIds: readonly number[];
  /** The project's default closed-issue window. */
  closedDays: number;
  /** Stores the new settings and re-renders the board. The dialog stays open with an error if it rejects. */
  onSave: (settings: BoardSettings) => Promise<void>;
}

export const SETTINGS_DIALOG_ID = 'rb-kanban-settings';

export function openSettingsDialog(doc: Document, input: SettingsInput): HTMLDialogElement {
  doc.getElementById(SETTINGS_DIALOG_ID)?.remove();
  const hidden = new Set(input.hiddenStatusIds);
  const boxes = input.statuses.map((status) =>
    h('input', {
      type: 'checkbox',
      id: `rb-settings-status-${status.id}`,
      value: status.id,
      checked: !hidden.has(status.id),
    }),
  );
  const moveButton = (direction: 'up' | 'down', label: string, text: string): HTMLButtonElement =>
    h(
      'button',
      {
        type: 'button',
        class: `rb-settings-${direction}`,
        'aria-label': label,
        title: label,
        onclick: (event: Event) => move(event.currentTarget as HTMLButtonElement, direction),
      },
      spriteIcon(direction === 'up' ? 'angle-up' : 'angle-down') ?? text,
    );
  const rowOf = new Map(
    input.statuses.map((status, index) => [
      status.id,
      h(
        'div',
        { class: 'rb-settings-status', 'data-status-id': status.id },
        h('label', { class: 'block', for: `rb-settings-status-${status.id}` }, boxes[index], status.name),
        h(
          'span',
          { class: 'rb-settings-move' },
          moveButton('up', t('kanban_settings_move_up', status.name), t('kanban_settings_up')),
          moveButton('down', t('kanban_settings_move_down', status.name), t('kanban_settings_down')),
        ),
      ),
    ]),
  );
  const list = h('div', { class: 'rb-settings-statuses' });
  const rows = (): HTMLElement[] => [...list.children] as HTMLElement[];
  const showRows = (ordered: readonly IssueStatus[]): void => {
    list.replaceChildren(...ordered.flatMap((status) => rowOf.get(status.id) ?? []));
    const all = rows();
    all.forEach((row, index) => {
      row.querySelector<HTMLButtonElement>('button.rb-settings-up')!.disabled = index === 0;
      row.querySelector<HTMLButtonElement>('button.rb-settings-down')!.disabled = index === all.length - 1;
    });
  };
  const statusById = new Map(input.statuses.map((status) => [String(status.id), status]));
  const currentOrder = (): IssueStatus[] => rows().flatMap((row) => statusById.get(row.dataset['statusId'] ?? '') ?? []);
  function move(button: HTMLButtonElement, direction: 'up' | 'down'): void {
    const row = button.closest<HTMLElement>('.rb-settings-status');
    const order = currentOrder();
    const index = order.findIndex((status) => String(status.id) === row?.dataset['statusId']);
    const target = direction === 'up' ? index - 1 : index + 1;
    const moving = order[index];
    const other = order[target];
    if (!row || !moving || !other) return;
    order[index] = other;
    order[target] = moving;
    showRows(order);
    const pair = row.querySelector<HTMLButtonElement>(direction === 'up' ? 'button.rb-settings-down' : 'button.rb-settings-up');
    (button.disabled && pair ? pair : button).focus();
  }
  showRows(applyStatusOrder(input.statuses, input.statusOrder));

  const closed = h(
    'select',
    { id: 'rb-settings-closed' },
    ...CLOSED_WINDOWS.map((days) => h('option', { value: String(days) }, closedWindowLabel(days))),
  );
  closed.value = String(input.closedDays);

  const error = h('p', { class: 'rb-settings-error flash error', role: 'alert', hidden: true });
  const showError = (text: string): void => {
    error.textContent = text;
    error.hidden = false;
  };
  const save = h('input', { type: 'submit', value: t('kanban_settings_save') });
  let saving = false;

  const close = (): void => {
    if (dialog.open) dialog.close();
    dialog.remove();
  };
  const onsubmit = (event: Event): void => {
    event.preventDefault();
    if (saving) return;
    const hiddenIds = boxes.filter((box) => !box.checked).map((box) => Number(box.value));
    if (hiddenIds.length === boxes.length) {
      showError(t('kanban_settings_none_shown'));
      return;
    }
    error.hidden = true;
    saving = true;
    save.disabled = true;
    const statusOrder = currentOrder().map((status) => status.id);
    input.onSave({ hiddenStatusIds: hiddenIds, statusOrder, closedDays: Number(closed.value) }).then(close, () => {
      saving = false;
      save.disabled = false;
      showError(t('kanban_settings_save_error'));
    });
  };

  const dialog = h(
    'dialog',
    { id: SETTINGS_DIALOG_ID, class: 'rb-dialog', 'aria-labelledby': 'rb-settings-title' },
    h('h3', { class: 'title', id: 'rb-settings-title' }, t('kanban_settings')),
    h(
      'form',
      { method: 'dialog', onsubmit },
      error,
      h(
        'fieldset',
        { class: 'box' },
        h('legend', {}, t('kanban_settings_columns')),
        list,
        h(
          'p',
          { class: 'rb-settings-reset-row' },
          h(
            'button',
            { type: 'button', class: 'rb-settings-reset', onclick: () => showRows(input.statuses) },
            t('kanban_settings_redmine_order'),
          ),
        ),
      ),
      h(
        'div',
        { class: 'box tabular rb-settings-closed' },
        h('p', {}, h('label', { for: 'rb-settings-closed' }, t('kanban_settings_closed')), closed),
      ),
      h(
        'p',
        { class: 'buttons' },
        save,
        ' ',
        h('button', { type: 'button', class: 'rb-settings-cancel', onclick: close }, t('kanban_settings_cancel')),
      ),
    ),
  );
  // Escape closes the dialog natively: remove it too. Not while saving: a failure must stay visible.
  dialog.addEventListener('cancel', (event) => {
    if (saving) event.preventDefault();
  });
  dialog.addEventListener('close', () => dialog.remove());
  doc.body.append(dialog);
  dialog.showModal();
  return dialog;
}
