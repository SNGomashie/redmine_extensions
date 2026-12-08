// "May this user edit this issue?" from roles: a hint that decides which cards can be dragged. Redmine's answer
// to the save rules (per-tracker permissions and the Non-member role are not in the API). Pure: no DOM, no chrome.*.
import type { CurrentUser, IdName } from '../../lib/redmine/endpoints';

export interface EditContext {
  user: CurrentUser;
  /** Permissions by role id, for the roles the user has in the board's projects. */
  roles: ReadonlyMap<number, readonly string[]>;
}

/** The user's role ids in the given projects, each once. */
export function roleIdsFor(user: CurrentUser, projectIds: Iterable<number>): number[] {
  const projects = new Set(projectIds);
  const ids = new Set<number>();
  for (const membership of user.memberships) {
    if (projects.has(membership.projectId)) membership.roleIds.forEach((id) => ids.add(id));
  }
  return [...ids];
}

/** Administrator; or a role in the issue's project with `edit_issues`, or `edit_own_issues` for an issue they wrote. */
export function canEditIssue(context: EditContext, issue: { projectId: number; author: IdName }): boolean {
  const { user, roles } = context;
  if (user.admin) return true;
  const own = issue.author.id === user.id;
  return roleIdsFor(user, [issue.projectId]).some((id) => {
    const permissions = roles.get(id) ?? [];
    return permissions.includes('edit_issues') || (own && permissions.includes('edit_own_issues'));
  });
}

/** Administrator, or a role in the project with `add_issues`: whether the board offers "New issue". */
export function canAddIssues(context: EditContext, projectId: number): boolean {
  if (context.user.admin) return true;
  return roleIdsFor(context.user, [projectId]).some((id) => (context.roles.get(id) ?? []).includes('add_issues'));
}
