// Drag and drop of board cards with the mouse, touch or a pen, on Pointer Events. The card moves on the page at
// once; `onMove` lets the caller save the move. One drag at a time:
// - mouse: armed (button down on an editable card) -> dragging (moved DRAG_THRESHOLD px or more);
// - touch and pen: pressed -> dragging after LONG_PRESS_MS without moving more than LONG_PRESS_SLOP px. A quicker
//   move is left to the browser (it scrolls).
// Then drop or cancel. While dragging, the board and the window scroll when the pointer nears their edges.

/** Sort key of a card in its cell: higher `rank` (priority) first, then lower `id`. */
export interface SortKey {
  rank: number;
  id: number;
}

const DRAG_THRESHOLD = 5;
const LONG_PRESS_MS = 350;
const LONG_PRESS_SLOP = 8;
/** After a touch drag, the long press may still open the context menu: it stays suppressed this long. */
const CONTEXT_MENU_SUPPRESS_MS = 1000;
const SCROLL_ZONE = 40;
const SCROLL_MAX = 20;
/** The board's horizontal scroll container around the table, inside `root`. */
const SCROLL_CONTAINER = '.rb-kanban-scroll';

/**
 * Scroll step on one axis for a pointer at `position` in a box from `start` to `end`: 0 farther than SCROLL_ZONE px
 * from both edges, else up to SCROLL_MAX px towards the nearer edge (negative towards `start`).
 */
export function edgeDelta(position: number, start: number, end: number): number {
  const speed = (distance: number): number =>
    Math.ceil((SCROLL_MAX * (SCROLL_ZONE - Math.max(0, distance))) / SCROLL_ZONE);
  if (position - start < SCROLL_ZONE) return -speed(position - start);
  if (end - position < SCROLL_ZONE) return speed(end - position);
  return 0;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Scroll step on both axes for a pointer at (x, y) in `box`. */
export function autoScrollDelta(x: number, y: number, box: Box): { dx: number; dy: number } {
  return { dx: edgeDelta(x, box.left, box.right), dy: edgeDelta(y, box.top, box.bottom) };
}

const comesBefore = (a: SortKey, b: SortKey): boolean => (a.rank !== b.rank ? a.rank > b.rank : a.id < b.id);

/** Index at which `card` goes among the sorted `others` (which do not include it). */
export function insertIndex(card: SortKey, others: readonly SortKey[]): number {
  const index = others.findIndex((other) => comesBefore(card, other));
  return index < 0 ? others.length : index;
}

const number = (value: string | undefined): number => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isNaN(parsed) ? 0 : parsed;
};

const sortKey = (card: HTMLElement): SortKey => ({
  rank: number(card.dataset['priorityRank']),
  id: number(card.dataset['issueId']),
});

const cardsIn = (cell: Element): HTMLElement[] =>
  [...cell.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el.classList.contains('rb-card'));

/** Moves `card` into `cell` at its sorted position. */
export function insertSorted(card: HTMLElement, cell: HTMLElement): void {
  const others = cardsIn(cell).filter((other) => other !== card);
  const next = others[insertIndex(sortKey(card), others.map(sortKey))];
  cell.insertBefore(card, next ?? null);
}

/** Sets each column's count to the number of cards in its cells. */
export function updateCounts(root: ParentNode): void {
  for (const column of root.querySelectorAll<HTMLElement>('th.rb-column')) {
    const status = column.dataset['statusId'];
    let count = 0;
    for (const cell of root.querySelectorAll<HTMLElement>('td.rb-cell')) {
      if (cell.dataset['statusId'] === status) count += cardsIn(cell).length;
    }
    const badge = column.querySelector('.rb-count');
    if (badge) badge.textContent = String(count);
  }
}

export type ElementFromPoint = (x: number, y: number) => Element | null;

/** The board cell under (x, y) where `card` can be dropped: inside `root`, not the card's own cell; else null. */
export function cellAt(
  root: HTMLElement,
  card: HTMLElement,
  x: number,
  y: number,
  elementFromPoint: ElementFromPoint,
): HTMLElement | null {
  const cell = elementFromPoint(x, y)?.closest<HTMLElement>('td.rb-cell') ?? null;
  if (!cell || !root.contains(cell) || cell === card.closest('td.rb-cell')) return null;
  return cell;
}

