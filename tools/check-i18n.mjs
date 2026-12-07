#!/usr/bin/env node
// Checks src/_locales/en/messages.json against the keys the code uses.
// Used keys: t('key') in src/**/*.ts, __MSG_key__ in src/**/*.{ts,html,css}.
// Fails, listing them, on missing keys (used, not defined) and unused keys (defined, never used).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const T_CALL = /\bt\(\s*(['"`])([A-Za-z0-9_]+)\1/g;
const MSG_REF = /__MSG_([A-Za-z0-9_]+)__/g;

/**
 * @param {Record<string, unknown>} messages parsed messages.json
 * @param {{ path: string, text: string }[]} files source files to scan
 * @returns {{ missing: string[], unused: string[] }} sorted key lists
 */
export function findI18nProblems(messages, files) {
  /** @type {Set<string>} */
  const used = new Set();
  for (const { path, text } of files) {
    if (path.endsWith('.ts')) {
      for (const m of text.matchAll(T_CALL)) if (m[2]) used.add(m[2]);
    }
    if (/\.(ts|html|css)$/.test(path)) {
      for (const m of text.matchAll(MSG_REF)) if (m[1]) used.add(m[1]);
    }
  }
  const defined = new Set(Object.keys(messages));
  return {
    missing: [...used].filter((k) => !defined.has(k)).sort(),
    unused: [...defined].filter((k) => !used.has(k)).sort(),
  };
}

/**
 * @param {string} dir
 * @returns {string[]}
 */
function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && /\.(ts|html|css)$/.test(e.name))
    .map((e) => join(e.parentPath, e.name));
}

function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const src = join(root, 'src');
  /** @type {unknown} */
  const parsed = JSON.parse(readFileSync(join(src, '_locales/en/messages.json'), 'utf8'));
  const messages = /** @type {Record<string, unknown>} */ (parsed);
  const files = listFiles(src).map((p) => ({ path: relative(root, p), text: readFileSync(p, 'utf8') }));
  const { missing, unused } = findI18nProblems(messages, files);
  if (missing.length) console.error(`Missing keys (used, not in messages.json): ${missing.join(', ')}`);
  if (unused.length) console.error(`Unused keys (in messages.json, never used): ${unused.join(', ')}`);
  if (missing.length || unused.length) process.exit(1);
  console.log(`i18n: ${Object.keys(messages).length} keys, all used and defined.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
