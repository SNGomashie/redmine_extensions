// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attachDrag,
  autoScrollDelta,
  cellAt,
  edgeDelta,
  insertIndex,
  insertSorted,
  updateCounts,
  type DragEngine,
  type DragOptions,
} from '../../src/features/kanban/drag';
import { h } from '../../src/lib/dom';

describe('insertIndex', () => {
  const key = (rank: number, id: number) => ({ rank, id });

  it('puts a higher priority first', () => {
    expect(insertIndex(key(3, 50), [key(2, 1), key(1, 2)])).toBe(0);
  });

  it('puts a lower priority after every higher one', () => {
    expect(insertIndex(key(1, 1), [key(3, 9), key(2, 8), key(0, 7)])).toBe(2);
  });

  it('orders the same priority by id', () => {
    expect(insertIndex(key(2, 5), [key(2, 3), key(2, 4), key(2, 9)])).toBe(2);
  });

  it('appends to the end, or to an empty cell', () => {
    expect(insertIndex(key(0, 99), [key(2, 1), key(0, 3)])).toBe(2);
    expect(insertIndex(key(0, 99), [])).toBe(0);
  });
});

function card(id: number, rank: number, editable = true): HTMLElement {
  return h(
    'div',
    { class: 'rb-card', 'data-issue-id': id, 'data-priority-rank': rank, 'data-editable': String(editable) },
    h('div', { class: 'rb-card-subject' }, h('a', { href: `/issues/${id}` }, `Issue ${id}`)),
  );
}

/** Two lanes (5 = alice, '' = unassigned) × two statuses (1 New, 2 In Progress). */
function board(): HTMLElement {
  const column = (id: number, count: number) =>
    h('th', { class: 'rb-column', 'data-status-id': id }, h('span', { class: 'badge rb-count' }, String(count)));
  const cell = (status: number, assignee: string, ...cards: HTMLElement[]) =>
    h('td', { class: 'rb-cell', 'data-status-id': status, 'data-assignee-id': assignee }, ...cards);
  return h(
    'div',
    { id: 'rb-kanban' },
    h(
      'div',
      { class: 'autoscroll rb-kanban-scroll' },
        h(
        'table',
        { class: 'list rb-kanban' },
        h('thead', {}, h('tr', {}, h('th', { class: 'rb-corner' }), column(1, 3), column(2, 1))),
        h(
          'tbody',
          {},
          h(
            'tr',
            { class: 'rb-row' },
            h('th', { class: 'rb-lane' }),
            cell(1, '5', card(10, 3), card(11, 1)),
            cell(2, '5', card(12, 2)),
          ),
          h('tr', { class: 'rb-row' }, h('th', { class: 'rb-lane' }), cell(1, '', card(13, 2, false)), cell(2, '')),
        ),
      ),
    ),
  );
}

const q = <T extends Element = HTMLElement>(root: ParentNode, selector: string): T => {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`missing ${selector}`);
  return found;
};
const cellOf = (root: ParentNode, status: number, assignee: string) =>
  q(root, `td.rb-cell[data-status-id="${status}"][data-assignee-id="${assignee}"]`);
const cardEl = (root: ParentNode, id: number) => q(root, `.rb-card[data-issue-id="${id}"]`);
const ids = (cell: Element) => [...cell.querySelectorAll('.rb-card')].map((c) => Number(c.getAttribute('data-issue-id')));
const counts = (root: ParentNode) => [...root.querySelectorAll('th.rb-column .rb-count')].map((c) => c.textContent);

describe('edgeDelta', () => {
  it('is 0 away from the edges', () => {
    expect(edgeDelta(200, 0, 400)).toBe(0);
    expect(edgeDelta(40, 0, 400)).toBe(0);
    expect(edgeDelta(360, 0, 400)).toBe(0);
  });

  it('grows towards an edge, up to 20 px, negative at the start', () => {
    expect(edgeDelta(39, 0, 400)).toBe(-1);
    expect(edgeDelta(20, 0, 400)).toBe(-10);
    expect(edgeDelta(0, 0, 400)).toBe(-20);
    expect(edgeDelta(361, 0, 400)).toBe(1);
    expect(edgeDelta(390, 0, 400)).toBe(15);
    expect(edgeDelta(400, 0, 400)).toBe(20);
  });

  it('stays at 20 px beyond an edge', () => {
    expect(edgeDelta(-50, 0, 400)).toBe(-20);
    expect(edgeDelta(900, 0, 400)).toBe(20);
  });

  it('measures from the box start', () => {
    expect(edgeDelta(110, 100, 500)).toBe(-15);
  });
});

