import { describe, expect, it } from 'vitest';
import { findI18nProblems } from '../../tools/check-i18n.mjs';

const messages = { ext_name: { message: 'Boards' }, options_title: { message: 'Options' } };

describe('findI18nProblems', () => {
  it('reports nothing when every key is used and defined', () => {
    const files = [
      { path: 'src/a.ts', text: "h1.textContent = t('options_title');" },
      { path: 'src/manifest.ts', text: "name: '__MSG_ext_name__'" },
    ];
    expect(findI18nProblems(messages, files)).toEqual({ missing: [], unused: [] });
  });

  it('reports a key used but not defined', () => {
    const files = [
      { path: 'src/a.ts', text: 't("options_title"); t(\'kanban_title\', [x]);' },
      { path: 'src/o.html', text: '<title>__MSG_ext_name__</title>' },
    ];
    expect(findI18nProblems(messages, files)).toEqual({ missing: ['kanban_title'], unused: [] });
  });

  it('reports a key defined but never used', () => {
    const files = [{ path: 'src/a.ts', text: "t('options_title')" }];
    expect(findI18nProblems(messages, files)).toEqual({ missing: [], unused: ['ext_name'] });
  });

  it('does not count t() calls in html or css', () => {
    const files = [
      { path: 'src/a.css', text: "/* t('ext_name') */" },
      { path: 'src/a.ts', text: "t('options_title')" },
    ];
    expect(findI18nProblems(messages, files)).toEqual({ missing: [], unused: ['ext_name'] });
  });
});
