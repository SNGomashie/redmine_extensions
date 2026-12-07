// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Card } from '../../src/features/kanban/board';
import {
  attachPopup,
  currentCard,
  refreshModel,
  excerpt,
  placePopup,
  popupRows,
  renderPopupContent,
  type PopupEngine,
} from '../../src/features/kanban/popup';
import { h } from '../../src/lib/dom';
import { installChromeFake, uninstallChromeFake } from './fakes/chrome';

const card = (attrs: Partial<Card> = {}): Card => ({
  id: 7,
  subject: 'Subject',
  projectId: 1,
  tracker: { id: 1, name: 'Bug' },
  status: { id: 1, name: 'New', isClosed: false },
  priority: { id: 2, name: 'Normal', rank: 1 },
  author: { id: 1, name: 'Admin Person' },
  description: '',
  startDate: null,
  dueDate: null,
  doneRatio: 0,
  updatedOn: '2026-12-01T10:00:00Z',
  isClosed: false,
  ...attrs,
});

const ALL = null;
const TODAY = '2026-12-07';
const fields = (rows: ReturnType<typeof popupRows>) => rows.map((row) => row.field);

describe('excerpt', () => {
  it('collapses whitespace and trims', () => {
    expect(excerpt('  Line one\n\n\tline   two  ')).toBe('Line one line two');
  });
  it('keeps 300 characters and adds an ellipsis when longer', () => {
    expect(excerpt('a'.repeat(300))).toBe('a'.repeat(300));
    expect(excerpt('b'.repeat(301))).toBe(`${'b'.repeat(300)}…`);
  });
  it('never cuts a character in half', () => {
    const text = '😀'.repeat(301);
    expect(excerpt(text)).toBe(`${'😀'.repeat(300)}…`);
  });
});

describe('popupRows', () => {
  it('lists the description, author, % done and updated for a bare card; % done is never empty', () => {
    const rows = popupRows(card({ description: 'Hi' }), ALL, TODAY);
    expect(fields(rows)).toEqual(['description', 'author', 'done_ratio', 'updated']);
    expect(rows.find((row) => row.field === 'done_ratio')?.value).toBe('0');
  });

  it('lists every filled field in order', () => {
    const rows = popupRows(
      card({
        description: 'Text',
        assignee: { id: 5, name: 'Alice Demo', type: 'user' },
        startDate: '2026-12-01',
        dueDate: '2026-12-20',
        doneRatio: 40,
        version: { id: 3, name: 'v1' },
        category: { id: 4, name: 'UI' },
        estimatedHours: 2.5,
        spentHours: 0,
      }),
      ALL,
      TODAY,
    );
    expect(fields(rows)).toEqual([
      'description',
      'assigned_to_id',
      'author',
      'start_date',
      'due_date',
      'done_ratio',
      'updated',
      'fixed_version_id',
      'category_id',
      'estimated_hours',
      'spent_hours',
    ]);
    expect(rows.find((row) => row.field === 'assigned_to_id')?.value).toBe('Alice Demo');
    expect(rows.find((row) => row.field === 'due_date')?.overdue).toBe(false);
  });

  it('leaves out empty fields and spent hours the API left out', () => {
    expect(fields(popupRows(card({ description: '   ' }), ALL, TODAY))).toEqual(['author', 'done_ratio', 'updated']);
  });

  it('leaves out fields the tracker does not enable', () => {
    const full = card({
      description: 'Text',
      assignee: { id: 5, name: 'Alice Demo', type: 'user' },
      startDate: '2026-12-01',
      dueDate: '2026-12-20',
      doneRatio: 40,
      version: { id: 3, name: 'v1' },
      category: { id: 4, name: 'UI' },
      estimatedHours: 2.5,
      spentHours: 1,
    });
    expect(fields(popupRows(full, new Set(['start_date']), TODAY))).toEqual([
      'author',
      'start_date',
      'updated',
      'spent_hours',
    ]);
  });

  it('marks a past due date of an open issue overdue, not of a closed one', () => {
    const due = (attrs: Partial<Card>) => popupRows(card(attrs), ALL, TODAY).find((row) => row.field === 'due_date');
    expect(due({ dueDate: '2026-12-06' })?.overdue).toBe(true);
    expect(due({ dueDate: '2026-12-07' })?.overdue).toBe(false);
    expect(due({ dueDate: '2026-12-06', isClosed: true })?.overdue).toBe(false);
  });
});

