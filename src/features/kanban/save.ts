// Saving a card move: re-read the issue (conflict check), PUT status + assignee, re-read and compare (Redmine drops
// values the workflow or the user's permissions do not allow, and still answers 204). No DOM.
import { RedmineError, type RedmineClient } from '../../lib/redmine/client';
import { fetchIssue, updateIssue, type Issue } from '../../lib/redmine/endpoints';

export interface Move {
  issueId: number;
  /** `updated_on` of the issue when the board loaded it (or last saved it). */
  updatedOn: string;
  statusId: number;
  /** `null`: the Unassigned lane. */
  assigneeId: number | null;
}

export type SaveFailure = 'forbidden' | 'not_found' | 'network' | 'failed';

export type SaveResult =
  | { ok: true; issue: Issue }
  /** Someone changed the issue after the board loaded it: nothing was saved. */
  | { ok: false; reason: 'conflict'; issue: Issue }
  /** Saved, but Redmine kept another status or assignee: `issue` is what it has now. */
  | { ok: false; reason: 'not_accepted'; issue: Issue }
  /** 422: Redmine's own messages. */
  | { ok: false; reason: 'invalid'; messages: string[] }
  /** The PUT went out, but its answer or the re-read was lost: Redmine may have saved the move. */
  | { ok: false; reason: 'unknown' }
  | { ok: false; reason: SaveFailure };

const matches = (issue: Issue, move: Move): boolean =>
  issue.status.id === move.statusId && (issue.assignee?.id ?? null) === move.assigneeId;

function failure(error: unknown): SaveResult {
  if (!(error instanceof RedmineError)) return { ok: false, reason: 'failed' };
  if (error.kind === 'unprocessable' && error.messages.length > 0) {
    return { ok: false, reason: 'invalid', messages: [...error.messages] };
  }
  if (error.kind === 'forbidden') return { ok: false, reason: 'forbidden' };
  if (error.kind === 'not_found') return { ok: false, reason: 'not_found' };
  if (error.kind === 'network') return { ok: false, reason: 'network' };
  return { ok: false, reason: 'failed' };
}

export async function saveMove(client: RedmineClient, move: Move): Promise<SaveResult> {
  try {
    const before = await fetchIssue(client, move.issueId);
    if (before.updatedOn !== move.updatedOn) return { ok: false, reason: 'conflict', issue: before };
    try {
      await updateIssue(client, move.issueId, { statusId: move.statusId, assignedToId: move.assigneeId });
    } catch (error) {
      // An HTTP answer is a definite "no"; a lost answer is not.
      if (error instanceof RedmineError && error.kind === 'network') return { ok: false, reason: 'unknown' };
      throw error;
    }
    let after: Issue;
    try {
      after = await fetchIssue(client, move.issueId);
    } catch {
      return { ok: false, reason: 'unknown' };
    }
    return matches(after, move) ? { ok: true, issue: after } : { ok: false, reason: 'not_accepted', issue: after };
  } catch (error) {
    return failure(error);
  }
}
