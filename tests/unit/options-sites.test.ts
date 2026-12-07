// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mountSites } from '../../src/options/sites-form';
import { flush, installChromeFake, uninstallChromeFake, type ChromeFake } from './fakes/chrome';

describe('options page: sites', () => {
  let chrome: ChromeFake;
  let root: HTMLElement;

  const input = (): HTMLInputElement => root.querySelector<HTMLInputElement>('#rb-site-url')!;
  const form = (): HTMLFormElement => root.querySelector<HTMLFormElement>('#rb-site-form')!;
  const error = (): string => root.querySelector('#rb-site-error')?.textContent ?? '';
  const listed = (): string[] =>
    [...root.querySelectorAll('#rb-sites .rb-site-url')].map((n) => n.textContent ?? '');

  async function add(value: string): Promise<void> {
    input().value = value;
    form().requestSubmit();
    await flush();
  }

  beforeEach(() => {
    chrome = installChromeFake();
    document.body.replaceChildren();
    root = document.createElement('div');
    document.body.append(root);
  });
  afterEach(() => {
    uninstallChromeFake();
  });

  it('shows a labelled address field, an Add button and the saved sites', async () => {
    chrome.storage.sync.data['sites'] = ['http://redmine:3000'];
    await mountSites(root);
    expect(root.querySelector('label[for="rb-site-url"]')?.textContent).toBe('options_site_label');
    expect(root.querySelector('#rb-site-form button[type="submit"]')?.textContent).toBe('options_site_add');
    expect(listed()).toEqual(['http://redmine:3000']);
    expect(root.querySelector('#rb-sites button')?.textContent).toBe('options_site_remove');
  });

  it('shows a hint when no site is saved', async () => {
    await mountSites(root);
    expect(listed()).toEqual([]);
    expect(root.querySelector('#rb-sites')?.textContent).toContain('options_sites_empty');
  });

  it('asks for the origin permission before anything else, then saves the normalized site', async () => {
    await mountSites(root);
    input().value = ' https://Example.com/redmine/ ';
    form().requestSubmit();
    // Synchronously, before any await: Firefox keeps the user gesture only until the first await.
    expect(chrome.permissions.requests).toEqual([['https://example.com/*']]);
    await flush();
    expect(chrome.storage.sync.data['sites']).toEqual(['https://example.com/redmine']);
    expect(listed()).toEqual(['https://example.com/redmine']);
    expect(input().value).toBe('');
    expect(error()).toBe('');
  });

  it('shows an error and saves nothing when the permission is denied', async () => {
    chrome.permissions.answer = false;
    await mountSites(root);
    await add('http://redmine:3000');
    expect(chrome.storage.sync.data['sites']).toBeUndefined();
    expect(listed()).toEqual([]);
    expect(error()).toBe('options_error_denied');
  });

  it('shows an error next to the field for an invalid address, without asking for a permission', async () => {
    await mountSites(root);
    await add('example.com');
    expect(error()).toBe('options_error_url_invalid');
    await add('ftp://x');
    expect(error()).toBe('options_error_url_scheme');
    expect(chrome.permissions.requests).toEqual([]);
    expect(chrome.storage.sync.data['sites']).toBeUndefined();
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(input().getAttribute('aria-describedby')).toBe('rb-site-error');
  });

  it('adding a saved site again asks for its permission (synced from another device) without a duplicate', async () => {
    chrome.storage.sync.data['sites'] = ['http://redmine:3000'];
    await mountSites(root);
    input().value = 'http://REDMINE:3000/';
    form().requestSubmit();
    expect(chrome.permissions.requests).toEqual([['http://redmine/*']]);
    await flush();
    expect(chrome.storage.sync.data['sites']).toEqual(['http://redmine:3000']);
    expect(chrome.permissions.granted.has('http://redmine/*')).toBe(true);
    expect(listed()).toEqual(['http://redmine:3000']);
    expect(error()).toBe('');
  });

  it('shows an error and keeps the list as saved when storage refuses the write', async () => {
    await mountSites(root);
    chrome.storage.sync.set = () => Promise.reject(new Error('MAX_WRITE_OPERATIONS_PER_MINUTE'));
    await add('http://redmine:3000');
    expect(error()).toBe('options_error_save');
    expect(listed()).toEqual([]);
    chrome.storage.sync.set = (items) => {
      Object.assign(chrome.storage.sync.data, items);
      return Promise.resolve();
    };
    await add('http://redmine:3000');
    expect(chrome.storage.sync.data['sites']).toEqual(['http://redmine:3000']);
    expect(error()).toBe('');
  });

  it('clears the error after a successful add', async () => {
    await mountSites(root);
    await add('nope');
    expect(error()).not.toBe('');
    await add('http://redmine:3000');
    expect(error()).toBe('');
    expect(input().hasAttribute('aria-invalid')).toBe(false);
  });

  it('removes a site and its permission when no other site uses the origin', async () => {
    chrome.storage.sync.data['sites'] = ['http://redmine:3000', 'https://example.com'];
    chrome.permissions.granted.add('http://redmine/*');
    chrome.permissions.granted.add('https://example.com/*');
    await mountSites(root);
    root.querySelector<HTMLButtonElement>('#rb-sites li:first-child button')!.click();
    await flush();
    expect(chrome.storage.sync.data['sites']).toEqual(['https://example.com']);
    expect(listed()).toEqual(['https://example.com']);
    expect(chrome.permissions.removed).toEqual([['http://redmine/*']]);
    expect(chrome.permissions.granted.has('http://redmine/*')).toBe(false);
  });

  it('keeps the permission while another site uses the same origin pattern', async () => {
    chrome.storage.sync.data['sites'] = ['http://redmine:3000', 'http://redmine:4000/r'];
    chrome.permissions.granted.add('http://redmine/*');
    await mountSites(root);
    root.querySelector<HTMLButtonElement>('#rb-sites li:first-child button')!.click();
    await flush();
    expect(chrome.storage.sync.data['sites']).toEqual(['http://redmine:4000/r']);
    expect(chrome.permissions.removed).toEqual([]);
  });

  it('still removes the site when the browser refuses to drop a required permission', async () => {
    chrome.storage.sync.data['sites'] = ['http://redmine:3000'];
    chrome.permissions.granted.add('http://redmine/*');
    chrome.permissions.required.add('http://redmine/*');
    await mountSites(root);
    root.querySelector<HTMLButtonElement>('#rb-sites button')!.click();
    await flush();
    expect(chrome.storage.sync.data['sites']).toEqual([]);
    expect(listed()).toEqual([]);
  });

  it('shows site URLs as text, never as markup', async () => {
    chrome.storage.sync.data['sites'] = ['http://redmine:3000/<img src=x onerror=alert(1)>'];
    await mountSites(root);
    expect(listed()).toEqual(['http://redmine:3000/<img src=x onerror=alert(1)>']);
    expect(root.querySelector('#rb-sites img')).toBeNull();
  });
});
