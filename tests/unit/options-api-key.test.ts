// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { FetchFn } from '../../src/lib/redmine/client';
import { mountSites } from '../../src/options/sites-form';
import { flush, installChromeFake, uninstallChromeFake, type ChromeFake } from './fakes/chrome';

const SITE = 'http://redmine:3000';
const STORE_KEY = `apiKey:${SITE}`;

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const alice = { user: { id: 5, login: 'alice', firstname: 'Alice', lastname: 'Demo' } };

describe('options page: API key per site', () => {
  let chrome: ChromeFake;
  let root: HTMLElement;
  let fetchMock: Mock<FetchFn>;

  const entry = (): HTMLElement => root.querySelector<HTMLElement>('#rb-sites li')!;
  const status = (): string => entry().querySelector('.rb-key-status')?.textContent ?? '';
  const result = (): string => entry().querySelector('.rb-key-result')?.textContent ?? '';
  const keyInput = (): HTMLInputElement => entry().querySelector<HTMLInputElement>('.rb-key-input')!;
  const button = (cls: string): HTMLButtonElement => entry().querySelector<HTMLButtonElement>(cls)!;

  async function paste(key: string): Promise<void> {
    keyInput().value = key;
    entry().querySelector<HTMLFormElement>('.rb-key-form')!.requestSubmit();
    await flush();
  }

  beforeEach(() => {
    chrome = installChromeFake();
    chrome.storage.sync.data['sites'] = [SITE];
    fetchMock = vi.fn<FetchFn>(() => Promise.resolve(json(200, alice)));
    vi.stubGlobal('fetch', fetchMock);
    document.body.replaceChildren();
    root = document.createElement('div');
    document.body.append(root);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    uninstallChromeFake();
  });

  it('shows "Not set" and a password field with Save, Test and Forget controls', async () => {
    await mountSites(root);
    expect(status()).toBe('options_key_status_none');
    expect(keyInput().type).toBe('password');
    expect(entry().querySelector('label')?.contains(keyInput())).toBe(true);
    expect(button('.rb-key-save').textContent).toBe('options_key_save');
    expect(button('.rb-key-test').textContent).toBe('options_key_test');
    expect(button('.rb-key-forget').textContent).toBe('options_key_forget');
    expect(button('.rb-key-test').disabled).toBe(true);
    expect(button('.rb-key-forget').disabled).toBe(true);
  });

  it('shows where a stored key comes from, and never puts the key in the DOM', async () => {
    chrome.storage.local.data[STORE_KEY] = { key: 'secret-key-1', source: 'page', login: 'alice' };
    await mountSites(root);
    expect(status()).toBe('options_key_status_page:alice');
    expect(new XMLSerializer().serializeToString(root)).not.toContain('secret-key-1');
    expect(keyInput().value).toBe('');
  });

  it('follows storage changes (a key read by the content script while the page is open)', async () => {
    await mountSites(root);
    await chrome.storage.local.set({ [STORE_KEY]: { key: 'k', source: 'page', login: 'bob' } });
    await flush();
    expect(status()).toBe('options_key_status_page:bob');
    expect(button('.rb-key-test').disabled).toBe(false);
  });

  it('saves a pasted key, checks it, and records the user it belongs to', async () => {
    await mountSites(root);
    await paste('  pasted-key  ');
    expect(chrome.storage.local.data[STORE_KEY]).toEqual({ key: 'pasted-key', source: 'pasted', login: 'alice' });
    expect(chrome.storage.sync.data[STORE_KEY]).toBeUndefined();
    expect(status()).toBe('options_key_status_pasted');
    expect(result()).toBe('options_key_ok:Alice Demo');
    expect(keyInput().value).toBe('');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${SITE}/users/current.json`);
    expect(new Headers(init?.headers).get('X-Redmine-API-Key')).toBe('pasted-key');
  });

  it('keeps a pasted key that Redmine rejects, and says so', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 401 }));
    await mountSites(root);
    await paste('wrong');
    expect(chrome.storage.local.data[STORE_KEY]).toEqual({ key: 'wrong', source: 'pasted', login: '' });
    expect(result()).toBe('options_key_rejected');
  });

  it('asks for a key when the field is empty', async () => {
    await mountSites(root);
    await paste('   ');
    expect(chrome.storage.local.data[STORE_KEY]).toBeUndefined();
    expect(result()).toBe('options_key_empty');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [json(200, alice), 'options_key_ok:Alice Demo'],
    [new Response('', { status: 401 }), 'options_key_rejected'],
    [new Response('', { status: 403 }), 'options_key_disabled'],
    [new Response('', { status: 502 }), 'options_key_error:502'],
  ])('Test connection shows the outcome (%#)', async (response, message) => {
    chrome.storage.local.data[STORE_KEY] = { key: 'k', source: 'page', login: 'alice' };
    fetchMock.mockResolvedValue(response);
    await mountSites(root);
    button('.rb-key-test').click();
    await flush();
    expect(result()).toBe(message);
  });

  it('Test connection names the site it cannot reach', async () => {
    chrome.storage.local.data[STORE_KEY] = { key: 'k', source: 'page', login: 'alice' };
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await mountSites(root);
    button('.rb-key-test').click();
    await flush();
    expect(result()).toBe(`options_key_unreachable:${SITE}`);
  });

  it('Forget key removes it', async () => {
    chrome.storage.local.data[STORE_KEY] = { key: 'k', source: 'page', login: 'alice' };
    await mountSites(root);
    button('.rb-key-forget').click();
    await flush();
    expect(chrome.storage.local.data[STORE_KEY]).toBeUndefined();
    expect(status()).toBe('options_key_status_none');
  });

  it('removing a site forgets its key', async () => {
    chrome.storage.local.data[STORE_KEY] = { key: 'k', source: 'page', login: 'alice' };
    await mountSites(root);
    button('.rb-site-remove').click();
    await flush();
    expect(chrome.storage.local.data[STORE_KEY]).toBeUndefined();
  });
});
