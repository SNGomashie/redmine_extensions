// The "Kanban" tab in Redmine's project menu, right after "Issues".
import { h } from '../../lib/dom';
import { t } from '../../lib/i18n';
import { boardUrlFromIssues } from '../../lib/route';
import type { FeatureContext } from '../types';

// On narrow screens Redmine's responsive.js moves the menu list into the flyout `.js-project-menu` on DOM ready,
// which can run before this script.
const MENUS = ['#main-menu', '.js-project-menu'];

export function insertKanbanTab({ site, route, document }: FeatureContext): void {
  const issues = document.querySelector<HTMLAnchorElement>(MENUS.map((m) => `${m} a.issues`).join(', '));
  const item = issues?.closest('li');
  if (!issues || !item || document.querySelector(MENUS.map((m) => `${m} a.rb-kanban`).join(', '))) return;
  // `href` resolves the tab's link against the page, so sub-paths are kept.
  const href = boardUrlFromIssues(issues.href, site);
  if (href === null) return;
  const onBoard = route?.view === 'kanban';
  const tab = h('a', { class: onBoard ? 'rb-kanban selected' : 'rb-kanban', href }, t('kanban_tab'));
  if (onBoard) issues.classList.remove('selected');
  item.after(h('li', {}, tab));
}