export interface DragOptions {
  /** Called after a card was dropped on another cell and moved there. */
  onMove: (card: HTMLElement, from: HTMLElement, to: HTMLElement) => void;
  /** Called when a drag starts (the card begins to follow the pointer). */
  onStart?: () => void;
  /** Defaults to `document.elementFromPoint`; tests inject their own. */
  elementFromPoint?: ElementFromPoint;
  /** Defaults to `requestAnimationFrame`; tests inject their own. */
  requestFrame?: (callback: () => void) => number;
}

export interface DragEngine {
  destroy(): void;
}

interface Drag {
  card: HTMLElement;
  pointerId: number;
  /** Touch or pen: the drag starts after a long press. */
  touch: boolean;
  /** The long-press timer of a touch drag that has not started. */
  timer: number | null;
  startX: number;
  startY: number;
  x: number;
  y: number;
  offsetX: number;
  offsetY: number;
  started: boolean;
  helper: HTMLElement | null;
  target: HTMLElement | null;
}

const isEscape = (event: KeyboardEvent): boolean => event.key === 'Escape' || event.key === 'Esc';

/**
 * Lets the mouse, touch or a pen drag `.rb-card[data-editable="true"]` cards (not while `rb-card-saving`) between
 * the `td.rb-cell` cells inside `root`.
 */
