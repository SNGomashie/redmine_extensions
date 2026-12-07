// The saved Redmine sites: `storage.sync` key `sites`, an array of normalized base URLs.
import { storage } from './browser';
import { normalizeBaseUrl } from './url';

export const SITES_KEY = 'sites';

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

export async function readSites(): Promise<string[]> {
  const items = await storage.sync.get(SITES_KEY);
  const value: unknown = items[SITES_KEY];
  // Only well-formed entries: a hand-edited or corrupt value must not break the callers.
  return isStringArray(value) ? value.filter((s) => normalizeBaseUrl(s).ok) : [];
}

export async function writeSites(sites: readonly string[]): Promise<void> {
  await storage.sync.set({ [SITES_KEY]: [...new Set(sites)] });
}
