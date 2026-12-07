// A project's default closed-issue window: `storage.sync` key `kanban:closed:<baseUrl>:<identifier>`, days.
// Per user (the browser profile) and per project; nothing is stored in Redmine. No entry means 14 days.
import { storage } from '../../lib/browser';
import { CLOSED_WINDOWS, DEFAULT_CLOSED_WINDOW, type FilterValues } from './filters';

export function closedDefaultKey(baseUrl: string, projectIdentifier: string): string {
  return `kanban:closed:${baseUrl}:${projectIdentifier}`;
}

/** An allowed window (`0` included); anything else is the default. */
export function parseClosedDefault(value: unknown): number {
  return typeof value === 'number' && CLOSED_WINDOWS.includes(value) ? value : DEFAULT_CLOSED_WINDOW;
}

/** The window the board loads: `rb_closed` from the URL when set, else the project default. */
export function effectiveClosedWindow(values: FilterValues, projectDefault: number): number {
  return values.closed ?? projectDefault;
}

export async function readClosedDefault(baseUrl: string, projectIdentifier: string): Promise<number> {
  const name = closedDefaultKey(baseUrl, projectIdentifier);
  const items = await storage.sync.get(name);
  return parseClosedDefault(items[name]);
}

/** The default window removes the entry (`storage.sync` has a small item quota). */
export async function writeClosedDefault(baseUrl: string, projectIdentifier: string, days: number): Promise<void> {
  const name = closedDefaultKey(baseUrl, projectIdentifier);
  const value = parseClosedDefault(days);
  if (value === DEFAULT_CLOSED_WINDOW) await storage.sync.remove(name);
  else await storage.sync.set({ [name]: value });
}