export function attachDrag(root: HTMLElement, options: DragOptions): DragEngine {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? window;
  const elementFromPoint: ElementFromPoint = options.elementFromPoint ?? ((x, y) => doc.elementFromPoint(x, y));
  const requestFrame = options.requestFrame ?? ((callback: () => void) => win.requestAnimationFrame(callback));
  let drag: Drag | null = null;
  let frame: number | null = null;
  // Until then (Date.now()), the context menu a touch long press opens is suppressed.
  let suppressContextMenuUntil = 0;
  let suppressClick = false;
  // Pointer of a drag cancelled while the button was down: its release must not click the link it started on.
  let cancelledPointerId: number | null = null;

  const cardFor = (target: EventTarget | null): HTMLElement | null => {
    if (!(target instanceof Element)) return null;
    const card = target.closest<HTMLElement>('.rb-card');
    if (!card || !root.contains(card) || !card.closest('td.rb-cell')) return null;
    // A card waiting for its save stays put until Redmine answers.
    return card.dataset['editable'] === 'true' && !card.classList.contains('rb-card-saving') ? card : null;
  };

  const setTarget = (cell: HTMLElement | null): void => {
    if (!drag || drag.target === cell) return;
    drag.target?.classList.remove('rb-drop-target');
    drag.target = cell;
    cell?.classList.add('rb-drop-target');
  };

  const follow = (x: number, y: number): void => {
    if (!drag?.helper) return;
    drag.x = x;
    drag.y = y;
    drag.helper.style.left = `${x - drag.offsetX}px`;
    drag.helper.style.top = `${y - drag.offsetY}px`;
    setTarget(cellAt(root, drag.card, x, y, elementFromPoint));
  };

  const start = (current: Drag): void => {
    const { card } = current;
    const rect = card.getBoundingClientRect();
    current.started = true;
    // A picture of the card, not a second card of the same issue: no id, no data-* attributes.
    const helper = card.cloneNode(true) as HTMLElement;
    helper.removeAttribute('id');
    for (const name of helper.getAttributeNames()) {
      if (name.startsWith('data-')) helper.removeAttribute(name);
    }
    helper.classList.add('rb-card-helper');
    helper.setAttribute('aria-hidden', 'true');
    Object.assign(helper.style, { position: 'fixed', width: `${rect.width}px`, boxSizing: 'border-box' });
    // Inside the root, so the board's card styles apply; position: fixed takes it out of the layout.
    root.append(helper);
    current.helper = helper;
    card.classList.add('rb-dragging');
    doc.body.classList.add('rb-kanban-dragging');
    try {
      card.setPointerCapture(current.pointerId);
    } catch {
      // The pointer is already gone (released between events): pointerup ends the drag.
    }
    frame = requestFrame(autoScroll);
    options.onStart?.();
  };

  // Every frame of a drag: scroll the board (its scroll container, then `root`), then the window, when the pointer
  // is near their edges. A board box only while the pointer is over it or less than SCROLL_ZONE px outside. The cell under a still pointer changes when something scrolled.
  const autoScroll = (): void => {
    frame = null;
    const current = drag;
    if (!current?.started) return;
    const { x, y } = current;
    let scrolled = false;
    for (const box of [...root.querySelectorAll<HTMLElement>(SCROLL_CONTAINER), root]) {
      const rect = box.getBoundingClientRect();
      // Over the box or just outside it (the board's padding, the screen edge beyond it).
      const near =
        x >= rect.left - SCROLL_ZONE &&
        x <= rect.right + SCROLL_ZONE &&
        y >= rect.top - SCROLL_ZONE &&
        y <= rect.bottom + SCROLL_ZONE;
      if (!near) continue;
      const { dx, dy } = autoScrollDelta(x, y, rect);
      if (dx !== 0 || dy !== 0) {
        box.scrollBy({ left: dx, top: dy });
        scrolled = true;
      }
    }
    const view = autoScrollDelta(x, y, visibleArea());
    if (view.dx !== 0 || view.dy !== 0) {
      win.scrollBy({ left: view.dx, top: view.dy });
      scrolled = true;
    }
    if (scrolled) follow(x, y);
    frame = requestFrame(autoScroll);
  };

  // The part of the page on screen, in client coordinates: smaller than the window while pinch-zoomed.
  const visibleArea = (): Box => {
    const visual = win.visualViewport;
    if (!visual) return { left: 0, top: 0, right: win.innerWidth, bottom: win.innerHeight };
    const left = visual.offsetLeft;
    const top = visual.offsetTop;
    return { left, top, right: left + visual.width, bottom: top + visual.height };
  };

  // The long press of a touch or pen drag is over: start the drag where the pointer is now.
  const startLongPress = (current: Drag): void => {
    current.timer = null;
    if (drag !== current) return;
    start(current);
    try {
      win.navigator.vibrate?.(10);
    } catch {
      // Vibration is a hint only.
    }
    follow(current.x, current.y);
  };

  const end = (): void => {
    const current = drag;
    drag = null;
    if (current?.timer !== null && current?.timer !== undefined) win.clearTimeout(current.timer);
    if (!current?.started) return;
    if (frame !== null) win.cancelAnimationFrame(frame);
    frame = null;
    if (current.touch) suppressContextMenuUntil = Date.now() + CONTEXT_MENU_SUPPRESS_MS;
    current.target?.classList.remove('rb-drop-target');
    current.helper?.remove();
    current.card.classList.remove('rb-dragging');
    doc.body.classList.remove('rb-kanban-dragging');
    if (current.card.hasPointerCapture?.(current.pointerId)) current.card.releasePointerCapture(current.pointerId);
  };

  // The click that follows a release (if any) comes right after pointerup; forget it on the next tick.
  const suppressNextClick = (): void => {
    suppressClick = true;
    win.setTimeout(() => {
      suppressClick = false;
    }, 0);
  };

  // `buttonDown`: the release is still to come on this page (Escape), so its click is swallowed. Not after a blur
  // or a release the page did not see: no pointerup follows, and the next unrelated click must work.
  const cancel = (buttonDown = false): void => {
    if (!drag) return;
    if (buttonDown && drag.started) cancelledPointerId = drag.pointerId;
    end();
  };
  const onBlur = (): void => cancel();

  const onDown = (event: PointerEvent): void => {
    // A new press: whatever release was expected after a cancel did not come.
    cancelledPointerId = null;
    const touch = event.pointerType === 'touch' || event.pointerType === 'pen';
    if (drag || !(touch || event.pointerType === 'mouse') || !event.isPrimary || event.button !== 0) return;
    const card = cardFor(event.target);
    if (!card) return;
    const rect = card.getBoundingClientRect();
    suppressClick = false;
    // The grab point is measured now, so a scroll before the drag starts does not move it.
    const current: Drag = {
      card,
      pointerId: event.pointerId,
      touch,
      timer: null,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      started: false,
      helper: null,
      target: null,
    };
    drag = current;
    if (touch) current.timer = win.setTimeout(() => startLongPress(current), LONG_PRESS_MS);
  };

  const onMoveEvent = (event: PointerEvent): void => {
    const current = drag;
    if (!current || event.pointerId !== current.pointerId) return;
    // The button was released where we did not see it (outside the window, context menu): no drag.
    if ((event.buttons & 1) === 0) {
      cancel();
      return;
    }
    if (!current.started) {
      const moved = Math.hypot(event.clientX - current.startX, event.clientY - current.startY);
      if (current.touch) {
        // A quicker move is a scroll: leave it to the browser.
        if (moved > LONG_PRESS_SLOP) end();
        else {
          current.x = event.clientX;
          current.y = event.clientY;
        }
        return;
      }
      if (moved < DRAG_THRESHOLD) return;
      start(current);
    }
    event.preventDefault();
    follow(event.clientX, event.clientY);
  };

  const onUp = (event: PointerEvent): void => {
    if (cancelledPointerId !== null && event.pointerId === cancelledPointerId) {
      cancelledPointerId = null;
      suppressNextClick();
      return;
    }
    const current = drag;
    if (!current || event.pointerId !== current.pointerId) return;
    if (!current.started) {
      end();
      return;
    }
    // The cell where the button is released (the last move may not have reached it).
    setTarget(cellAt(root, current.card, event.clientX, event.clientY, elementFromPoint));
    const { card, target } = current;
    const from = card.closest<HTMLElement>('td.rb-cell');
    end();
    suppressNextClick();
    if (!target || !from) return;
    insertSorted(card, target);
    updateCounts(root);
    options.onMove(card, from, target);
  };

  // No text selection and no native link drag from a card.
  const onMouseDown = (event: MouseEvent): void => {
    if (event.button === 0 && cardFor(event.target)) event.preventDefault();
  };
  const onDragStart = (event: DragEvent): void => {
    if (cardFor(event.target)) event.preventDefault();
  };
  const onPointerCancel = (event: PointerEvent): void => {
    if (drag && event.pointerId === drag.pointerId) cancel();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (drag && isEscape(event)) cancel(true);
  };
  // Once a touch drag runs, the finger moves the card, not the page.
  const onTouchMove = (event: TouchEvent): void => {
    if (drag?.started && drag.touch && event.cancelable) event.preventDefault();
  };
  // A long press opens the context menu (or a link preview) on touch screens.
  const onContextMenu = (event: MouseEvent): void => {
    if ((drag?.touch && drag.started) || Date.now() < suppressContextMenuUntil) event.preventDefault();
  };
  const onSelectStart = (event: Event): void => {
    if (drag) event.preventDefault();
  };
  // After a drag, the click that ends it must not follow the subject link.
  const onClick = (event: MouseEvent): void => {
    if (!suppressClick) return;
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  };

  doc.addEventListener('pointerdown', onDown, true);
  root.addEventListener('mousedown', onMouseDown);
  root.addEventListener('dragstart', onDragStart);
  doc.addEventListener('pointermove', onMoveEvent);
  doc.addEventListener('pointerup', onUp);
  doc.addEventListener('pointercancel', onPointerCancel);
  doc.addEventListener('keydown', onKeyDown);
  doc.addEventListener('selectstart', onSelectStart);
  doc.addEventListener('touchmove', onTouchMove, { passive: false });
  doc.addEventListener('contextmenu', onContextMenu, true);
  doc.addEventListener('click', onClick, true);
  win.addEventListener('blur', onBlur);

  return {
    destroy(): void {
      cancel();
      doc.removeEventListener('pointerdown', onDown, true);
      root.removeEventListener('mousedown', onMouseDown);
      root.removeEventListener('dragstart', onDragStart);
      doc.removeEventListener('pointermove', onMoveEvent);
      doc.removeEventListener('pointerup', onUp);
      doc.removeEventListener('pointercancel', onPointerCancel);
      doc.removeEventListener('keydown', onKeyDown);
      doc.removeEventListener('selectstart', onSelectStart);
      doc.removeEventListener('touchmove', onTouchMove);
      doc.removeEventListener('contextmenu', onContextMenu, true);
      doc.removeEventListener('click', onClick, true);
      win.removeEventListener('blur', onBlur);
    },
  };
}
