// Keeps one dynamic content script registered for the saved sites whose host permission is granted.
import { permissions, runtime, scripting, storage } from '../lib/browser';
import { readSites, SITES_KEY } from '../lib/sites';
import { originPattern } from '../lib/url';

export const CONTENT_SCRIPT_ID = 'rb-content';

async function grantedPatterns(): Promise<string[]> {
  const patterns: string[] = [];
  for (const site of await readSites()) {
    let pattern: string;
    try {
      pattern = originPattern(site);
    } catch {
      continue;
    }
    if (patterns.includes(pattern)) continue;
    if (await permissions.contains({ origins: [pattern] })) patterns.push(pattern);
  }
  return patterns;
}

async function syncOnce(): Promise<void> {
  const matches = await grantedPatterns();
  const registered = await scripting.getRegisteredContentScripts({ ids: [CONTENT_SCRIPT_ID] });
  const exists = registered.length > 0;
  if (matches.length === 0) {
    if (exists) await scripting.unregisterContentScripts({ ids: [CONTENT_SCRIPT_ID] });
    return;
  }
  const script: chrome.scripting.RegisteredContentScript = {
    id: CONTENT_SCRIPT_ID,
    js: ['content.js'],
    css: ['styles/content.css'],
    runAt: 'document_start',
    matches,
  };
  if (exists) await scripting.updateContentScripts([script]);
  else await scripting.registerContentScripts([script]);
}

let queue: Promise<void> = Promise.resolve();

/**
 * Registers, updates or unregisters the content script to match the saved sites. Runs are queued one after the
 * other, so overlapping events never register the id twice.
 */
export function syncRegistrations(): Promise<void> {
  const run = queue.then(syncOnce);
  queue = run.catch((error: unknown) => {
    console.error('Boards for Redmine: content script registration failed', error);
  });
  return run;
}

function syncInBackground(): void {
  syncRegistrations().catch(() => {
    // Already logged by the queue.
  });
}

/** Re-syncs on install, startup, a change of the saved sites and a change of host permissions. */
export function listenForChanges(): void {
  runtime.onInstalled.addListener(syncInBackground);
  runtime.onStartup.addListener(syncInBackground);
  storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'sync' && SITES_KEY in changes) syncInBackground();
  });
  permissions.onAdded.addListener(syncInBackground);
  permissions.onRemoved.addListener(syncInBackground);
}
