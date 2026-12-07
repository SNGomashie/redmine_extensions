// The contract between the content script and a feature module.
import type { Route } from '../lib/route';

export interface FeatureContext {
  /** The configured site (normalized base URL) the page belongs to. */
  site: string;
  /** The extension route of the page; null on ordinary Redmine pages. */
  route: Route | null;
  document: Document;
}

export interface Feature {
  id: string;
  /** Whether the module takes over this page. */
  matches(route: Route | null): boolean;
  /** Takes over the page. Called once the DOM is parsed, only when `matches` is true. */
  mount(ctx: FeatureContext): Promise<void>;
  /** Small additions to every page of the site (menu tabs). Called once the DOM is parsed. */
  decorate?(ctx: FeatureContext): void;
}
