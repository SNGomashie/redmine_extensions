// What a drop does on the board: the card shows as saving, the move is saved, and a failure puts the card back
// (or where Redmine has the issue now) with a message in a flash above the board.
import { h } from '../../lib/dom';
import { t } from '../../lib/i18n';
import { insertSorted, updateCounts } from './drag';
import type { Move, SaveResult } from './save';

export const FLASH_ID = 'rb-kanban-flash';

export interface MoveSaverOptions {
  /** `#rb-kanban`: holds the cells, the counts and the flash. */
  root: HTMLElement;
  save: (move: Move) => Promise<SaveResult>;
  /** Board URL for the "Reload the board" link. */
  reloadUrl: string;
}

type Failure = Extract<SaveResult, { ok: false }>;

function message(result: Failure, reloadUrl: string): (string | Node)[] {
  switch (result.reason) {
    case 'conflict':
      return [t('kanban_move_conflict'), ' ', h('a', { href: reloadUrl }, t('kanban_move_reload'))];
    case 'unknown':
      return [t('kanban_move_unknown'), ' ', h('a', { href: reloadUrl }, t('kanban_move_reload'))];
    case 'not_accepted':
      return [t('kanban_move_not_accepted')];
    case 'invalid':
      return [result.messages.join(', ')];
    case 'forbidden':
      return [t('kanban_move_forbidden')];
    case 'not_found':
      return [t('kanban_move_not_found')];
    case 'network':
      return [t('kanban_move_network')];
    case 'failed':
      return [t('kanban_move_failed')];
  }
}

const cellId = (value: number | undefined): string => (value === undefined ? '' : String(value));

export interface MoveSaver {
  (card: HTMLElement, from: HTMLElement, to: HTMLElement): Promise<void>;
  /** Resolves once every save in flight has its answer (before the board is rebuilt from Redmine). */
  idle(): Promise<void>;
}

/** Returns the drag engine's `onMove`: saves the drop and settles the card when Redmine answers. */
export function moveSaver(options: MoveSaverOptions): MoveSaver {
  const { root, save, reloadUrl } = options;
  const inFlight = new Set<Promise<void>>();

  // The flash names the issue it is about: a later success of another card leaves it alone.
  const showFlash = (issueId: number, parts: (string | Node)[]): void => {
    const flash = h('div', { id: FLASH_ID, class: 'flash error', role: 'alert', 'data-issue-id': issueId }, ...parts);
    const old = root.querySelector(`#${FLASH_ID}`);
    if (old) old.replaceWith(flash);
    else root.prepend(flash);
  };
  const clearFlash = (issueId: number): void => {
    const flash = root.querySelector<HTMLElement>(`#${FLASH_ID}`);
    if (flash?.dataset['issueId'] === String(issueId)) flash.remove();
  };

  /** The board cell of the issue's status and assignee, if the board shows one. */
  const cellFor = (statusId: number, assigneeId: number | undefined): HTMLElement | null => {
    for (const cell of root.querySelectorAll<HTMLElement>('td.rb-cell')) {
      if (cell.dataset['statusId'] === String(statusId) && cell.dataset['assigneeId'] === cellId(assigneeId)) {
        return cell;
      }
    }
    return null;
  };

  const settle = async (card: HTMLElement, from: HTMLElement, to: HTMLElement): Promise<void> => {
    const assignee = to.dataset['assigneeId'] ?? '';
    const move: Move = {
      issueId: Number(card.dataset['issueId']),
      updatedOn: card.dataset['updatedOn'] ?? '',
      statusId: Number(to.dataset['statusId']),
      assigneeId: assignee === '' ? null : Number(assignee),
    };
    card.classList.add('rb-card-saving');
    let result: SaveResult;
    try {
      result = await save(move);
    } catch {
      result = { ok: false, reason: 'failed' };
    }
    card.classList.remove('rb-card-saving');
    if (result.ok) {
      card.dataset['updatedOn'] = result.issue.updatedOn;
      clearFlash(move.issueId);
      return;
    }
    if (result.reason === 'unknown') {
      // Redmine may have the move: the card stays where it was dropped, with the old updated_on, so the next drop
      // of it reports a conflict rather than acting on a guess.
      showFlash(move.issueId, message(result, reloadUrl));
      return;
    }
    // After a partial save the card goes where Redmine has the issue now, with its new updated_on. Elsewhere it
    // goes back with the old updated_on, so the next drop reports the conflict instead of acting on stale data.
    const actual = result.reason === 'not_accepted' ? cellFor(result.issue.status.id, result.issue.assignee?.id) : null;
    if (actual && result.reason === 'not_accepted') {
      insertSorted(card, actual);
      card.dataset['updatedOn'] = result.issue.updatedOn;
    } else {
      insertSorted(card, from);
    }
    updateCounts(root);
    showFlash(move.issueId, message(result, reloadUrl));
  };
  const onMove = (card: HTMLElement, from: HTMLElement, to: HTMLElement): Promise<void> => {
    const done = settle(card, from, to);
    inFlight.add(done);
    const forget = (): void => {
      inFlight.delete(done);
    };
    done.then(forget, forget);
    return done;
  };
  return Object.assign(onMove, {
    idle: async (): Promise<void> => {
      while (inFlight.size > 0) await Promise.allSettled([...inFlight]);
    },
  });
}
