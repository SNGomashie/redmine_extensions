// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loggedInLogin, parseApiKeyPage } from '../../src/lib/redmine/api-key-page';

const fixture = (name: string): string =>
  readFileSync(path.join(import.meta.dirname, 'fixtures/api-key-page', name), 'utf8');

const BASE = 'http://redmine:3000';
const KEY_URL = `${BASE}/my/api_key`;
const LOGIN_URL = `${BASE}/login?back_url=http%3A%2F%2Fredmine%3A3000%2Fmy%2Fapi_key`;

describe('parseApiKeyPage', () => {
  it('reads the key from the API key page', () => {
    expect(parseApiKeyPage(fixture('key.html'), KEY_URL, BASE)).toEqual({
      kind: 'key',
      key: '0123456789abcdef0123456789abcdef01234567',
    });
  });

  it('recognises the sudo-mode password form', () => {
    expect(parseApiKeyPage(fixture('sudo.html'), KEY_URL, BASE)).toEqual({ kind: 'sudo' });
  });

  it('recognises a redirect to the login page', () => {
    expect(parseApiKeyPage(fixture('login.html'), LOGIN_URL, BASE)).toEqual({ kind: 'login' });
  });

  it('honours a sub-path base URL', () => {
    const base = 'https://example.com/redmine';
    expect(parseApiKeyPage(fixture('login.html'), `${base}/login?back_url=x`, base)).toEqual({ kind: 'login' });
    expect(parseApiKeyPage(fixture('key.html'), `${base}/my/api_key`, base)).toEqual({
      kind: 'key',
      key: '0123456789abcdef0123456789abcdef01234567',
    });
  });

  it('is unknown when the page was redirected elsewhere (password change, 2FA, other site)', () => {
    expect(parseApiKeyPage(fixture('key.html'), `${BASE}/my/password`, BASE)).toEqual({ kind: 'unknown' });
    expect(parseApiKeyPage(fixture('key.html'), 'http://evil.test/my/api_key', BASE)).toEqual({ kind: 'unknown' });
    expect(parseApiKeyPage(fixture('key.html'), 'http://redmine:3001/my/api_key', BASE)).toEqual({ kind: 'unknown' });
  });

  it('is unknown for a page without a key, or with something that is not a key', () => {
    expect(parseApiKeyPage('<div id="content"><p>Nothing</p></div>', KEY_URL, BASE)).toEqual({ kind: 'unknown' });
    expect(parseApiKeyPage('<div id="content"><div class="box"><pre></pre></div></div>', KEY_URL, BASE)).toEqual({
      kind: 'unknown',
    });
    expect(
      parseApiKeyPage('<div id="content"><div class="box"><pre>not a key at all</pre></div></div>', KEY_URL, BASE),
    ).toEqual({ kind: 'unknown' });
    expect(parseApiKeyPage('<div class="box"><pre>0123456789abcdef0123456789abcdef01234567</pre></div>', KEY_URL, BASE))
      .toEqual({ kind: 'unknown' });
  });
});

describe('loggedInLogin', () => {
  const doc = (html: string): Document => new DOMParser().parseFromString(html, 'text/html');

  it('reads the login of the signed-in user from the account menu', () => {
    expect(loggedInLogin(doc(fixture('key.html')))).toBe('alice');
  });

  it('is null on an anonymous page', () => {
    expect(loggedInLogin(doc(fixture('login.html')))).toBeNull();
  });

  it('falls back to the older #loggedas markup', () => {
    expect(loggedInLogin(doc('<div id="loggedas">Logged in as <a class="user active" href="/users/7">bob</a></div>')))
      .toBe('bob');
  });
});
