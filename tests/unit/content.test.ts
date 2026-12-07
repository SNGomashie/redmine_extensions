// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { activate } from '../../src/content/activate';
import { installChromeFake, uninstallChromeFake, type ChromeFake } from './fakes/chrome';

describe('content script activation', () => {
  let chrome: ChromeFake;

  beforeEach(() => {
    chrome = installChromeFake();
    delete document.documentElement.dataset['rbExt'];
  });
  afterEach(() => {
    uninstallChromeFake();
  });

  it('marks a page of a configured site', async () => {
    chrome.storage.sync.data['sites'] = ['http://redmine:3000'];
    expect(await activate('http://redmine:3000/projects')).toBe('http://redmine:3000');
    expect(document.documentElement.dataset['rbExt']).toBe('active');
  });

  it('does nothing on other sites', async () => {
    chrome.storage.sync.data['sites'] = ['http://redmine:3000'];
    expect(await activate('http://redmine:3001/projects')).toBeNull();
    expect(document.documentElement.dataset['rbExt']).toBeUndefined();
  });

  it('does nothing without saved sites', async () => {
    expect(await activate('http://redmine:3000/')).toBeNull();
    expect(document.documentElement.dataset['rbExt']).toBeUndefined();
  });
});

describe('content hidden early on a board route', () => {
  afterEach(() => {
    delete document.documentElement.dataset['rbHide'];
  });

  it('hides #content at once on a board route and shows it again when no feature takes the page', async () => {
    const { hideContentEarly, showContent } = await import('../../src/content/early');
    expect(hideContentEarly('http://r/projects/demo/issues?rb_view=kanban', document)).toBe(true);
    expect(document.documentElement.dataset['rbHide']).toBe('content');
    showContent(document);
    expect(document.documentElement.dataset['rbHide']).toBeUndefined();
    expect(hideContentEarly('http://r/projects/demo/issues', document)).toBe(false);
    expect(document.documentElement.dataset['rbHide']).toBeUndefined();
  });

  it('the injected style hides #content while the marker is set', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync('src/styles/content.css', 'utf8');
    expect(css).toMatch(/html\[data-rb-hide~?="content"\]\s+#content\s*\{[^}]*display:\s*none/);
  });
});
