// Content script entry. Registered for the host of each saved site; acts only on an exact site match.
import { features } from '../features/registry';
import { parseRoute } from '../lib/route';
import { activate } from './activate';
import { syncApiKey } from './api-key-sync';
import { hideContentEarly, showContent } from './early';

async function main(): Promise<void> {
  // Before the first await: the page is still being parsed.
  const hidden = hideContentEarly(location.href, document);
  try {
    await run(hidden);
  } catch (error) {
    // Never leave Redmine's page hidden behind a failure (storage error, unexpected DOM).
    if (hidden && !document.getElementById('rb-kanban')) showContent(document);
    console.error('Boards for Redmine: the content script failed', error);
  }
}

async function run(hidden: boolean): Promise<void> {
  const site = await activate(location.href);
  if (site === null) {
    if (hidden) showContent(document);
    return;
  }
  const route = parseRoute(location.href, site);
  const feature = features.find((f) => f.matches(route));
  if (hidden && !feature) showContent(document);
  // The script runs at document_start: the account menu and the project menu exist once the DOM is parsed.
  if (document.readyState === 'loading') {
    await new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
  }
  const ctx = { site, route, document };
  for (const f of features) f.decorate?.(ctx);
  // Once per page load, before a feature needs the key.
  await syncApiKey(site, document);
  await feature?.mount(ctx);
}

void main();