describe('currentCard', () => {
  const statuses = [
    { id: 1, name: 'New', isClosed: false },
    { id: 5, name: 'Closed', isClosed: true },
  ];
  const lanes = [{ id: 9, name: 'Bob Demo', type: 'user' as const }];

  it('takes status, assignee and updated_on from where the card is now', () => {
    const now = currentCard(card({ assignee: { id: 5, name: 'Alice Demo', type: 'user' } }), {
      statusId: '5',
      assigneeId: '9',
      updatedOn: '2026-12-07T08:00:00Z',
    }, statuses, lanes);
    expect(now.status.id).toBe(5);
    expect(now.isClosed).toBe(true);
    expect(now.assignee?.name).toBe('Bob Demo');
    expect(now.updatedOn).toBe('2026-12-07T08:00:00Z');
  });

  it('drops the assignee in the Unassigned lane and keeps the model for unknown values', () => {
    const model = card({ assignee: { id: 5, name: 'Alice Demo', type: 'user' } });
    const now = currentCard(model, { statusId: '99', assigneeId: '', updatedOn: undefined }, statuses, lanes);
    expect(now.assignee).toBeUndefined();
    expect('assignee' in now).toBe(false);
    expect(now.status.id).toBe(1);
    expect(now.updatedOn).toBe(model.updatedOn);
  });
});

describe('refreshModel', () => {
  it('takes the fields Redmine may have changed on a save from the re-read issue', () => {
    const model = card({ doneRatio: 0, assignee: { id: 5, name: 'Alice Demo', type: 'user' } });
    const fresh = refreshModel(model, {
      id: 7,
      subject: 'Subject',
      projectId: 1,
      tracker: { id: 1, name: 'Bug' },
      status: { id: 5, name: 'Closed', isClosed: true },
      priority: { id: 2, name: 'Normal' },
      author: { id: 1, name: 'Admin Person' },
      description: 'New text',
      startDate: '2026-12-01',
      dueDate: null,
      doneRatio: 100,
      updatedOn: '2026-12-07T09:00:00Z',
      closedOn: '2026-12-07T09:00:00Z',
      spentHours: 3,
    });
    expect(fresh.doneRatio).toBe(100);
    expect(fresh.description).toBe('New text');
    expect(fresh.startDate).toBe('2026-12-01');
    expect(fresh.spentHours).toBe(3);
    // Where the card is (status, lane) still comes from the board.
    expect(fresh.assignee?.name).toBe('Alice Demo');
    expect(fresh.status.id).toBe(1);
  });
});

describe('placePopup', () => {
  const view = { width: 1000, height: 800 };
  const size = { width: 300, height: 200 };
  it('goes right of the anchor when it fits', () => {
    expect(placePopup({ left: 100, top: 50, right: 250, bottom: 120 }, size, view)).toEqual({ left: 258, top: 50 });
  });
  it('goes left when the right side is too narrow', () => {
    expect(placePopup({ left: 600, top: 50, right: 750, bottom: 120 }, size, view)).toEqual({ left: 292, top: 50 });
  });
  it('stays inside the viewport', () => {
    expect(placePopup({ left: 100, top: 700, right: 850, bottom: 780 }, size, view)).toEqual({ left: 692, top: 592 });
    expect(placePopup({ left: 0, top: -40, right: 900, bottom: 10 }, { width: 1200, height: 900 }, view)).toEqual({
      left: 8,
      top: 8,
    });
  });
});

