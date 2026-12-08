// One manifest source for every build target. tools/build.mjs writes the result to dist/<target>/manifest.json.

export type Target = 'chrome' | 'firefox' | 'chrome-e2e';

export const TARGETS: readonly Target[] = ['chrome', 'firefox', 'chrome-e2e'];

export const GECKO_ID = 'boards-for-redmine@redmine-extensions';

/** The project's GitHub repository. Releases and the Firefox update manifest live there. */
export const REPOSITORY_URL = 'https://github.com/SNGomashie/redmine_extensions';

/**
 * Where Firefox looks for updates: the `updates.json` attached to the latest release (written by
 * tools/updates-json.mjs). Reachable only while the repository is public.
 */
export const UPDATE_URL = `${REPOSITORY_URL}/releases/latest/download/updates.json`;

/** Origin the e2e tests run against. Granted at install in the test build only. */
const E2E_HOST_PERMISSIONS = ['http://redmine/*'];

/** Icon sizes in every target; tools/render-icons.mjs renders src/icons/icon-<size>.png for each. */
export const ICON_SIZES: readonly number[] = [16, 32, 48, 96, 128];

export interface Manifest {
  manifest_version: 3;
  name: string;
  description: string;
  version: string;
  default_locale: string;
  icons: Record<string, string>;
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
      update_url: string;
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
    icons: Object.fromEntries(ICON_SIZES.map((size) => [String(size), `icons/icon-${size}.png`])),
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
        update_url: UPDATE_URL,
      },
    };
  }
  if (target === 'chrome-e2e') {
    manifest.host_permissions = [...E2E_HOST_PERMISSIONS];
  }
  return manifest;
}
