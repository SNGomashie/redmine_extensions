// Settings shared by the Playwright config, the global setup and the specs.

/** Redmine under test, without a trailing slash. `REDMINE_URL` overrides the devcontainer default. */
export function redmineUrl(): string {
  return (process.env['REDMINE_URL'] ?? 'http://redmine:3000').replace(/\/+$/, '');
}

/** Environment variable the global setup fills with the admin API key. */
export const ADMIN_KEY_ENV = 'RB_E2E_ADMIN_API_KEY';

export function adminApiKey(): string {
  const key = process.env[ADMIN_KEY_ENV];
  if (!key) throw new Error(`${ADMIN_KEY_ENV} is not set: run the tests through Playwright (global setup reads it).`);
  return key;
}