describe('renderPopupContent', () => {
  beforeEach(() => installChromeFake());
  afterEach(() => uninstallChromeFake());

  it('keeps markup in the description as text', () => {
    const nodes = renderPopupContent(popupRows(card({ description: '<script>alert(1)</script><b>x</b>' }), ALL, TODAY));
    const box = document.createElement('div');
    box.append(...nodes);
    expect(box.querySelector('script, b')).toBeNull();
    expect(box.querySelector('.rb-popup-description')?.textContent).toBe('<script>alert(1)</script><b>x</b>');
  });

  it('uses Redmine attribute markup, the progress table and the overdue class', () => {
    const nodes = renderPopupContent(
      popupRows(card({ doneRatio: 40, dueDate: '2026-01-01', author: { id: 1, name: 'Ann' } }), ALL, TODAY),
    );
    const box = document.createElement('div');
    box.append(...nodes);
    expect(box.querySelector('.attribute.author .label')?.textContent).toBe('kanban_popup_author');
    expect(box.querySelector('.attribute.author .value')?.textContent).toBe('Ann');
    expect(box.querySelector('.attribute.due-date .value')?.classList.contains('overdue')).toBe(true);
    const progress = box.querySelector<HTMLTableElement>('.attribute.progress table.progress.progress-40');
    expect(progress).not.toBeNull();
    expect(progress?.querySelector<HTMLElement>('td.closed')?.style.width).toBe('40%');
    expect(progress?.querySelector<HTMLElement>('td.todo')?.style.width).toBe('60%');
    expect(box.querySelector('.attribute.progress .percent')?.textContent).toBe('40%');
  });

  it('renders 0 % and 100 % without empty cells', () => {
    const at = (ratio: number) => {
      const box = document.createElement('div');
      box.append(...renderPopupContent(popupRows(card({ doneRatio: ratio }), ALL, TODAY)));
      return [...box.querySelectorAll('table.progress td')].map((td) => td.className);
    };
    expect(at(0)).toEqual(['todo']);
    expect(at(100)).toEqual(['closed']);
  });
});

