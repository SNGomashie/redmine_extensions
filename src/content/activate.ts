// Decides whether the content script acts on this page: only on a saved site (exact origin and base path).
import { readSites } from '../lib/sites';
import { findSite } from '../lib/url';

/** Marks the page as handled and returns its site, or returns null and leaves the page alone. */
export async function activate(pageUrl: string): Promise<string | null> {
  const site = findSite(await readSites(), pageUrl);
  const root = document.documentElement;
  // XML documents (Atom feeds) have no dataset: nothing to do there.
  if (site === null || !(root instanceof HTMLElement)) return null;
  root.dataset['rbExt'] = 'active';
  return site;
}
