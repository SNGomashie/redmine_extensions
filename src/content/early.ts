// Runs synchronously at document_start: hides Redmine's content on a board route before it paints.
import { isBoardCandidate } from '../lib/route';

/** Sets `data-rb-hide="content"` on `<html>` (see styles/content.css) when `url` looks like a board route. */
export function hideContentEarly(url: string, doc: Document): boolean {
  const root = doc.documentElement;
  if (!(root instanceof HTMLElement) || !isBoardCandidate(url)) return false;
  root.dataset['rbHide'] = 'content';
  return true;
}

/** Undoes hideContentEarly (not a configured site, or no feature takes the page). */
export function showContent(doc: Document): void {
  const root = doc.documentElement;
  if (root instanceof HTMLElement) delete root.dataset['rbHide'];
}
