import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CONTENT_SCRIPT_ID, listenForChanges, syncRegistrations } from '../../src/background/registration';
import { flush, installChromeFake, uninstallChromeFake, type ChromeFake } from './fakes/chrome';

describe('syncRegistrations', () => {
  let chrome: ChromeFake;

  beforeEach(() => {
    chrome = installChromeFake();
  });
  afterEach(() => {
    uninstallChromeFake();
  });

  it('registers nothing when no site is saved', async () => {
    await syncRegistrations();
    expect(chrome.scripting.scripts.size).toBe(0);
    expect(chrome.scripting.calls).toEqual([]);
  });

  it('registers one content script for the granted sites', async () => {
    chrome.storage.sync.data['sites'] = ['http://redmine:3000', 'https://example.com/redmine'];
    chrome.permissions.granted.add('http://redmine/*');
    chrome.permissions.granted.add('https://example.com/*');
    await syncRegistrations();
    expect([...chrome.scripting.scripts.values()]).toEqual([
      {
        id: CONTENT_SCRIPT_ID,
        js: ['content.js'],
        css: ['styles/content.css'],
        runAt: 'document_start',
        matches: ['http://redmine/*', 'https://example.com/*'],
      },
    ]);
    expect(CONTENT_SCRIPT_ID).toBe('rb-content');
  });

  it('leaves out sites without a granted permission and duplicate patterns', async () => {
    chrome.storage.sync.data['sites'] = ['http://redmine:3000', 'http://redmine:4000/r', 'https://nogrant.test'];
    chrome.permissions.granted.add('http://redmine/*');
    await syncRegistrations();
    expect(chrome.scripting.scripts.get(CONTENT_SCRIPT_ID)?.matches).toEqual(['http://redmine/*']);
  });

  it('updates an existing registration instead of registering it again', async () => {
    chrome.storage.sync.data['sites'] = ['http://redmine:3000'];
    chrome.permissions.granted.add('http://redmine/*');
    await syncRegistrations();
    chrome.storage.sync.data['sites'] = ['http://redmine:3000', 'https://example.com'];
    chrome.permissions.granted.add('https://example.com/*');
    await syncRegistrations();
    expect(chrome.scripting.calls).toEqual(['register:rb-content', 'update:rb-content']);
    expect(chrome.scripting.scripts.get(CONTENT_SCRIPT_ID)?.matches).toEqual([
      'http://redmine/*',
      'https://example.com/*',
    ]);
  });

  it('unregisters when no granted site is left', async () => {
    chrome.storage.sync.data['sites'] = ['http://redmine:3000'];
    chrome.permissions.granted.add('http://redmine/*');
    await syncRegistrations();
    chrome.storage.sync.data['sites'] = [];
    await syncRegistrations();
    expect(chrome.scripting.scripts.size).toBe(0);
    await syncRegistrations();
    expect(chrome.scripting.calls).toEqual(['register:rb-content', 'unregister:rb-content']);
  });

  it('never registers a duplicate id when runs overlap', async () => {
    chrome.storage.sync.data['sites'] = ['http://redmine:3000'];
    chrome.permissions.granted.add('http://redmine/*');
    await Promise.all([syncRegistrations(), syncRegistrations(), syncRegistrations()]);
    expect(chrome.scripting.calls).toEqual(['register:rb-content', 'update:rb-content', 'update:rb-content']);
  });

  it('ignores a malformed sites value', async () => {
    chrome.storage.sync.data['sites'] = 'http://redmine:3000';
    await syncRegistrations();
    expect(chrome.scripting.scripts.size).toBe(0);
  });

  describe('listenForChanges', () => {
    beforeEach(() => {
      chrome.storage.sync.data['sites'] = ['http://redmine:3000'];
      chrome.permissions.granted.add('http://redmine/*');
      listenForChanges();
    });

    it('syncs on install and on startup', async () => {
      await chrome.runtime.onInstalled.fire({ reason: 'install' });
      await flush();
      expect(chrome.scripting.scripts.has(CONTENT_SCRIPT_ID)).toBe(true);
      chrome.scripting.scripts.clear();
      await chrome.runtime.onStartup.fire();
      await flush();
      expect(chrome.scripting.scripts.has(CONTENT_SCRIPT_ID)).toBe(true);
    });

    it('syncs when the sites change in storage.sync, not on other keys or areas', async () => {
      await chrome.storage.onChanged.fire({ other: { newValue: 1 } }, 'sync');
      await chrome.storage.onChanged.fire({ sites: { newValue: [] } }, 'local');
      await flush();
      expect(chrome.scripting.calls).toEqual([]);
      await chrome.storage.onChanged.fire({ sites: { newValue: ['http://redmine:3000'] } }, 'sync');
      await flush();
      expect(chrome.scripting.calls).toEqual(['register:rb-content']);
    });

    it('syncs when a permission is added or removed', async () => {
      await chrome.permissions.onAdded.fire({ origins: ['http://redmine/*'] });
      await flush();
      expect(chrome.scripting.calls).toEqual(['register:rb-content']);
      chrome.permissions.granted.delete('http://redmine/*');
      await chrome.permissions.onRemoved.fire({ origins: ['http://redmine/*'] });
      await flush();
      expect(chrome.scripting.calls).toEqual(['register:rb-content', 'unregister:rb-content']);
    });
  });
});
