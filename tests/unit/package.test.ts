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

  it.each(['chrome', 'firefox', 'chrome-e2e'])('dist/%s has every manifest icon and the icon licence', (target) => {
    const dir = join(DIST, target);
    const manifest: unknown = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    const icons = (manifest as { icons?: Record<string, string> }).icons ?? {};
    expect(Object.keys(icons).sort((a, b) => Number(a) - Number(b))).toEqual(['16', '32', '48', '96', '128']);
    for (const file of Object.values(icons)) expect(existsSync(join(dir, file)), file).toBe(true);
    expect(existsSync(join(dir, 'icons/LICENSE.md'))).toBe(true);
  });

  it('writes dist/updates.json pointing at the Firefox .xpi of this version', () => {
    const updates: unknown = JSON.parse(readFileSync(join(DIST, 'updates.json'), 'utf8'));
    expect(updates).toEqual({
      addons: {
        'boards-for-redmine@redmine-extensions': {
          updates: [
            {
              version: version(),
              update_link: `https://github.com/SNGomashie/redmine_extensions/releases/download/v${version()}/boards-for-redmine-${version()}-firefox.xpi`,
            },
          ],
        },
      },
    });
  });

  it('gives the Firefox zip the update URL', () => {
    const gecko = (manifestOf(zipPath('firefox'))['browser_specific_settings'] as { gecko: Record<string, unknown> }).gecko;
    expect(gecko['update_url']).toBe('https://github.com/SNGomashie/redmine_extensions/releases/latest/download/updates.json');
    expect(manifestOf(zipPath('chrome'))).not.toHaveProperty('browser_specific_settings');
  });

  it('puts the icons and their licence in both zips', () => {
    for (const target of ['chrome', 'firefox']) {
      const names = entries(zipPath(target));
      for (const size of [16, 32, 48, 96, 128]) expect(names).toContain(`icons/icon-${size}.png`);
      expect(names).toContain('icons/LICENSE.md');
    }
  });
});
