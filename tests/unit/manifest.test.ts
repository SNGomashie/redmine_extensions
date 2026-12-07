import { describe, expect, it } from 'vitest';
import { buildManifest, type Target } from '../../src/manifest';

const targets: Target[] = ['chrome', 'firefox', 'chrome-e2e'];

describe('buildManifest', () => {
  it.each(targets)('%s: common MV3 fields', (target) => {
    const m = buildManifest(target, '1.2.3');
    expect(m.manifest_version).toBe(3);
    expect(m.version).toBe('1.2.3');
    expect(m.name).toBe('__MSG_ext_name__');
    expect(m.description).toBe('__MSG_ext_description__');
    expect(m.default_locale).toBe('en');
    expect(m.permissions).toEqual(['storage', 'scripting']);
    expect(m.optional_host_permissions).toEqual(['http://*/*', 'https://*/*']);
    expect(m.options_ui).toEqual({ page: 'options/options.html', open_in_tab: true });
  });

  it.each(targets)('%s: no <all_urls> and no broad required host permissions', (target) => {
    const m = buildManifest(target, '1.0.0');
    expect(JSON.stringify(m)).not.toContain('<all_urls>');
    for (const p of m.host_permissions ?? []) {
      expect(p).not.toMatch(/^(\*|https?):\/\/\*\//);
    }
    expect(m.content_scripts).toBeUndefined();
  });

  it('chrome: service worker background, no gecko, no host_permissions', () => {
    const m = buildManifest('chrome', '1.0.0');
    expect(m.background).toEqual({ service_worker: 'background.js' });
    expect(m.browser_specific_settings).toBeUndefined();
    expect(m.host_permissions).toBeUndefined();
  });

  it('firefox: event page background and gecko settings', () => {
    const m = buildManifest('firefox', '1.0.0');
    expect(m.background).toEqual({ scripts: ['background.js'] });
    expect(m.browser_specific_settings).toEqual({
      gecko: {
        id: 'boards-for-redmine@redmine-extensions',
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['none'] },
      },
    });
    expect(m.host_permissions).toBeUndefined();
  });

  it('chrome-e2e: chrome manifest plus the test origin', () => {
    const m = buildManifest('chrome-e2e', '1.0.0');
    expect(m.background).toEqual({ service_worker: 'background.js' });
    expect(m.browser_specific_settings).toBeUndefined();
    expect(m.host_permissions).toEqual(['http://redmine/*']);
  });
});
