// The order of a project's board columns: `storage.sync` key `kanban:order:<baseUrl>:<identifier>`, status ids.
// Per user (the browser profile) and per project; nothing is stored in Redmine. No entry means Redmine's order.
import { storage } from '../../lib/browser';

export function statusOrderKey(baseUrl: string, projectIdentifier: string): string {
  return `kanban:order:${baseUrl}:${projectIdentifier}`;
}

/**
 * `statuses` (Redmine's order) in the stored order. Unknown and duplicate ids are dropped; statuses missing from
 * the stored order (added in Redmine since) follow the ordered ones, in Redmine's order. Not an array: Redmine's
 * order.
 */
export function applyStatusOrder<T extends { id: number }>(statuses: readonly T[], storedOrder: unknown): T[] {
  if (!Array.isArray(storedOrder)) return [...statuses];
  const byId = new Map(statuses.map((status) => [status.id, status]));
  const ordered: T[] = [];
  for (const id of storedOrder) {
    const status = Number.isInteger(id) ? byId.get(id as number) : undefined;
    if (!status) continue;
    ordered.push(status);
    byId.delete(status.id);
  }
  return [...ordered, ...statuses.filter((status) => byId.has(status.id))];
}

const orderedIds = (statuses: readonly { id: number }[], order: unknown): number[] =>
  applyStatusOrder(statuses, order).map((status) => status.id);

/** Every status id of `statuses`, in the stored order. */
export async function readStatusOrder(
  baseUrl: string,
  projectIdentifier: string,
  statuses: readonly { id: number }[],
): Promise<number[]> {
  const name = statusOrderKey(baseUrl, projectIdentifier);
  const items = await storage.sync.get(name);
  return orderedIds(statuses, items[name]);
}

/** Redmine's order removes the entry (`storage.sync` has a small item quota). */
export async function writeStatusOrder(
  baseUrl: string,
  projectIdentifier: string,
  order: readonly number[],
  statuses: readonly { id: number }[],
): Promise<void> {
  const name = statusOrderKey(baseUrl, projectIdentifier);
  const ids = orderedIds(statuses, order);
  if (ids.every((id, index) => id === statuses[index]?.id)) await storage.sync.remove(name);
  else await storage.sync.set({ [name]: ids });
}
