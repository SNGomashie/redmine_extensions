import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const DIST = join(ROOT, 'dist');

/** @returns the version in package.json */
function version(): string {
  const pkg: unknown = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  return (pkg as { version: string }).version;
}

function zipPath(target: string): string {
  return join(DIST, `boards-for-redmine-${version()}-${target}.zip`);
}

function entries(zip: string): string[] {
  return execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).split('\n').filter(Boolean);
}

function manifestOf(zip: string): Record<string, unknown> {
  const text = execFileSync('unzip', ['-p', zip, 'manifest.json'], { encoding: 'utf8' });
  const value: unknown = JSON.parse(text);
  return value as Record<string, unknown>;
}

describe('tools/package.sh', () => {
  let status: number | null = null;
  let output = '';

  beforeAll(() => {
    const run = spawnSync('tools/package.sh', [], { cwd: ROOT, encoding: 'utf8', timeout: 170_000 });
    status = run.status;
    output = `${run.stdout}\n${run.stderr}`;
  }, 180_000);

  it('exits 0', () => {
    expect(status, output).toBe(0);
  });

  it('writes a zip for Chrome and one for Firefox, and none for the test build', () => {
    expect(existsSync(zipPath('chrome'))).toBe(true);
    expect(existsSync(zipPath('firefox'))).toBe(true);
    const zips = readdirSync(DIST).filter((f) => f.endsWith('.zip'));
    expect(zips.sort()).toEqual([`boards-for-redmine-${version()}-chrome.zip`, `boards-for-redmine-${version()}-firefox.zip`]);
  });

  it('puts the manifest at the zip root', () => {
    for (const target of ['chrome', 'firefox']) {
      const names = entries(zipPath(target));
      expect(names).toContain('manifest.json');
      expect(names).toContain('background.js');
      expect(names).toContain('_locales/en/messages.json');
      expect(names.some((n) => n.startsWith(`${target}/`))).toBe(false);
    }
  });

  it('gives Chrome a service worker and Firefox an event page', () => {
    const chrome = manifestOf(zipPath('chrome'));
    const firefox = manifestOf(zipPath('firefox'));
    expect(chrome['background']).toEqual({ service_worker: 'background.js' });
    expect(firefox['background']).toHaveProperty('scripts');
    expect(firefox['background']).not.toHaveProperty('service_worker');
    expect(firefox).toHaveProperty('browser_specific_settings');
  });

  it('ships no host_permissions and no source maps', () => {
    for (const target of ['chrome', 'firefox']) {
      const manifest = manifestOf(zipPath(target));
      expect(manifest).not.toHaveProperty('host_permissions');
      const scripts = entries(zipPath(target)).filter((n) => n.endsWith('.js'));
      expect(scripts.length).toBeGreaterThan(0);
      for (const script of scripts) {
        const js = execFileSync('unzip', ['-p', zipPath(target), script], { encoding: 'utf8' });
        expect(js, script).not.toContain('sourceMappingURL');
      }
      expect(entries(zipPath(target)).filter((n) => n.endsWith('.map'))).toEqual([]);
    }
  });
});
