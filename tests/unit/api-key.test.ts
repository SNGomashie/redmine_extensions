import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { forgetApiKey, readApiKey, saveApiKey } from '../../src/lib/api-key';
import { installChromeFake, uninstallChromeFake, type ChromeFake } from './fakes/chrome';

describe('API key store', () => {
  let chrome: ChromeFake;
  beforeEach(() => {
    chrome = installChromeFake();
  });
  afterEach(() => {
    uninstallChromeFake();
  });

  it('keeps the key in storage.local under apiKey:<baseUrl>, never in storage.sync', async () => {
    await saveApiKey('http://redmine:3000', { key: 'k1', source: 'page', login: 'alice' });
    expect(chrome.storage.local.data['apiKey:http://redmine:3000']).toEqual({ key: 'k1', source: 'page', login: 'alice' });
    expect(chrome.storage.sync.data).toEqual({});
    expect(await readApiKey('http://redmine:3000')).toEqual({ key: 'k1', source: 'page', login: 'alice' });
  });

  it('keeps keys of different sites apart', async () => {
    await saveApiKey('http://redmine:3000', { key: 'k1', source: 'page', login: 'alice' });
    expect(await readApiKey('http://redmine:3000/sub')).toBeNull();
  });

  it('forgets a key', async () => {
    await saveApiKey('http://redmine:3000', { key: 'k1', source: 'pasted', login: '' });
    await forgetApiKey('http://redmine:3000');
    expect(await readApiKey('http://redmine:3000')).toBeNull();
  });

  it('ignores a malformed stored value', async () => {
    chrome.storage.local.data['apiKey:http://redmine:3000'] = { key: 5, source: 'page' };
    expect(await readApiKey('http://redmine:3000')).toBeNull();
    chrome.storage.local.data['apiKey:http://redmine:3000'] = { key: 'k', source: 'other', login: 'a' };
    expect(await readApiKey('http://redmine:3000')).toBeNull();
    chrome.storage.local.data['apiKey:http://redmine:3000'] = { key: '', source: 'page', login: 'a' };
    expect(await readApiKey('http://redmine:3000')).toBeNull();
  });
});
