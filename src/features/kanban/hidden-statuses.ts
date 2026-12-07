// The statuses a user hides from a project's board: `storage.sync` key `kanban:hidden:<baseUrl>:<identifier>`,
// sorted status ids. Per user (the browser profile) and per project; nothing is stored in Redmine.
import { storage } from '../../lib/browser';

export function hiddenStatusesKey(baseUrl: string, projectIdentifier: string): string {
  return `kanban:hidden:${baseUrl}:${projectIdentifier}`;
}

const sortedUnique = (ids: Iterable<number>): number[] => [...new Set(ids)].sort((a, b) => a - b);

/**
 * Integer ids of statuses in `known`, sorted, without duplicates. Anything else is dropped. A value that would hide
 * every status (one was deleted since, or another device synced it) hides none: the board always has a column.
 */
export function parseHiddenStatusIds(value: unknown, known: readonly number[]): number[] {
  if (!Array.isArray(value)) return [];
  const statuses = new Set(known);
  const ids = sortedUnique(value.filter((id): id is number => Number.isInteger(id) && statuses.has(id as number)));
  return ids.length === statuses.size ? [] : ids;
}

export async function readHiddenStatusIds(
  baseUrl: string,
  projectIdentifier: string,
  known: readonly number[],
): Promise<number[]> {
  const name = hiddenStatusesKey(baseUrl, projectIdentifier);
  const items = await storage.sync.get(name);
  return parseHiddenStatusIds(items[name], known);
}

/** Nothing hidden removes the entry (`storage.sync` has a small item quota). */
export async function writeHiddenStatusIds(
  baseUrl: string,
  projectIdentifier: string,
  ids: readonly number[],
): Promise<void> {
  const name = hiddenStatusesKey(baseUrl, projectIdentifier);
  if (ids.length === 0) await storage.sync.remove(name);
  else await storage.sync.set({ [name]: sortedUnique(ids) });
}
