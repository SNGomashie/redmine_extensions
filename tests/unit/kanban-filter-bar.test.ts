// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderFilterBar } from '../../src/features/kanban/filter-bar';
import type { FilterOptions } from '../../src/features/kanban/filters';
import { installChromeFake, uninstallChromeFake } from './fakes/chrome';

const SITE = 'http://redmine:3000/redmine';
const BOARD = `${SITE}/projects/demo/issues?rb_view=kanban`;

const options: FilterOptions = {
  tracker: [
    { value: '1', label: 'Bug' },
    { value: '2', label: '<b>Feature</b>' },
  ],
  version: [{ value: '3', label: 'Sprint 1' }],
  assignee: [
    { value: 'me', label: '<< me >>' },
    { value: '5', label: 'Alice' },
    { value: '8', label: 'Team Blue' },
  ],
};

describe('board filter bar', () => {
  beforeEach(() => {
    installChromeFake();
    document.body.replaceChildren();
  });
  afterEach(() => uninstallChromeFake());

  const render = (values = {}, navigate = vi.fn<(url: string) => void>(), closedDefault = 14) => {
    const form = renderFilterBar({ options, values, closedDefault, baseUrl: SITE, projectId: 'demo', navigate });
    document.body.append(form);
    return { form, navigate };
  };
  const select = (form: HTMLElement, name: string) => form.querySelector<HTMLSelectElement>(`select[name="${name}"]`)!;

  it('shows a Redmine-style fieldset with labelled selects, the three issue filters starting with "All"', () => {
    const { form } = render();
    expect(form.matches('form.rb-filters')).toBe(true);
    expect(form.querySelector('fieldset > legend')!.textContent).toBe('kanban_filters');
    const labels = [...form.querySelectorAll('label')].map((l) => [l.textContent, l.htmlFor]);
    expect(labels).toEqual([
      ['kanban_filter_tracker', 'rb-filter-tracker'],
      ['kanban_filter_version', 'rb-filter-version'],
      ['kanban_filter_assignee', 'rb-filter-assignee'],
      ['kanban_filter_closed', 'rb-filter-closed'],
    ]);
    const tracker = select(form, 'rb_tracker');
    expect(tracker.id).toBe('rb-filter-tracker');
    expect([...tracker.options].map((o) => [o.value, o.textContent])).toEqual([
      ['', 'kanban_filter_all'],
      ['1', 'Bug'],
      ['2', '<b>Feature</b>'],
    ]);
    expect(tracker.querySelector('b')).toBeNull();
    expect([...select(form, 'rb_assignee').options].map((o) => o.value)).toEqual(['', 'me', '5', '8']);
    expect(tracker.value).toBe('');
  });

  it('shows a "Closed issues" select after the assignee, starting with the default', () => {
    const { form } = render();
    const labels = [...form.querySelectorAll('label')].map((l) => [l.textContent, l.htmlFor]);
    expect(labels.at(-1)).toEqual(['kanban_filter_closed', 'rb-filter-closed']);
    const closed = select(form, 'rb_closed');
    expect(closed.id).toBe('rb-filter-closed');
    expect([...closed.options].map((o) => [o.value, o.textContent])).toEqual([
      ['', 'kanban_filter_closed_default:14'],
      ['0', 'kanban_filter_closed_none'],
      ['7', 'kanban_filter_closed_7'],
      ['14', 'kanban_filter_closed_14'],
      ['30', 'kanban_filter_closed_30'],
      ['90', 'kanban_filter_closed_90'],
      ['365', 'kanban_filter_closed_365'],
    ]);
    expect(closed.value).toBe('');
    expect(render({ closed: 0 }).form.querySelector<HTMLSelectElement>('select[name="rb_closed"]')!.value).toBe('0');
  });

  it('names the project default in the first option: days, or none', () => {
    const first = (closedDefault: number) =>
      select(render({}, undefined, closedDefault).form, 'rb_closed').options[0]!;
    expect([first(90).value, first(90).textContent]).toEqual(['', 'kanban_filter_closed_default:90']);
    expect([first(0).value, first(0).textContent]).toEqual(['', 'kanban_filter_closed_default_none']);
    expect(select(render({ closed: 7 }, undefined, 90).form, 'rb_closed').value).toBe('7');
  });

  it('Apply sets rb_closed from the select, "None" included; the default sends none', () => {
    const { form, navigate } = render({ closed: 30 });
    expect(select(form, 'rb_closed').value).toBe('30');
    select(form, 'rb_closed').value = '0';
    form.requestSubmit(form.querySelector<HTMLInputElement>('input[type="submit"]'));
    expect(navigate).toHaveBeenLastCalledWith(`${BOARD}&rb_closed=0`);
    select(form, 'rb_closed').value = '';
    select(form, 'rb_tracker').value = '1';
    form.requestSubmit(form.querySelector<HTMLInputElement>('input[type="submit"]'));
    expect(navigate).toHaveBeenLastCalledWith(`${BOARD}&rb_tracker=1`);
  });

  it('selects the current values', () => {
    const { form } = render({ tracker: '2', assignee: 'me' });
    expect(select(form, 'rb_tracker').value).toBe('2');
    expect(select(form, 'rb_version').value).toBe('');
    expect(select(form, 'rb_assignee').value).toBe('me');
  });

  it('Apply navigates to the board route with the chosen filters', () => {
    const { form, navigate } = render({ version: '3' });
    select(form, 'rb_tracker').value = '1';
    select(form, 'rb_version').value = '';
    select(form, 'rb_assignee').value = '8';
    const apply = form.querySelector<HTMLInputElement>('input[type="submit"]')!;
    expect(apply.value).toBe('kanban_filter_apply');
    form.requestSubmit(apply);
    expect(navigate).toHaveBeenCalledWith(`${BOARD}&rb_tracker=1&rb_assignee=8`);
  });

  it('Clear links to the board route without filters', () => {
    const { form } = render({ tracker: '1', closed: 90 });
    const clear = form.querySelector<HTMLAnchorElement>('a.icon.icon-reload')!;
    expect(clear.textContent).toBe('kanban_filter_clear');
    expect(clear.href).toBe(BOARD);
  });

  it('reuses the page\'s icon sprite for the Clear icon when there is one', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.classList.add('icon-svg');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '/redmine/assets/icons-abc.svg#icon--search');
    svg.append(use);
    document.body.append(svg);
    const { form } = render();
    const icon = form.querySelector('a.icon-reload svg.icon-svg use')!;
    expect(icon.getAttribute('href')).toBe('/redmine/assets/icons-abc.svg#icon--reload');
    expect(form.querySelector('a.icon-reload span.icon-label')!.textContent).toBe('kanban_filter_clear');
  });
});
