// Thin typed access to the extension APIs. Chrome and Firefox (MV3) both expose promise-based `chrome.*`.
// Browser differences belong here and in src/manifest.ts only. Every getter reads `chrome` at call time.

export const runtime = {
  getURL: (path: string): string => chrome.runtime.getURL(path),
  getManifest: (): chrome.runtime.Manifest => chrome.runtime.getManifest(),
  get id(): string {
    return chrome.runtime.id;
  },
  sendMessage: (message: unknown): Promise<unknown> => chrome.runtime.sendMessage(message),
  openOptionsPage: (): Promise<void> => chrome.runtime.openOptionsPage(),
  get onMessage(): typeof chrome.runtime.onMessage {
    return chrome.runtime.onMessage;
  },
  get onInstalled(): typeof chrome.runtime.onInstalled {
    return chrome.runtime.onInstalled;
  },
  get onStartup(): typeof chrome.runtime.onStartup {
    return chrome.runtime.onStartup;
  },
};

export const i18n = {
  getMessage: (key: string, substitutions?: string | string[]): string =>
    chrome.i18n.getMessage(key, substitutions),
};

export const storage = {
  get local(): chrome.storage.LocalStorageArea {
    return chrome.storage.local;
  },
  get sync(): chrome.storage.SyncStorageArea {
    return chrome.storage.sync;
  },
  get onChanged(): typeof chrome.storage.onChanged {
    return chrome.storage.onChanged;
  },
};

export const permissions = {
  contains: (p: chrome.permissions.Permissions): Promise<boolean> => chrome.permissions.contains(p),
  request: (p: chrome.permissions.Permissions): Promise<boolean> => chrome.permissions.request(p),
  remove: (p: chrome.permissions.Permissions): Promise<boolean> => chrome.permissions.remove(p),
  get onAdded(): typeof chrome.permissions.onAdded {
    return chrome.permissions.onAdded;
  },
  get onRemoved(): typeof chrome.permissions.onRemoved {
    return chrome.permissions.onRemoved;
  },
};

export const scripting = {
  getRegisteredContentScripts: (
    filter?: chrome.scripting.ContentScriptFilter,
  ): Promise<chrome.scripting.RegisteredContentScript[]> => chrome.scripting.getRegisteredContentScripts(filter),
  registerContentScripts: (scripts: chrome.scripting.RegisteredContentScript[]): Promise<void> =>
    chrome.scripting.registerContentScripts(scripts),
  updateContentScripts: (scripts: chrome.scripting.RegisteredContentScript[]): Promise<void> =>
    chrome.scripting.updateContentScripts(scripts),
  unregisterContentScripts: (filter?: chrome.scripting.ContentScriptFilter): Promise<void> =>
    chrome.scripting.unregisterContentScripts(filter),
};