describe('autoScrollDelta', () => {
  const rect = { left: 10, top: 100, right: 410, bottom: 700 };

  it('scrolls on both axes near a corner', () => {
    expect(autoScrollDelta(400, 690, rect)).toEqual({ dx: 15, dy: 15 });
  });

  it('is zero inside', () => {
    expect(autoScrollDelta(200, 400, rect)).toEqual({ dx: 0, dy: 0 });
  });
});

describe('cellAt', () => {
  let root: HTMLElement;
  beforeEach(() => {
    root = board();
    document.body.replaceChildren(root);
  });

  it('finds the cell around the element under the point', () => {
    const target = cellOf(root, 2, '');
    expect(cellAt(root, cardEl(root, 10), 1, 2, () => target)).toBe(target);
    expect(cellAt(root, cardEl(root, 10), 1, 2, () => cardEl(root, 12).querySelector('a'))).toBe(cellOf(root, 2, '5'));
  });

  it('passes the point to elementFromPoint', () => {
    const from = vi.fn(() => null);
    cellAt(root, cardEl(root, 10), 40, 70, from);
    expect(from).toHaveBeenCalledWith(40, 70);
  });

  it('is null over the card own cell, a header, outside the board or nothing', () => {
    const source = cardEl(root, 10);
    expect(cellAt(root, source, 0, 0, () => cardEl(root, 11))).toBeNull();
    expect(cellAt(root, source, 0, 0, () => q(root, 'th.rb-column'))).toBeNull();
    expect(cellAt(root, source, 0, 0, () => q(root, 'th.rb-lane'))).toBeNull();
    const outside = h('td', { class: 'rb-cell' });
    document.body.append(h('table', {}, h('tbody', {}, h('tr', {}, outside))));
    expect(cellAt(root, source, 0, 0, () => outside)).toBeNull();
    expect(cellAt(root, source, 0, 0, () => null)).toBeNull();
  });
});

describe('insertSorted and updateCounts', () => {
  it('moves a card to its sorted place and recounts the columns', () => {
    const root = board();
    insertSorted(cardEl(root, 12), cellOf(root, 1, '5'));
    expect(ids(cellOf(root, 1, '5'))).toEqual([10, 12, 11]);
    updateCounts(root);
    expect(counts(root)).toEqual(['4', '0']);
  });
});

function pointer(type: string, x: number, y: number, init: PointerEventInit = {}): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
    button: 0,
    buttons: type === 'pointerup' ? 0 : 1,
    ...init,
  });
}

