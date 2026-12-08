#!/usr/bin/env node
// Renders the icon SVGs in src/icons/ to the PNGs the manifests list (src/icons/icon-<size>.png), at exact size,
// with the Playwright Chromium of the devcontainer. 16 and 32 px come from icon-small.svg (drawn on a 16-unit grid),
// the larger sizes from icon.svg. The PNGs are committed: the build copies them and never renders.
//
// Usage: node tools/render-icons.mjs   (or: npm run icons)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ICON_SIZES } from '../src/manifest.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const ICONS_DIR = join(ROOT, 'src/icons');

export { ICON_SIZES };

/** @typedef {{ size: number, svg: string, png: string }} IconJob */

/**
 * Which SVG renders to which PNG.
 * @returns {IconJob[]}
 */
export function iconPlan() {
  return ICON_SIZES.map((size) => ({
    size,
    svg: size <= 32 ? 'icon-small.svg' : 'icon.svg',
    png: `icon-${size}.png`,
  }));
}

/**
 * Renders an SVG document to a square PNG with a transparent background.
 * @param {import('@playwright/test').Page} page a page with device scale factor 1
 * @param {string} svg the SVG source
 * @param {number} size width and height in pixels
 * @returns {Promise<Buffer>}
 */
export async function renderSvg(page, svg, size) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent('<!doctype html><style>html,body{margin:0;background:transparent}img{display:block}</style><img>');
  await page.evaluate(
    async ({ src, px }) => {
      const img = /** @type {HTMLImageElement} */ (document.querySelector('img'));
      img.width = px;
      img.height = px;
      img.src = src;
      await img.decode();
    },
    { src: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`, px: size },
  );
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}

async function main() {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    for (const job of iconPlan()) {
      const png = await renderSvg(page, readFileSync(join(ICONS_DIR, job.svg), 'utf8'), job.size);
      writeFileSync(join(ICONS_DIR, job.png), png);
      console.log(`Wrote src/icons/${job.png} from ${job.svg}`);
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
