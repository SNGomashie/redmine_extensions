// Redmine's sprite icons (`icon-<name>`), using the sprite URL of an icon already on the page (its asset name has a
// digest we cannot guess).
const SVG_NS = 'http://www.w3.org/2000/svg';

/** An `svg.icon-svg` for Redmine's `icon--<name>` sprite, or null when the page has no sprite icon. */
export function spriteIcon(name: string): SVGSVGElement | null {
  const href = document.querySelector('svg.icon-svg use[href*="#icon--"]')?.getAttribute('href');
  if (!href) return null;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 's18 icon-svg');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `${href.slice(0, href.indexOf('#'))}#icon--${name}`);
  svg.append(use);
  return svg;
}
