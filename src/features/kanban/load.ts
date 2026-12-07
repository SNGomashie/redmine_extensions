// Loads the issues a board shows: open issues, plus issues closed in the last <n> days (none for 0).
import type { RedmineClient } from '../../lib/redmine/client';
import { fetchIssues, type Issue, type IssueParams } from '../../lib/redmine/endpoints';

export interface BoardFilters {
  trackerId?: number | string;
  versionId?: number | string;
  /** A principal id, or `me` (Redmine adds the user's groups). */
  assigneeId?: number | string;
}

export async function loadBoardIssues(
  client: RedmineClient,
  projectId: string | number,
  filters: BoardFilters,
  /** How many days a closed issue stays on the board; `0` shows none. */
  closedDays: number,
): Promise<Issue[]> {
  // No `subproject_id`: subprojects follow Redmine's own "display subprojects issues" default.
  const common: IssueParams = {
    project_id: String(projectId),
    tracker_id: filters.trackerId,
    fixed_version_id: filters.versionId,
    assigned_to_id: filters.assigneeId,
  };
  const [open, closed] = await Promise.all([
    fetchIssues(client, { ...common, status_id: 'open' }),
    closedDays > 0
      ? fetchIssues(client, { ...common, status_id: 'closed', closed_on: `>t-${closedDays}` })
      : Promise.resolve([]),
  ]);
  // An issue closed between the two requests can come back from both: the closed copy is the newer one.
  const byId = new Map<number, Issue>();
  for (const issue of [...closed, ...open]) if (!byId.has(issue.id)) byId.set(issue.id, issue);
  return [...byId.values()];
}