describe('attachPopup', () => {
  let root: HTMLElement;
  let engine: PopupEngine;
  const model = card({ description: 'About the card' });

  const pointer = (type: string, target: Element, init: PointerEventInit = {}) =>
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'mouse', isPrimary: true, ...init }));
  const popup = () => document.getElementById('rb-card-popup');
  const shown = () => popup() !== null && !popup()!.hidden;

  beforeEach(() => {
    vi.useFakeTimers();
    installChromeFake();
    document.body.className = '';
    root = h(
      'div',
      { id: 'rb-kanban' },
      h(
        'table',
        {},
        h(
          'tr',
          { class: 'rb-row' },
          h('th', { class: 'rb-lane', title: 'Alice Demo' }, h('span', { class: 'rb-avatar' }, 'AD')),
          h(
            'td',
            { class: 'rb-cell', 'data-status-id': 1, 'data-assignee-id': 5 },
            h(
              'div',
              { class: 'rb-card', 'data-issue-id': 7 },
              h('a', { class: 'subject', href: '#' }, 'Subject'),
              h('span', { class: 'other' }, 'x'),
            ),
          ),
        ),
      ),
      h('p', { class: 'outside' }, 'outside'),
    );
    document.body.replaceChildren(root);
    engine = attachPopup(root, {
      model: (el) => (el.dataset['issueId'] === '7' ? model : undefined),
      enabledFields: () => ALL,
      today: () => TODAY,
    });
  });
  afterEach(() => {
    engine.destroy();
    uninstallChromeFake();
    vi.useRealTimers();
  });

  const cardEl = () => root.querySelector<HTMLElement>('.rb-card')!;
  const tap = (target: Element) => {
    pointer('pointerdown', target, { pointerType: 'touch' });
    pointer('pointerup', target, { pointerType: 'touch' });
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  };

  it('is one shared tooltip', () => {
    pointer('pointerover', cardEl());
    vi.advanceTimersByTime(400);
    expect(popup()?.getAttribute('role')).toBe('tooltip');
    const first = popup();
    pointer('pointerout', cardEl(), { relatedTarget: root.querySelector('.outside') });
    tap(root.querySelector('.rb-avatar')!);
    expect(popup()).toBe(first);
    expect(document.querySelectorAll('#rb-card-popup')).toHaveLength(1);
  });

  it('is measured away from its last position, so its natural width counts', () => {
    pointer('pointerover', cardEl());
    vi.advanceTimersByTime(400);
    const el = popup()!;
    el.style.left = '900px';
    el.style.top = '700px';
    pointer('pointerout', cardEl(), { relatedTarget: root.querySelector('.outside') });
    let measuredAt = '';
    el.getBoundingClientRect = () => {
      measuredAt = `${el.style.left},${el.style.top}`;
      return new DOMRect(0, 0, 100, 50);
    };
    pointer('pointerover', cardEl());
    vi.advanceTimersByTime(400);
    expect(measuredAt).toBe('0px,0px');
  });

  it('a drag end under the pointer shows nothing until the pointer leaves that card', () => {
    pointer('pointerover', cardEl());
    vi.advanceTimersByTime(400);
    engine.hide({ untilLeave: true });
    // The pointer is still on the card when the drag ends: the browser sends pointerover again.
    pointer('pointerover', cardEl().querySelector('.other')!);
    vi.advanceTimersByTime(400);
    expect(shown()).toBe(false);
    pointer('pointerout', cardEl(), { relatedTarget: root.querySelector('.outside') });
    pointer('pointerover', cardEl());
    vi.advanceTimersByTime(400);
    expect(shown()).toBe(true);
  });

  it('a drag end over no card lets the next card show', () => {
    engine.hide({ untilLeave: true });
    pointer('pointerover', root.querySelector('.outside')!);
    pointer('pointerover', cardEl());
    vi.advanceTimersByTime(400);
    expect(shown()).toBe(true);
  });

  it('a mouse leaving a card hides the popup a tap opened', () => {
    tap(cardEl());
    expect(shown()).toBe(true);
    pointer('pointerover', cardEl());
    pointer('pointerout', cardEl(), { relatedTarget: root.querySelector('.outside') });
    expect(shown()).toBe(false);
  });


  it('shows after 400 ms resting on a card and hides on leave', () => {
    pointer('pointerover', cardEl());
    vi.advanceTimersByTime(399);
    expect(shown()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(shown()).toBe(true);
    expect(popup()?.textContent).toContain('About the card');
    expect(cardEl().getAttribute('aria-describedby')).toBe('rb-card-popup');
    pointer('pointerout', cardEl(), { relatedTarget: root.querySelector('.outside') });
    expect(shown()).toBe(false);
    expect(cardEl().hasAttribute('aria-describedby')).toBe(false);
  });

  it('stays while the mouse moves inside the card, and a quick pass shows nothing', () => {
    pointer('pointerover', cardEl());
    vi.advanceTimersByTime(400);
    pointer('pointerout', cardEl(), { relatedTarget: root.querySelector('.other') });
    expect(shown()).toBe(true);
    pointer('pointerout', cardEl(), { relatedTarget: root.querySelector('.outside') });
    pointer('pointerover', cardEl());
    vi.advanceTimersByTime(200);
    pointer('pointerout', cardEl(), { relatedTarget: root.querySelector('.outside') });
    vi.advanceTimersByTime(400);
    expect(shown()).toBe(false);
  });

  it('never shows during a drag and hides when a drag starts', () => {
    pointer('pointerover', cardEl());
    vi.advanceTimersByTime(400);
    expect(shown()).toBe(true);
    document.body.classList.add('rb-kanban-dragging');
    engine.hide();
    expect(shown()).toBe(false);
    pointer('pointerover', cardEl());
    vi.advanceTimersByTime(400);
    expect(shown()).toBe(false);
  });

  it('hides when a drag starts while the timer runs', () => {
    pointer('pointerover', cardEl());
    vi.advanceTimersByTime(200);
    engine.hide();
    vi.advanceTimersByTime(400);
    expect(shown()).toBe(false);
  });

  it('hides on Escape', () => {
    pointer('pointerover', cardEl());
    vi.advanceTimersByTime(400);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(shown()).toBe(false);
  });

  it('toggles on a touch tap on the card, not on the subject link', () => {
    tap(cardEl().querySelector('.other')!);
    expect(shown()).toBe(true);
    tap(cardEl());
    expect(shown()).toBe(false);
    tap(cardEl().querySelector('a.subject')!);
    expect(shown()).toBe(false);
  });

  it('hides on a tap elsewhere or a scroll', () => {
    tap(cardEl());
    expect(shown()).toBe(true);
    tap(root.querySelector('.outside')!);
    expect(shown()).toBe(false);
    tap(cardEl());
    document.dispatchEvent(new Event('scroll'));
    expect(shown()).toBe(false);
  });

  it('ignores touch hover', () => {
    pointer('pointerover', cardEl(), { pointerType: 'touch' });
    vi.advanceTimersByTime(400);
    expect(shown()).toBe(false);
  });

  it('shows the assignee name on a tap on a lane avatar', () => {
    tap(root.querySelector('.rb-avatar')!);
    expect(shown()).toBe(true);
    expect(popup()?.textContent).toBe('Alice Demo');
    tap(root.querySelector('.outside')!);
    expect(shown()).toBe(false);
  });

  it('a mouse click on a card does not toggle it', () => {
    const target = cardEl().querySelector('.other')!;
    pointer('pointerdown', target);
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(shown()).toBe(false);
  });
});
