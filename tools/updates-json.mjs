#!/usr/bin/env node
// Writes dist/updates.json, the Firefox update manifest each release attaches. The Firefox manifest's
// browser_specific_settings.gecko.update_url points at the copy on the latest release; it lists the signed .xpi of
// that release.
//
// Usage: node tools/updates-json.mjs <version>   (tools/package.sh runs it)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GECKO_ID, REPOSITORY_URL } from '../src/manifest.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** @typedef {{ addons: Record<string, { updates: { version: string, update_link: string }[] }> }} UpdatesJson */

/**
 * The update manifest for one release.
 * @param {string} version the release version, `x.y.z`
 * @returns {UpdatesJson}
 */
export function updatesJson(version) {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
    throw new Error(`Version must be x.y.z (digits only), got ${JSON.stringify(version)}.`);
  }
  const xpi = `boards-for-redmine-${version}-firefox.xpi`;
  return {
    addons: {
      [GECKO_ID]: {
        updates: [{ version, update_link: `${REPOSITORY_URL}/releases/download/v${version}/${xpi}` }],
      },
    },
  };
}

function main() {
  const version = process.argv[2] ?? '';
  const json = updatesJson(version);
  mkdirSync(join(ROOT, 'dist'), { recursive: true });
  writeFileSync(join(ROOT, 'dist/updates.json'), `${JSON.stringify(json, null, 2)}\n`);
  console.log('Wrote dist/updates.json');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
