// The user's Redmine API key per site: `storage.local` key `apiKey:<baseUrl>`. Never storage.sync, logs, URLs or
// the DOM.
import { storage } from './browser';

export type ApiKeySource = 'page' | 'pasted';

export interface StoredApiKey {
  key: string;
  /** `page`: read from `<base>/my/api_key`; `pasted`: typed in the options page. */
  source: ApiKeySource;
  /** Login the key belongs to; '' when unknown (a pasted key Redmine did not confirm). */
  login: string;
}

export const API_KEY_PREFIX = 'apiKey:';

export function apiKeyStorageKey(baseUrl: string): string {
  return `${API_KEY_PREFIX}${baseUrl}`;
}

function isStoredApiKey(value: unknown): value is StoredApiKey {
  if (typeof value !== 'object' || value === null) return false;
  const { key, source, login } = value as Record<string, unknown>;
  return (
    typeof key === 'string' && key !== '' && (source === 'page' || source === 'pasted') && typeof login === 'string'
  );
}

export async function readApiKey(baseUrl: string): Promise<StoredApiKey | null> {
  const name = apiKeyStorageKey(baseUrl);
  const items = await storage.local.get(name);
  const value: unknown = items[name];
  return isStoredApiKey(value) ? { key: value.key, source: value.source, login: value.login } : null;
}

export async function saveApiKey(baseUrl: string, value: StoredApiKey): Promise<void> {
  await storage.local.set({ [apiKeyStorageKey(baseUrl)]: { key: value.key, source: value.source, login: value.login } });
}

export async function forgetApiKey(baseUrl: string): Promise<void> {
  await storage.local.remove(apiKeyStorageKey(baseUrl));
}
