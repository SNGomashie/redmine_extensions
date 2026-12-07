// One manifest source for every build target. tools/build.mjs writes the result to dist/<target>/manifest.json.

export type Target = 'chrome' | 'firefox' | 'chrome-e2e';

export const TARGETS: readonly Target[] = ['chrome', 'firefox', 'chrome-e2e'];

export const GECKO_ID = 'boards-for-redmine@redmine-extensions';

/** Origin the e2e tests run against. Granted at install in the test build only. */
const E2E_HOST_PERMISSIONS = ['http://redmine/*'];

export interface Manifest {
  manifest_version: 3;
  name: string;
  description: string;
  version: string;
  default_locale: string;
  permissions: string[];
  optional_host_permissions: string[];
  host_permissions?: string[];
  background: { service_worker: string } | { scripts: string[] };
  options_ui: { page: string; open_in_tab: boolean };
  content_scripts?: unknown[];
  browser_specific_settings?: {
    gecko: {
      id: string;
      strict_min_version: string;
      data_collection_permissions: { required: string[] };
    };
  };
}

export function buildManifest(target: Target, version: string): Manifest {
  const manifest: Manifest = {
    manifest_version: 3,
    name: '__MSG_ext_name__',
    description: '__MSG_ext_description__',
    version,
    default_locale: 'en',
    permissions: ['storage', 'scripting'],
    optional_host_permissions: ['http://*/*', 'https://*/*'],
    background: { service_worker: 'background.js' },
    options_ui: { page: 'options/options.html', open_in_tab: true },
  };
  if (target === 'firefox') {
    manifest.background = { scripts: ['background.js'] };
    manifest.browser_specific_settings = {
      gecko: {
        id: GECKO_ID,
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['none'] },
      },
    };
  }
  if (target === 'chrome-e2e') {
    manifest.host_permissions = [...E2E_HOST_PERMISSIONS];
  }
  return manifest;
}
