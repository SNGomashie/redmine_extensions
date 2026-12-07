// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openSettingsDialog, type BoardSettings } from '../../src/features/kanban/settings';
import type { IssueStatus } from '../../src/lib/redmine/endpoints';
import { flush, installChromeFake, uninstallChromeFake } from './fakes/chrome';

const statuses: IssueStatus[] = [
  { id: 1, name: 'New', isClosed: false },
  { id: 2, name: '<b>In Progress</b>', isClosed: false },
  { id: 4, name: 'Feedback', isClosed: false },
];

describe('board settings dialog', () => {
  beforeEach(() => {
    installChromeFake();
    document.body.replaceChildren();
  });
  afterEach(() => {
    uninstallChromeFake();
    document.body.replaceChildren();
  });

  const open = (
    hidden: number[] = [4],
    onSave = vi.fn<(settings: BoardSettings) => Promise<void>>(() => Promise.resolve()),
    statusOrder: number[] = [1, 2, 4],
    closedDays = 14,
  ) => {
    const dialog = openSettingsDialog(document, { statuses, statusOrder, hiddenStatusIds: hidden, closedDays, onSave });
    return { dialog, onSave };
  };
  const rows = (dialog: HTMLElement) => [...dialog.querySelectorAll<HTMLElement>('.rb-settings-status')];
  const names = (dialog: HTMLElement) => rows(dialog).map((row) => row.querySelector('label')!.textContent);
  const up = (dialog: HTMLElement, index: number) => rows(dialog)[index]!.querySelector<HTMLButtonElement>('button.rb-settings-up')!;
  const down = (dialog: HTMLElement, index: number) =>
    rows(dialog)[index]!.querySelector<HTMLButtonElement>('button.rb-settings-down')!;
  const reset = (dialog: HTMLElement) => dialog.querySelector<HTMLButtonElement>('button.rb-settings-reset')!;
  const boxes = (dialog: HTMLElement) => [...dialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
  const save = (dialog: HTMLElement) => dialog.querySelector<HTMLInputElement>('input[type="submit"]')!.click();
  const error = (dialog: HTMLElement) => dialog.querySelector<HTMLElement>('.rb-settings-error')!;

  it('opens a modal dialog with one labelled checkbox per status, hidden ones unchecked', () => {
    const { dialog } = open();
    expect(dialog.tagName).toBe('DIALOG');
    expect(dialog.id).toBe('rb-kanban-settings');
    expect(dialog.open).toBe(true);
    expect(dialog.parentElement).toBe(document.body);
    expect(dialog.querySelector('legend')!.textContent).toBe('kanban_settings_columns');
    expect(dialog.querySelector('h3.title')!.textContent).toBe('kanban_settings');
    const labels = [...dialog.querySelectorAll('fieldset label')].map((l) => l.textContent);
    expect(labels).toEqual(['New', '<b>In Progress</b>', 'Feedback']);
    expect(dialog.querySelector('b')).toBeNull();
    expect(boxes(dialog).map((b) => [b.value, b.checked])).toEqual([
      ['1', true],
      ['2', true],
      ['4', false],
    ]);
    expect(error(dialog).hidden).toBe(true);
  });

  it('saves the unchecked statuses as hidden, then closes and removes itself', async () => {
    const { dialog, onSave } = open([]);
    boxes(dialog)[1]!.click();
    save(dialog);
    await flush();
    expect(onSave).toHaveBeenCalledWith({ hiddenStatusIds: [2], statusOrder: [1, 2, 4], closedDays: 14 });
    expect(dialog.isConnected).toBe(false);
  });

  it('refuses to save with no status checked, with an inline error', async () => {
    const { dialog, onSave } = open([]);
    for (const box of boxes(dialog)) box.click();
    save(dialog);
    await flush();
    expect(onSave).not.toHaveBeenCalled();
    expect(error(dialog).hidden).toBe(false);
    expect(error(dialog).textContent).toBe('kanban_settings_none_shown');
    expect(dialog.isConnected).toBe(true);
    boxes(dialog)[0]!.click();
    save(dialog);
    await flush();
    expect(onSave).toHaveBeenCalledWith({ hiddenStatusIds: [2, 4], statusOrder: [1, 2, 4], closedDays: 14 });
  });

  it('Cancel closes without saving', async () => {
    const { dialog, onSave } = open();
    boxes(dialog)[0]!.click();
    dialog.querySelector<HTMLButtonElement>('button.rb-settings-cancel')!.click();
    await flush();
    expect(onSave).not.toHaveBeenCalled();
    expect(dialog.isConnected).toBe(false);
  });

  it('cannot be closed with Escape while it saves, so a failure is still shown', async () => {
    let fail: (reason: Error) => void = () => undefined;
    const { dialog } = open([], vi.fn(() => new Promise<void>((_, reject) => (fail = reject))));
    save(dialog);
    const cancel = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    fail(new Error('network'));
    await flush();
    expect(dialog.isConnected).toBe(true);
    expect(error(dialog).hidden).toBe(false);
    const later = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);
  });

  it('lists the statuses in the board order, each row with labelled Move up / Move down buttons', () => {
    const { dialog } = open([4], undefined, [4, 1, 2]);
    expect(names(dialog)).toEqual(['Feedback', 'New', '<b>In Progress</b>']);
    expect(rows(dialog).map((row) => row.querySelector('input')!.checked)).toEqual([false, true, true]);
    const first = up(dialog, 0);
    expect(first.type).toBe('button');
    expect(first.getAttribute('aria-label')).toBe('kanban_settings_move_up:Feedback');
    expect(down(dialog, 2).getAttribute('aria-label')).toBe('kanban_settings_move_down:<b>In Progress</b>');
    expect(dialog.querySelector('b')).toBeNull();
    expect(rows(dialog).map((_, i) => [up(dialog, i).disabled, down(dialog, i).disabled])).toEqual([
      [true, false],
      [false, false],
      [false, true],
    ]);
    expect(reset(dialog).type).toBe('button');
    expect(reset(dialog).textContent).toBe('kanban_settings_redmine_order');
  });

  it('moves a row up and down, updates the disabled ends and keeps focus on the pressed button', () => {
    const { dialog } = open();
    up(dialog, 2).click();
    expect(names(dialog)).toEqual(['New', 'Feedback', '<b>In Progress</b>']);
    expect(document.activeElement).toBe(up(dialog, 1));
    expect(down(dialog, 2).disabled).toBe(true);
    expect(down(dialog, 1).disabled).toBe(false);
    down(dialog, 0).click();
    expect(names(dialog)).toEqual(['Feedback', 'New', '<b>In Progress</b>']);
    expect(document.activeElement).toBe(down(dialog, 1));
    expect(up(dialog, 0).disabled).toBe(true);
    expect(up(dialog, 1).disabled).toBe(false);
  });

  it('moves focus to the pair when the pressed button becomes disabled', () => {
    const { dialog } = open();
    up(dialog, 1).click();
    expect(names(dialog)).toEqual(['<b>In Progress</b>', 'New', 'Feedback']);
    expect(up(dialog, 0).disabled).toBe(true);
    expect(document.activeElement).toBe(down(dialog, 0));
    down(dialog, 1).click();
    expect(names(dialog)).toEqual(['<b>In Progress</b>', 'Feedback', 'New']);
    expect(document.activeElement).toBe(up(dialog, 2));
  });

  it('Redmine order resets the rows, keeps the checkboxes, and Save passes order and hidden ids', async () => {
    const { dialog, onSave } = open([4], undefined, [4, 2, 1]);
    rows(dialog)[1]!.querySelector('input')!.click();
    reset(dialog).click();
    expect(names(dialog)).toEqual(['New', '<b>In Progress</b>', 'Feedback']);
    expect(rows(dialog).map((row) => row.querySelector('input')!.checked)).toEqual([true, false, false]);
    expect(rows(dialog).map((_, i) => [up(dialog, i).disabled, down(dialog, i).disabled])).toEqual([
      [true, false],
      [false, false],
      [false, true],
    ]);
    save(dialog);
    await flush();
    expect(onSave).toHaveBeenCalledWith({ hiddenStatusIds: [2, 4], statusOrder: [1, 2, 4], closedDays: 14 });
  });

  it('Save passes the moved order', async () => {
    const { dialog, onSave } = open([]);
    down(dialog, 0).click();
    up(dialog, 2).click();
    save(dialog);
    await flush();
    expect(onSave).toHaveBeenCalledWith({ hiddenStatusIds: [], statusOrder: [2, 4, 1], closedDays: 14 });
  });

  it('Cancel after a move discards it: nothing passed', async () => {
    const { dialog, onSave } = open();
    down(dialog, 0).click();
    dialog.querySelector<HTMLButtonElement>('button.rb-settings-cancel')!.click();
    await flush();
    expect(onSave).not.toHaveBeenCalled();
    expect(dialog.isConnected).toBe(false);
  });

  it('Escape after a move discards it: nothing passed', async () => {
    const { dialog, onSave } = open();
    down(dialog, 0).click();
    const cancel = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(false);
    dialog.close();
    await flush();
    expect(onSave).not.toHaveBeenCalled();
    expect(dialog.isConnected).toBe(false);
  });

  it('shows a labelled "Closed issues shown" select with the filter choices and the stored value', () => {
    const { dialog } = open([], undefined, undefined, 90);
    const select = dialog.querySelector<HTMLSelectElement>('select#rb-settings-closed')!;
    expect(dialog.querySelector('label[for="rb-settings-closed"]')!.textContent).toBe('kanban_settings_closed');
    expect([...select.options].map((o) => [o.value, o.textContent])).toEqual([
      ['0', 'kanban_filter_closed_none'],
      ['7', 'kanban_filter_closed_7'],
      ['14', 'kanban_filter_closed_14'],
      ['30', 'kanban_filter_closed_30'],
      ['90', 'kanban_filter_closed_90'],
      ['365', 'kanban_filter_closed_365'],
    ]);
    expect(select.value).toBe('90');
    expect(open([], undefined, undefined, 0).dialog.querySelector<HTMLSelectElement>('select#rb-settings-closed')!.value).toBe('0');
  });

  it('Save passes the chosen closed-issue window with the order and the hidden ids', async () => {
    const { dialog, onSave } = open([4]);
    down(dialog, 0).click();
    dialog.querySelector<HTMLSelectElement>('select#rb-settings-closed')!.value = '0';
    save(dialog);
    await flush();
    expect(onSave).toHaveBeenCalledWith({ hiddenStatusIds: [4], statusOrder: [2, 1, 4], closedDays: 0 });
  });

  it('stays open with an error when saving fails', async () => {
    const { dialog } = open([], vi.fn(() => Promise.reject(new Error('quota'))));
    save(dialog);
    await flush();
    expect(dialog.isConnected).toBe(true);
    expect(error(dialog).hidden).toBe(false);
    expect(error(dialog).textContent).toBe('kanban_settings_save_error');
  });
});
