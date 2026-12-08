// The extension icons: SVG sources (palette, contrast, credit, small-size grid), the rendered PNGs, the licence
// file, the options page favicon and the README credit.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ICON_SIZES, iconPlan } from '../../tools/render-icons.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const ICONS = join(ROOT, 'src/icons');
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');

const CREDIT = 'Based on the Redmine logo, Copyright (C) 2009 Martin Herr, CC BY-SA 2.5';
const LICENCE_URL = 'http://creativecommons.org/licenses/by-sa/2.5/';
const REDS = ['#a00000', '#c00000', '#e00000'];
const WHITE = '#ffffff';
const SVGS = ['icon-small.svg', 'icon.svg'];

/** Relative luminance of a `#rrggbb` colour (WCAG 2). */
function luminance(hex: string): number {
  const channel = (i: number): number => {
    const c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

function contrastWithWhite(hex: string): number {
  return 1.05 / (luminance(hex) + 0.05);
}

/** Normalises `#fff` / `#FFFFFF` / `white` to lower-case `#rrggbb`. */
function normalise(colour: string): string {
  const c = colour.trim().toLowerCase();
  if (c === 'white') return WHITE;
  if (/^#[0-9a-f]{3}$/.test(c)) return `#${[...c.slice(1)].map((d) => d + d).join('')}`;
  return c;
}

/** Every paint value in the SVG: fill, stroke and stop-color attributes and style properties. */
function paints(svg: string): string[] {
  return [...svg.matchAll(/(?:^|[\s;"'])(?:fill|stroke|stop-color)\s*[=:]\s*["']?([^"';\s>]+)/g)].map((m) =>
    normalise(m[1] ?? ''),
  );
}

describe('icon SVGs', () => {
  it.each(SVGS)('%s uses only the Redmine reds and white', (name) => {
    const svg = readFileSync(join(ICONS, name), 'utf8');
    const used = paints(svg).filter((p) => p !== 'none' && !p.startsWith('url('));
    expect(used.length).toBeGreaterThan(0);
    for (const p of used) expect([...REDS, WHITE], p).toContain(p);
    // No colour hides outside a paint attribute either (any hex length, alpha included).
    for (const m of svg.matchAll(/#[0-9a-fA-F]+\b/g)) {
      expect([...REDS, WHITE], m[0]).toContain(normalise(m[0]));
    }
    expect(used).toContain(WHITE);
  });

  it.each(SVGS)('%s has no opacity, styles or other colour sources that would change the contrast', (name) => {
    const svg = readFileSync(join(ICONS, name), 'utf8');
    expect(svg).not.toMatch(/opacity|<style|\sstyle\s*=|\scolor\s*=|rgba?\(|hsla?\(|mix-blend|filter|<image/i);
  });

  it.each(SVGS)('%s: every red has a contrast of at least 4.5:1 with white', (name) => {
    const svg = readFileSync(join(ICONS, name), 'utf8');
    const reds = paints(svg).filter((p) => p.startsWith('#') && p !== WHITE);
    expect(reds.length).toBeGreaterThan(0);
    for (const red of reds) expect(contrastWithWhite(red), red).toBeGreaterThanOrEqual(4.5);
  });

  it('the contrast helper matches known values', () => {
    expect(contrastWithWhite('#000000')).toBeCloseTo(21, 5);
    expect(contrastWithWhite('#767676')).toBeGreaterThan(4.5);
    expect(contrastWithWhite('#d94939')).toBeLessThan(4.5);
  });

  it.each(SVGS)('%s carries the credit in an XML comment and in <metadata>', (name) => {
    const svg = readFileSync(join(ICONS, name), 'utf8');
    const comments = [...svg.matchAll(/<!--([\s\S]*?)-->/g)].map((m) => m[1] ?? '').join('\n');
    expect(comments).toContain(CREDIT);
    expect(comments).toContain(LICENCE_URL);
    const metadata = /<metadata>([\s\S]*?)<\/metadata>/.exec(svg)?.[1] ?? '';
    expect(metadata).toContain(CREDIT);
    expect(metadata).toContain(LICENCE_URL);
  });

  it('icon-small.svg is a 16-unit grid with integer coordinates, no gradients and no thin strokes', () => {
    const svg = readFileSync(join(ICONS, 'icon-small.svg'), 'utf8');
    expect(svg).toMatch(/viewBox="0 0 16 16"/);
    expect(svg).not.toMatch(/Gradient/i);
    expect(svg).not.toMatch(/<path\b/); // path data is hard to check for integers: use rect and polygon
    expect(svg).not.toMatch(/\sstyle\s*=|<style/);
    const geometry = [
      ...svg.matchAll(/\s(?:x|y|width|height|rx|ry|x1|y1|x2|y2|cx|cy|r|points|transform)\s*=\s*(?:"([^"]*)"|'([^']*)')/g),
    ].map((m) => [m[0], m[1] ?? m[2] ?? ''] as const);
    expect(geometry.length).toBeGreaterThan(0);
    for (const [attr, value = ''] of geometry) {
      for (const n of value.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []) expect(Number.isInteger(Number(n)), attr).toBe(true);
    }
    for (const m of svg.matchAll(/stroke-width\s*[=:]\s*["']?([\d.]+)/g)) {
      expect(Number(m[1])).toBeGreaterThanOrEqual(2);
    }
    // A stroke without a width is 1 unit wide.
    const strokes = [...svg.matchAll(/\sstroke\s*=\s*["']([^"']*)["']/g)].filter((m) => m[1] !== 'none');
    if (strokes.length > 0) expect(svg).toMatch(/stroke-width\s*=\s*["']\d/);
  });

  it('icon.svg has the light-to-dark shading of the logo: a vertical gradient, light at the top', () => {
    const svg = readFileSync(join(ICONS, 'icon.svg'), 'utf8');
    const gradient = /<linearGradient\b([^>]*)>([\s\S]*?)<\/linearGradient>/.exec(svg);
    expect(gradient).not.toBeNull();
    const attrs = gradient?.[1] ?? '';
    expect(attrs).toMatch(/x1="0" y1="0" x2="0" y2="1"/);
    const stops = [...(gradient?.[2] ?? '').matchAll(/stop-color="([^"]+)"/g)].map((m) => normalise(m[1] ?? ''));
    expect(stops.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < stops.length; i++) {
      expect(luminance(stops[i] ?? ''), `${stops[i - 1]} -> ${stops[i]}`).toBeLessThan(luminance(stops[i - 1] ?? ''));
    }
    const id = /\bid="([^"]+)"/.exec(attrs)?.[1];
    expect(svg).toMatch(new RegExp(`<rect width="128" height="128"[^>]*fill="url\\(#${id}\\)"`));
  });
});

describe('icon PNGs', () => {
  it('the render plan covers every size, 16 and 32 from the small SVG', () => {
    expect(ICON_SIZES).toEqual([16, 32, 48, 96, 128]);
    expect(iconPlan()).toEqual([
      { size: 16, svg: 'icon-small.svg', png: 'icon-16.png' },
      { size: 32, svg: 'icon-small.svg', png: 'icon-32.png' },
      { size: 48, svg: 'icon.svg', png: 'icon-48.png' },
      { size: 96, svg: 'icon.svg', png: 'icon-96.png' },
      { size: 128, svg: 'icon.svg', png: 'icon-128.png' },
    ]);
  });

  it.each(ICON_SIZES)('icon-%i.png is a PNG of that size', (size) => {
    const file = join(ICONS, `icon-${size}.png`);
    expect(existsSync(file)).toBe(true);
    const png = readFileSync(file);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.subarray(12, 16).toString('latin1')).toBe('IHDR');
    expect(png.readUInt32BE(16)).toBe(size);
    expect(png.readUInt32BE(20)).toBe(size);
  });
});

describe('icon licence and credits', () => {
  it('src/icons/LICENSE.md states the CC BY-SA 2.5 licence, the credit, its source and the GPL for the rest', () => {
    const text = read('src/icons/LICENSE.md');
    expect(text).toContain(CREDIT);
    expect(text).toContain(LICENCE_URL);
    expect(text).toContain('https://www.redmine.org/projects/redmine/wiki/Logo');
    expect(text).toContain('GPL-2.0');
  });

  it('README has a Credits section with the credit', () => {
    const readme = read('README.md');
    const credits = /^## Credits\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(readme)?.[1] ?? '';
    expect(credits).toContain(CREDIT);
    expect(credits).toContain(LICENCE_URL);
  });

  it('LICENSE stays the GPL text', () => {
    expect(read('LICENSE')).toContain('GNU GENERAL PUBLIC LICENSE');
    expect(read('LICENSE')).toContain('Version 2, June 1991');
  });

  it('the options page uses the 32 px icon as favicon', () => {
    const html = read('src/options/options.html');
    expect(html).toMatch(/<link rel="icon" type="image\/png" href="\.\.\/icons\/icon-32\.png">/);
  });
});
