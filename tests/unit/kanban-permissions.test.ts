import { describe, expect, it } from 'vitest';
import { canAddIssues, canEditIssue, roleIdsFor } from '../../src/features/kanban/permissions';
import type { CurrentUser } from '../../src/lib/redmine/endpoints';

const user = (attrs: Partial<CurrentUser> = {}): CurrentUser => ({
  id: 5,
  name: 'Alice Demo',
  login: 'alice',
  admin: false,
  memberships: [
    { projectId: 1, roleIds: [4] },
    { projectId: 2, roleIds: [5, 6] },
    { projectId: 3, roleIds: [7] },
  ],
  ...attrs,
});
const roles = new Map<number, readonly string[]>([
  [4, ['view_issues', 'edit_issues']],
  [5, ['view_issues', 'add_issue_notes']],
  [6, ['edit_own_issues']],
  [7, ['view_issues']],
]);
const issue = (projectId: number, authorId = 1) => ({ projectId, author: { id: authorId, name: 'Someone' } });

describe('roleIdsFor', () => {
  it('lists the user role ids in the given projects, once each', () => {
    expect(roleIdsFor(user(), [1, 2, 99])).toEqual([4, 5, 6]);
    expect(roleIdsFor(user({ memberships: [{ projectId: 1, roleIds: [4] }, { projectId: 2, roleIds: [4] }] }), [1, 2])).toEqual([4]);
  });
});

describe('canEditIssue', () => {
  it('lets an administrator edit everything, also outside their projects', () => {
    expect(canEditIssue({ user: user({ admin: true, memberships: [] }), roles: new Map() }, issue(42))).toBe(true);
  });

  it('lets a role with edit_issues edit any issue of that project', () => {
    expect(canEditIssue({ user: user(), roles }, issue(1))).toBe(true);
  });

  it('lets edit_own_issues edit only issues the user wrote', () => {
    expect(canEditIssue({ user: user(), roles }, issue(2, 1))).toBe(false);
    expect(canEditIssue({ user: user(), roles }, issue(2, 5))).toBe(true);
  });

  it('refuses without an edit permission, without a membership, or for an unknown role', () => {
    expect(canEditIssue({ user: user(), roles }, issue(3, 5))).toBe(false);
    expect(canEditIssue({ user: user(), roles }, issue(99, 5))).toBe(false);
    expect(canEditIssue({ user: user(), roles: new Map() }, issue(1))).toBe(false);
  });
});

describe('canAddIssues', () => {
  it('lets an administrator add issues to any project', () => {
    expect(canAddIssues({ user: user({ admin: true, memberships: [] }), roles: new Map() }, 9)).toBe(true);
  });

  it('needs a role with add_issues in that project', () => {
    const adding = new Map(roles).set(6, ['add_issues']);
    expect(canAddIssues({ user: user(), roles: adding }, 2)).toBe(true);
    expect(canAddIssues({ user: user(), roles: adding }, 1)).toBe(false);
    expect(canAddIssues({ user: user(), roles: adding }, 9)).toBe(false);
  });
});
