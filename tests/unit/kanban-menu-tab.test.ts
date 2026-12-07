// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { h } from '../../src/lib/dom';
import { kanban } from '../../src/features/kanban/index';
import { parseRoute } from '../../src/lib/route';
import { installChromeFake, uninstallChromeFake } from './fakes/chrome';

const SITE = 'https://example.com/redmine';

function menu(issuesHref: string | null): void {
  const item = (cls: string, href: string, text: string): HTMLLIElement => h('li', {}, h('a', { class: cls, href }, text));
  const list = h(
    'ul',
    {},
    item('overview', 'https://example.com/redmine/projects/demo', 'Overview'),
    issuesHref === null ? null : item('issues selected', issuesHref, 'Issues'),
    item('gantt', 'https://example.com/redmine/projects/demo/issues/gantt', 'Gantt'),
  );
  document.body.replaceChildren(h('div', { id: 'main-menu', class: 'tabs' }, list));
}

describe('Kanban menu tab', () => {
  beforeEach(() => {
    installChromeFake();
  });
  afterEach(() => {
    uninstallChromeFake();
    document.body.replaceChildren();
  });

  const tabs = (): string[] =>
    [...document.querySelectorAll('#main-menu > ul > li > a')].map((a) => a.className.split(' ')[0] ?? '');

  it('is inserted right after Issues and links to the board route built from the Issues tab', () => {
    menu('https://example.com/redmine/projects/demo/issues');
    kanban.decorate?.({ site: SITE, route: null, document });
    expect(tabs()).toEqual(['overview', 'issues', 'rb-kanban', 'gantt']);
    const tab = document.querySelector<HTMLAnchorElement>('a.rb-kanban')!;
    expect(tab.getAttribute('href')).toBe('https://example.com/redmine/projects/demo/issues?rb_view=kanban');
    expect(tab.textContent).toBe('kanban_tab');
    expect(tab.classList.contains('selected')).toBe(false);
    expect(document.querySelector('a.issues')!.classList.contains('selected')).toBe(true);
  });

  it('is selected on the board route, and Issues is not', () => {
    menu('https://example.com/redmine/projects/demo/issues');
    const route = parseRoute('https://example.com/redmine/projects/demo/issues?rb_view=kanban', SITE);
    kanban.decorate?.({ site: SITE, route, document });
    expect(document.querySelector('a.rb-kanban')!.classList.contains('selected')).toBe(true);
    expect(document.querySelector('a.issues')!.classList.contains('selected')).toBe(false);
  });

  it('is not added without an Issues tab, or when Issues is not a project issue list', () => {
    menu(null);
    kanban.decorate?.({ site: SITE, route: null, document });
    expect(document.querySelector('.rb-kanban')).toBeNull();
    menu('https://example.com/redmine/issues');
    kanban.decorate?.({ site: SITE, route: null, document });
    expect(document.querySelector('.rb-kanban')).toBeNull();
  });

  it('is added in the mobile flyout menu Redmine moves the project menu into', () => {
    menu('https://example.com/redmine/projects/demo/issues');
    const list = document.querySelector('#main-menu > ul')!;
    const flyout = h('div', { class: 'js-project-menu' });
    flyout.append(list);
    document.body.append(flyout);
    const route = parseRoute('https://example.com/redmine/projects/demo/issues?rb_view=kanban', SITE);
    kanban.decorate?.({ site: SITE, route, document });
    const names = [...flyout.querySelectorAll('ul > li > a')].map((a) => a.className.split(' ')[0]);
    expect(names).toEqual(['overview', 'issues', 'rb-kanban', 'gantt']);
    expect(flyout.querySelector('a.issues')!.classList.contains('selected')).toBe(false);
  });

  it('is added once', () => {
    menu('https://example.com/redmine/projects/demo/issues');
    kanban.decorate?.({ site: SITE, route: null, document });
    kanban.decorate?.({ site: SITE, route: null, document });
    expect(document.querySelectorAll('.rb-kanban')).toHaveLength(1);
  });
});