describe('attachDrag', () => {
  let root: HTMLElement;
  let under: Element | null;
  let onMove: ReturnType<typeof vi.fn<DragOptions['onMove']>>;
  let engine: DragEngine;

  beforeEach(() => {
    root = board();
    document.body.replaceChildren(root);
    under = null;
    onMove = vi.fn<DragOptions['onMove']>();
    engine = attachDrag(root, { onMove, elementFromPoint: () => under });
  });
  afterEach(() => {
    engine.destroy();
  });

  /** Presses on `start`, moves to (x, y) over `over`. */
  function dragTo(start: Element, over: Element | null, x = 50, y = 50): void {
    start.dispatchEvent(pointer('pointerdown', 0, 0));
    under = over;
    document.dispatchEvent(pointer('pointermove', x, y));
  }

  it('moves the card to the cell it is dropped on, recounts and raises onMove', () => {
    const moving = cardEl(root, 12);
    const from = cellOf(root, 2, '5');
    const to = cellOf(root, 1, '');
    dragTo(q(moving, 'a'), to);
    expect(moving.classList.contains('rb-dragging')).toBe(true);
    expect(to.classList.contains('rb-drop-target')).toBe(true);
    const helper = q(document, '.rb-card-helper');
    expect(helper.style.position).toBe('fixed');
    expect(helper.hasAttribute('data-issue-id')).toBe(false);
    document.dispatchEvent(pointer('pointerup', 50, 50));

    expect(ids(to)).toEqual([12, 13]);
    expect(ids(from)).toEqual([]);
    expect(counts(root)).toEqual(['4', '0']);
    expect(onMove).toHaveBeenCalledWith(moving, from, to);
    expect(moving.classList.contains('rb-dragging')).toBe(false);
    expect(to.classList.contains('rb-drop-target')).toBe(false);
    expect(document.querySelector('.rb-card-helper')).toBeNull();
  });

  it('raises onStart once when a drag starts, not on a plain press', () => {
    const onStart = vi.fn();
    engine.destroy();
    engine = attachDrag(root, { onMove, onStart, elementFromPoint: () => under });
    cardEl(root, 12).dispatchEvent(pointer('pointerdown', 0, 0));
    document.dispatchEvent(pointer('pointermove', 3, 3));
    expect(onStart).not.toHaveBeenCalled();
    document.dispatchEvent(pointer('pointermove', 30, 30));
    document.dispatchEvent(pointer('pointermove', 40, 40));
    expect(onStart).toHaveBeenCalledTimes(1);
    document.dispatchEvent(pointer('pointerup', 40, 40));
  });

  it('the helper follows the pointer', () => {
    dragTo(cardEl(root, 12), null, 50, 60);
    const helper = q(document, '.rb-card-helper');
    document.dispatchEvent(pointer('pointermove', 80, 90));
    expect(parseFloat(helper.style.left) - 50).toBe(30);
    expect(parseFloat(helper.style.top) - 60).toBe(30);
  });

  it('does not start before 5 px', () => {
    cardEl(root, 12).dispatchEvent(pointer('pointerdown', 0, 0));
    under = cellOf(root, 1, '');
    document.dispatchEvent(pointer('pointermove', 3, 3));
    expect(document.querySelector('.rb-card-helper')).toBeNull();
    document.dispatchEvent(pointer('pointerup', 3, 3));
    expect(ids(cellOf(root, 2, '5'))).toEqual([12]);
    expect(onMove).not.toHaveBeenCalled();
  });

  it.each([
    ['Escape', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))],
    ['window blur', () => window.dispatchEvent(new Event('blur'))],
  ])('%s puts the card back', (_name, cancel) => {
    dragTo(cardEl(root, 12), cellOf(root, 1, ''));
    cancel();
    expect(document.querySelector('.rb-card-helper')).toBeNull();
    expect(cellOf(root, 1, '').classList.contains('rb-drop-target')).toBe(false);
    document.dispatchEvent(pointer('pointerup', 50, 50));
    expect(ids(cellOf(root, 2, '5'))).toEqual([12]);
    expect(counts(root)).toEqual(['3', '1']);
    expect(onMove).not.toHaveBeenCalled();
  });

  it('a drop outside any cell or on the same cell puts the card back', () => {
    dragTo(cardEl(root, 12), q(root, 'th.rb-column'));
    document.dispatchEvent(pointer('pointerup', 50, 50));
    dragTo(cardEl(root, 12), cellOf(root, 2, '5'));
    document.dispatchEvent(pointer('pointerup', 50, 50));
    expect(ids(cellOf(root, 2, '5'))).toEqual([12]);
    expect(onMove).not.toHaveBeenCalled();
  });

  it('suppresses the click that ends a drag, not a plain click', () => {
    const link = q<HTMLAnchorElement>(cardEl(root, 12), 'a');
    dragTo(link, cellOf(root, 1, ''));
    document.dispatchEvent(pointer('pointerup', 50, 50));
    const afterDrag = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(afterDrag);
    expect(afterDrag.defaultPrevented).toBe(true);

    link.dispatchEvent(pointer('pointerdown', 0, 0));
    document.dispatchEvent(pointer('pointerup', 0, 0));
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
  });

  it('suppresses the click of a release after Escape', () => {
    const link = q<HTMLAnchorElement>(cardEl(root, 12), 'a');
    dragTo(link, cellOf(root, 1, ''));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.dispatchEvent(pointer('pointerup', 50, 50));
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
  });

  it.each([
    ['window blur', () => window.dispatchEvent(new Event('blur'))],
    ['a release unseen', () => document.dispatchEvent(pointer('pointermove', 60, 60, { buttons: 0 }))],
  ])('after %s, the next click elsewhere still works', (_name, cancel) => {
    dragTo(cardEl(root, 12), cellOf(root, 1, ''));
    cancel();
    // The release happened outside the page; the next press and click are on something else.
    const other = h('a', { href: '/elsewhere' }, 'Apply');
    document.body.append(other);
    other.dispatchEvent(pointer('pointerdown', 5, 5));
    other.dispatchEvent(pointer('pointerup', 5, 5));
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    other.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
  });

  it('only drags editable cards, with the main mouse button', () => {
    dragTo(cardEl(root, 13), cellOf(root, 2, ''));
    expect(document.querySelector('.rb-card-helper')).toBeNull();
    document.dispatchEvent(pointer('pointerup', 50, 50));

    cardEl(root, 12).dispatchEvent(pointer('pointerdown', 0, 0, { button: 2 }));
    document.dispatchEvent(pointer('pointermove', 50, 50));
    expect(document.querySelector('.rb-card-helper')).toBeNull();

    cardEl(root, 12).dispatchEvent(pointer('pointerdown', 0, 0, { pointerType: 'touch' }));
    document.dispatchEvent(pointer('pointermove', 50, 50, { pointerType: 'touch' }));
    expect(document.querySelector('.rb-card-helper')).toBeNull();
  });

  it('does not drag a card that is being saved', () => {
    cardEl(root, 12).classList.add('rb-card-saving');
    dragTo(cardEl(root, 12), cellOf(root, 1, ''));
    expect(document.querySelector('.rb-card-helper')).toBeNull();
    document.dispatchEvent(pointer('pointerup', 50, 50));
    expect(onMove).not.toHaveBeenCalled();
  });

  it('cancels when the button was released unseen', () => {
    dragTo(cardEl(root, 12), cellOf(root, 1, ''));
    document.dispatchEvent(pointer('pointermove', 60, 60, { buttons: 0 }));
    expect(document.querySelector('.rb-card-helper')).toBeNull();
    document.dispatchEvent(pointer('pointerup', 60, 60));
    expect(onMove).not.toHaveBeenCalled();
  });

  describe('touch and pen', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const press = (target: Element, pointerType: string, x = 0, y = 0) =>
      target.dispatchEvent(pointer('pointerdown', x, y, { pointerType }));
    const move = (pointerType: string, x: number, y: number) => {
      const event = pointer('pointermove', x, y, { pointerType });
      document.dispatchEvent(event);
      return event;
    };

    it.each(['touch', 'pen'])('%s: a drag starts after a 350 ms press that stays within 8 px', (type) => {
      const vibrate = vi.fn(() => true);
      Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
      press(cardEl(root, 12), type);
      move(type, 5, 5);
      vi.advanceTimersByTime(349);
      expect(document.querySelector('.rb-card-helper')).toBeNull();
      expect(vibrate).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(document.querySelector('.rb-card-helper')).not.toBeNull();
      expect(cardEl(root, 12).classList.contains('rb-dragging')).toBe(true);
      expect(vibrate).toHaveBeenCalledWith(10);

      under = cellOf(root, 1, '');
      move(type, 80, 90);
      expect(cellOf(root, 1, '').classList.contains('rb-drop-target')).toBe(true);
      document.dispatchEvent(pointer('pointerup', 80, 90, { pointerType: type }));
      expect(ids(cellOf(root, 1, ''))).toEqual([12, 13]);
      expect(onMove).toHaveBeenCalledOnce();
    });

    it('a press that moved exactly 8 px still starts the drag', () => {
      press(cardEl(root, 12), 'touch');
      move('touch', 8, 0);
      vi.advanceTimersByTime(350);
      expect(document.querySelector('.rb-card-helper')).not.toBeNull();
    });

    it('works without navigator.vibrate', () => {
      Object.defineProperty(navigator, 'vibrate', { value: undefined, configurable: true });
      press(cardEl(root, 12), 'touch');
      vi.advanceTimersByTime(350);
      expect(document.querySelector('.rb-card-helper')).not.toBeNull();
    });

    it('a quicker move (more than 8 px before 350 ms) is left to the browser: no drag, no preventDefault', () => {
      press(cardEl(root, 12), 'touch');
      const moved = move('touch', 9, 0);
      expect(moved.defaultPrevented).toBe(false);
      vi.advanceTimersByTime(1000);
      expect(document.querySelector('.rb-card-helper')).toBeNull();
      under = cellOf(root, 1, '');
      move('touch', 80, 90);
      document.dispatchEvent(pointer('pointerup', 80, 90, { pointerType: 'touch' }));
      expect(onMove).not.toHaveBeenCalled();
    });

    it('a release before 350 ms is a tap: no drag, its click goes through', () => {
      const link = q<HTMLAnchorElement>(cardEl(root, 12), 'a');
      press(link, 'touch');
      vi.advanceTimersByTime(200);
      link.dispatchEvent(pointer('pointerup', 0, 0, { pointerType: 'touch' }));
      vi.advanceTimersByTime(1000);
      expect(document.querySelector('.rb-card-helper')).toBeNull();
      const click = new MouseEvent('click', { bubbles: true, cancelable: true });
      link.dispatchEvent(click);
      expect(click.defaultPrevented).toBe(false);
    });

    it('pointercancel ends a pending press and a touch drag', () => {
      press(cardEl(root, 12), 'touch');
      document.dispatchEvent(pointer('pointercancel', 0, 0, { pointerType: 'touch' }));
      vi.advanceTimersByTime(1000);
      expect(document.querySelector('.rb-card-helper')).toBeNull();

      press(cardEl(root, 12), 'touch');
      vi.advanceTimersByTime(350);
      under = cellOf(root, 1, '');
      move('touch', 80, 90);
      document.dispatchEvent(pointer('pointercancel', 80, 90, { pointerType: 'touch' }));
      expect(document.querySelector('.rb-card-helper')).toBeNull();
      expect(cellOf(root, 1, '').classList.contains('rb-drop-target')).toBe(false);
      document.dispatchEvent(pointer('pointerup', 80, 90, { pointerType: 'touch' }));
      expect(ids(cellOf(root, 2, '5'))).toEqual([12]);
      expect(onMove).not.toHaveBeenCalled();
    });

    it.each([
      ['Escape', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))],
      ['window blur', () => window.dispatchEvent(new Event('blur'))],
    ])('%s cancels a touch drag', (_name, cancel) => {
      press(cardEl(root, 12), 'touch');
      vi.advanceTimersByTime(350);
      under = cellOf(root, 1, '');
      move('touch', 80, 90);
      cancel();
      expect(document.querySelector('.rb-card-helper')).toBeNull();
      document.dispatchEvent(pointer('pointerup', 80, 90, { pointerType: 'touch' }));
      expect(onMove).not.toHaveBeenCalled();
    });

    it('stops the page from scrolling (touchmove) only while a touch drag runs', () => {
      const touchMove = () => {
        const event = new Event('touchmove', { bubbles: true, cancelable: true });
        cardEl(root, 12).dispatchEvent(event);
        return event.defaultPrevented;
      };
      press(cardEl(root, 12), 'touch');
      expect(touchMove()).toBe(false);
      vi.advanceTimersByTime(350);
      expect(touchMove()).toBe(true);
      document.dispatchEvent(pointer('pointerup', 0, 0, { pointerType: 'touch' }));
      expect(touchMove()).toBe(false);
    });

    it('suppresses the context menu during a touch drag and for 1 s after it', () => {
      const contextMenu = () => {
        const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
        cardEl(root, 12).dispatchEvent(event);
        return event.defaultPrevented;
      };
      expect(contextMenu()).toBe(false);
      press(cardEl(root, 12), 'touch');
      vi.advanceTimersByTime(350);
      expect(contextMenu()).toBe(true);
      document.dispatchEvent(pointer('pointerup', 0, 0, { pointerType: 'touch' }));
      vi.advanceTimersByTime(999);
      expect(contextMenu()).toBe(true);
      vi.advanceTimersByTime(2);
      expect(contextMenu()).toBe(false);
    });

    it('a mouse drag does not suppress the context menu afterwards', () => {
      dragTo(cardEl(root, 12), cellOf(root, 1, ''));
      document.dispatchEvent(pointer('pointerup', 50, 50));
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      cardEl(root, 12).dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    });
  });

  describe('auto-scroll', () => {
    let frames: (() => void)[];
    let rootScroll: ReturnType<typeof vi.fn>;
    let windowScroll: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      engine.destroy();
      frames = [];
      rootScroll = vi.fn();
      windowScroll = vi.fn();
      // The board's horizontal scroll container (Redmine's .autoscroll around the table).
      const scroller = q(root, '.rb-kanban-scroll');
      scroller.scrollBy = rootScroll as unknown as typeof scroller.scrollBy;
      vi.spyOn(window, 'scrollBy').mockImplementation(windowScroll as unknown as typeof window.scrollBy);
      vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(
        DOMRect.fromRect({ x: 0, y: 100, width: 300, height: 400 }),
      );
      Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
      engine = attachDrag(root, {
        onMove,
        elementFromPoint: () => under,
        requestFrame: (callback) => frames.push(callback),
      });
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    const runFrame = () => {
      const pending = frames;
      frames = [];
      for (const callback of pending) callback();
    };

    it('scrolls the board near its edge, every frame, and retargets the cell under the pointer', () => {
      dragTo(cardEl(root, 12), null, 290, 300);
      runFrame();
      expect(rootScroll).toHaveBeenLastCalledWith({ left: 15, top: 0 });
      expect(windowScroll).not.toHaveBeenCalled();
      // The board moved under a still pointer: the cell under it is the new target.
      under = cellOf(root, 1, '');
      runFrame();
      expect(rootScroll).toHaveBeenCalledTimes(2);
      expect(cellOf(root, 1, '').classList.contains('rb-drop-target')).toBe(true);
    });

    it('scrolls the board when the pointer is just outside its edge, not farther', () => {
      dragTo(cardEl(root, 12), null, 330, 300);
      runFrame();
      expect(rootScroll).toHaveBeenLastCalledWith({ left: 20, top: 0 });
      document.dispatchEvent(pointer('pointermove', 341, 300));
      rootScroll.mockClear();
      runFrame();
      expect(rootScroll).not.toHaveBeenCalled();
    });

    it('scrolls the window near the viewport edge', () => {
      dragTo(cardEl(root, 12), null, 500, 795);
      runFrame();
      expect(windowScroll).toHaveBeenLastCalledWith({ left: 0, top: 18 });
      expect(rootScroll).not.toHaveBeenCalled();
    });

    it('uses the visible part of the page when it is pinch-zoomed', () => {
      const original = Object.getOwnPropertyDescriptor(window, 'visualViewport');
      Object.defineProperty(window, 'visualViewport', {
        value: { offsetLeft: 200, offsetTop: 300, width: 400, height: 300 },
        configurable: true,
      });
      try {
        // Right edge of the visible area (x 600), far from innerWidth (1000).
        dragTo(cardEl(root, 12), null, 590, 450);
        runFrame();
        expect(windowScroll).toHaveBeenLastCalledWith({ left: 15, top: 0 });
      } finally {
        if (original) Object.defineProperty(window, 'visualViewport', original);
        else Reflect.deleteProperty(window, 'visualViewport');
      }
    });

    it('does nothing away from the edges and stops after the drop', () => {
      dragTo(cardEl(root, 12), null, 150, 300);
      runFrame();
      expect(rootScroll).not.toHaveBeenCalled();
      expect(windowScroll).not.toHaveBeenCalled();
      document.dispatchEvent(pointer('pointermove', 295, 300));
      document.dispatchEvent(pointer('pointerup', 295, 300));
      runFrame();
      expect(rootScroll).not.toHaveBeenCalled();
      expect(frames).toEqual([]);
    });

    it('does not scroll before the drag started', () => {
      cardEl(root, 12).dispatchEvent(pointer('pointerdown', 290, 300));
      runFrame();
      expect(rootScroll).not.toHaveBeenCalled();
    });
  });

  it('destroy() removes the listeners', () => {
    engine.destroy();
    dragTo(cardEl(root, 12), cellOf(root, 1, ''));
    expect(document.querySelector('.rb-card-helper')).toBeNull();
  });
});
