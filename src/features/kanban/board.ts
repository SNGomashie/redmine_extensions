// Pure board model: columns (statuses), lanes (assignees) and cells (lane × status → cards). No DOM, no chrome.*.
import type {
  IdName,
  Issue,
  IssuePriority,
  IssueStatus,
  Membership,
  Principal,
} from '../../lib/redmine/endpoints';
import { applyStatusOrder } from './status-order';

export interface Card {
  id: number;
  subject: string;
  projectId: number;
  tracker: IdName;
  status: IssueStatus;
  /** `rank`: index in the priorities list (higher = more urgent); -1 for a priority not in the list. */
  priority: IdName & { rank: number };
  assignee?: Principal;
  author: IdName;
  description: string;
  startDate: string | null;
  dueDate: string | null;
  doneRatio: number;
  updatedOn: string;
  version?: IdName;
  category?: IdName;
  estimatedHours?: number;
  /** Absent when the API leaves it out (no permission to view time entries). */
  spentHours?: number;
  isClosed: boolean;
}

export interface Column {
  status: IssueStatus;
  count: number;
}

export interface Lane {
  /** `principal:<id>`, or `none` for the Unassigned lane. */
  key: string;
  /** `null` for the Unassigned lane. */
  assignee: Principal | null;
}

export interface Board {
  columns: Column[];
  lanes: Lane[];
  /** Keyed by `cellKey(lane.key, status.id)`; every lane × column pair has an entry. */
  cells: ReadonlyMap<string, readonly Card[]>;
}

export interface BoardInput {
  /** In API order (Redmine's position order). */
  statuses: readonly IssueStatus[];
  /** In API order: lowest priority first. */
  priorities: readonly IssuePriority[];
  issues: readonly Issue[];
  memberships: readonly Membership[];
  hiddenStatusIds: readonly number[];
  /** Column order as status ids (see `applyStatusOrder`); absent: Redmine's order. */
  statusOrder?: readonly number[];
}

export const UNASSIGNED_LANE = 'none';

export const laneKey = (assignee: IdName | undefined | null): string =>
  assignee ? `principal:${assignee.id}` : UNASSIGNED_LANE;

export const cellKey = (lane: string, statusId: number): string => `${lane}|${statusId}`;

export function cardsAt(board: Board, lane: string, statusId: number): readonly Card[] {
  return board.cells.get(cellKey(lane, statusId)) ?? [];
}

const byName = (a: Principal, b: Principal): number => a.name.localeCompare(b.name) || a.id - b.id;

function laneOrder(a: Lane, b: Lane): number {
  if (!a.assignee || !b.assignee) return (a.assignee ? 0 : 1) - (b.assignee ? 0 : 1);
  if (a.assignee.type !== b.assignee.type) return a.assignee.type === 'user' ? -1 : 1;
  return byName(a.assignee, b.assignee);
}

const cardOrder = (a: Card, b: Card): number => b.priority.rank - a.priority.rank || a.id - b.id;

export function buildBoard(input: BoardInput): Board {
  const hidden = new Set(input.hiddenStatusIds);
  const visible = applyStatusOrder(input.statuses, input.statusOrder).filter((status) => !hidden.has(status.id));
  const visibleIds = new Set(visible.map((status) => status.id));
  const rank = new Map(input.priorities.map((priority, index) => [priority.id, index]));
  const types = new Map(input.memberships.map((m) => [m.principal.id, m.principal.type]));

  const lanes = new Map<string, Lane>();
  const cards = new Map<string, Card[]>();
  const counts = new Map<number, number>();

  for (const issue of input.issues) {
    if (!visibleIds.has(issue.status.id)) continue;
    const card = toCard(issue, rank.get(issue.priority.id) ?? -1, types);
    const lane = laneKey(card.assignee);
    if (!lanes.has(lane)) lanes.set(lane, { key: lane, assignee: card.assignee ?? null });
    const key = cellKey(lane, issue.status.id);
    const list = cards.get(key);
    if (list) list.push(card);
    else cards.set(key, [card]);
    counts.set(issue.status.id, (counts.get(issue.status.id) ?? 0) + 1);
  }

  // The Unassigned lane stays, even empty, so a card can always be dragged away from its assignee.
  if (lanes.size > 0 && !lanes.has(UNASSIGNED_LANE)) lanes.set(UNASSIGNED_LANE, { key: UNASSIGNED_LANE, assignee: null });
  const orderedLanes = [...lanes.values()].sort(laneOrder);
  const cells = new Map<string, readonly Card[]>();
  for (const lane of orderedLanes) {
    for (const status of visible) {
      const key = cellKey(lane.key, status.id);
      cells.set(key, (cards.get(key) ?? []).sort(cardOrder));
    }
  }
  return {
    columns: visible.map((status) => ({ status, count: counts.get(status.id) ?? 0 })),
    lanes: orderedLanes,
    cells,
  };
}

function toCard(issue: Issue, rank: number, types: ReadonlyMap<number, Principal['type']>): Card {
  const card: Card = {
    id: issue.id,
    subject: issue.subject,
    projectId: issue.projectId,
    tracker: issue.tracker,
    status: issue.status,
    priority: { ...issue.priority, rank },
    author: issue.author,
    description: issue.description,
    startDate: issue.startDate,
    dueDate: issue.dueDate,
    doneRatio: issue.doneRatio,
    updatedOn: issue.updatedOn,
    isClosed: issue.status.isClosed,
  };
  // An assignee missing from the memberships (former member, inherited) counts as a user.
  if (issue.assignee) card.assignee = { ...issue.assignee, type: types.get(issue.assignee.id) ?? 'user' };
  if (issue.version) card.version = issue.version;
  if (issue.category) card.category = issue.category;
  if (issue.estimatedHours !== undefined) card.estimatedHours = issue.estimatedHours;
  if (issue.spentHours !== undefined) card.spentHours = issue.spentHours;
  return card;
}
