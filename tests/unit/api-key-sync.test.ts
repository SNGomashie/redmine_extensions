// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FetchFn } from '../../src/lib/redmine/client';
import { syncApiKey } from '../../src/content/api-key-sync';
import { installChromeFake, uninstallChromeFake, type ChromeFake } from './fakes/chrome';

const fixture = (name: string): string =>
  readFileSync(path.join(import.meta.dirname, 'fixtures/api-key-page', name), 'utf8');

const SITE = 'http://redmine:3000';
const STORE_KEY = `apiKey:${SITE}`;
const KEY = '0123456789abcdef0123456789abcdef01234567';

/** A page as the given user (or anonymous) sees it. */
function page(login: string | null): Document {
  const account = login
    ? `<div id="account"><div class="user-info"><span class="user-login">@${login}</span></div></div>`
    : '<div id="account"><a class="login" href="/login">Sign in</a></div>';
  return new DOMParser().parseFromString(`<!doctype html><body>${account}<div id="content"></div></body>`, 'text/html');
}

function answer(html: string, url: string, status = 200): Response {
  const response = new Response(html, { status, headers: { 'Content-Type': 'text/html' } });
  Object.defineProperty(response, 'url', { value: url });
  return response;
}

describe('syncApiKey (content script)', () => {
  let chrome: ChromeFake;
  beforeEach(() => {
    chrome = installChromeFake();
  });
  afterEach(() => {
    uninstallChromeFake();
  });

  it('reads the key from <base>/my/api_key with the session and stores it for the logged-in user', async () => {
    const fetchFn = vi.fn<FetchFn>(() =>
      Promise.resolve(answer(fixture('key.html'), `${SITE}/my/api_key`)),
    );
    expect(await syncApiKey(SITE, page('alice'), fetchFn)).toBe('stored');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0]?.[0]).toBe(`${SITE}/my/api_key`);
    expect(fetchFn.mock.calls[0]?.[1]?.credentials).toBe('same-origin');
    expect(chrome.storage.local.data[STORE_KEY]).toEqual({ key: KEY, source: 'page', login: 'alice' });
    expect(chrome.storage.sync.data).toEqual({});
  });

  it('uses the base path of the site', async () => {
    const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(answer('', 'https://example.com/redmine/login')));
    await syncApiKey('https://example.com/redmine', page('alice'), fetchFn);
    expect(fetchFn.mock.calls[0]?.[0]).toBe('https://example.com/redmine/my/api_key');
  });

  it('does nothing on an anonymous page', async () => {
    const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(answer(fixture('key.html'), `${SITE}/my/api_key`)));
    expect(await syncApiKey(SITE, page(null), fetchFn)).toBe('anonymous');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('keeps a stored key of the same user without fetching', async () => {
    chrome.storage.local.data[STORE_KEY] = { key: 'old', source: 'page', login: 'alice' };
    const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(answer(fixture('key.html'), `${SITE}/my/api_key`)));
    expect(await syncApiKey(SITE, page('alice'), fetchFn)).toBe('kept');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('keeps a pasted key Redmine confirmed for the signed-in user', async () => {
    chrome.storage.local.data[STORE_KEY] = { key: 'pasted', source: 'pasted', login: 'alice' };
    const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(answer(fixture('key.html'), `${SITE}/my/api_key`)));
    expect(await syncApiKey(SITE, page('alice'), fetchFn)).toBe('kept');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('replaces a pasted key whose user is unknown (a rejected or unchecked key)', async () => {
    chrome.storage.local.data[STORE_KEY] = { key: 'pasted', source: 'pasted', login: '' };
    const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(answer(fixture('key.html'), `${SITE}/my/api_key`)));
    expect(await syncApiKey(SITE, page('alice'), fetchFn)).toBe('stored');
    expect(chrome.storage.local.data[STORE_KEY]).toEqual({ key: KEY, source: 'page', login: 'alice' });
  });

  it('replaces the key when another user is logged in', async () => {
    chrome.storage.local.data[STORE_KEY] = { key: 'old', source: 'page', login: 'alice' };
    const bobPage = fixture('key.html').replaceAll('@alice', '@bob');
    const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(answer(bobPage, `${SITE}/my/api_key`)));
    expect(await syncApiKey(SITE, page('bob'), fetchFn)).toBe('stored');
    expect(chrome.storage.local.data[STORE_KEY]).toEqual({ key: KEY, source: 'page', login: 'bob' });
  });

  it('records the user of the fetched key page, not the user the current page was rendered for', async () => {
    // A page from the cache still shows bob, but the session (and so the key page) is alice's.
    const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(answer(fixture('key.html'), `${SITE}/my/api_key`)));
    expect(await syncApiKey(SITE, page('bob'), fetchFn)).toBe('stored');
    expect(chrome.storage.local.data[STORE_KEY]).toEqual({ key: KEY, source: 'page', login: 'alice' });
  });

  it('stores nothing when the key page shows nobody signed in', async () => {
    const anonymousKeyPage = fixture('key.html').replace('<span class="user-login">@alice</span>', '');
    const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(answer(anonymousKeyPage, `${SITE}/my/api_key`)));
    expect(await syncApiKey(SITE, page('alice'), fetchFn)).toBe('failed');
    expect(chrome.storage.local.data[STORE_KEY]).toBeUndefined();
  });

  it.each([
    ['sudo mode', () => Promise.resolve(answer(fixture('sudo.html'), `${SITE}/my/api_key`))],
    ['login redirect', () => Promise.resolve(answer(fixture('login.html'), `${SITE}/login?back_url=x`))],
    ['HTTP error', () => Promise.resolve(answer(fixture('key.html'), `${SITE}/my/api_key`, 500))],
    ['network error', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('stores nothing on %s', async (_name, fetchFn) => {
    chrome.storage.local.data[STORE_KEY] = { key: 'old', source: 'page', login: 'alice' };
    expect(await syncApiKey(SITE, page('bob'), fetchFn)).toBe('failed');
    expect(chrome.storage.local.data[STORE_KEY]).toEqual({ key: 'old', source: 'page', login: 'alice' });
  });
});
