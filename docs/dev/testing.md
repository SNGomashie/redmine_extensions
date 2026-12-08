# Testing

## check.sh

`tools/check.sh` is the gate. It runs inside the devcontainer and in CI.

| Mode | Steps |
|---|---|
| `tools/check.sh` | lint typecheck i18n unit build weblint e2e |
| `tools/check.sh --changed` | every fast step; e2e when the changed files can affect it |
| `tools/check.sh --quick` | lint typecheck unit |
| `tools/check.sh --only STEP [--match NAME]` | one step |

Each step runs an npm script. Step logs go to `tmp/check/<step>.log`.

| Step | npm script | What it does |
|---|---|---|
| lint | `lint` | `shellcheck` on the shell scripts, then ESLint (`eslint.config.js`) on `src/`, `tests/`, `tools/` and the config files |
| typecheck | `typecheck` | `tsc --noEmit` over `src/`, `tests/`, `tools/*.mjs` (JSDoc types, `checkJs`) and the config files |
| i18n | `i18n` | `tools/check-i18n.mjs`: every `t('key')` and `__MSG_key__` in `src/` is in `messages.json`, and every key there is used |
| unit | `test:unit` | Vitest (`vitest.config.ts`) on `tests/unit/**/*.test.ts` |
| build | `build` | `tools/build.mjs`: `dist/chrome`, `dist/firefox`, `dist/chrome-e2e` |
| weblint | `lint:ext` | `web-ext lint --self-hosted` on `dist/firefox`; errors fail, warnings do not |
| e2e | `test:e2e` | Playwright on `tests/e2e/**/*.spec.ts`; "no e2e tests" when there are none |

ESLint forbids `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function` and
`any`. `tests/unit/lint-rules.test.ts` lints in-memory snippets with the project config to prove each rule fires.

`npm run watch` rebuilds every target on change (`tools/build.mjs --watch`).

## Layers

- `tests/unit/**/*.test.ts`: Vitest. Pure modules, DOM code under happy-dom, the REST client with a mocked `fetch`.
  `tests/unit/fakes/chrome.ts`: `installChromeFake()` puts an in-memory `chrome` on `globalThis` (storage areas
  with `onChanged`, permissions with a settable `answer` and `required` origins, scripting that throws on duplicate
  ids, runtime events, `i18n.getMessage` returning the key, or `key:sub1,sub2` with substitutions).
  `FakeEvent.fire()` calls the listeners; `flush()` lets pending fake calls finish. `uninstallChromeFake()` in
  `afterEach`. HTML of real Redmine pages for parser tests: `tests/unit/fixtures/<area>/`, captured from the
  devcontainer Redmine with keys and CSRF tokens replaced by placeholders. REST JSON fixtures:
  `tests/unit/fixtures/redmine/` (seeded `boards-demo`, user alice, `api_key` removed). `tests/unit/fakes/redmine.ts`:
  `fixture(name)` parses one; `routeFetch(url => body)` is a `fetch` mock that answers by URL;
  `requestedUrls(fetchFn)` lists the requested URLs.
  Tools written as `.mjs` export a pure core for unit tests (for example `findI18nProblems` in
  `tools/check-i18n.mjs`) and only run their `main()` when started directly.
  Shell tools are tested by running them: `tests/unit/package.test.ts` runs `tools/package.sh` through
  `child_process` (it rebuilds `dist/`) and reads the zips with `unzip`.
  `tests/unit/workflows.test.ts` reads every `.github/workflows/*.yml` by indentation (no YAML dependency) and
  enforces CONTRIBUTING "Workflow changes": actions pinned to a full SHA with a version comment, no `${{ }}` in
  `run:` scripts, read-only top-level `permissions` plus `permissions` on every job, checkouts with
  `persist-credentials: false`. It also pins the shape of the CI workflow.
- `tests/e2e/**/*.spec.ts`: Playwright. The real extension in Chromium against the stock Redmine in the
  devcontainer (`http://redmine:3000`).

## End-to-end tests

`playwright.config.ts`: `testDir` `tests/e2e`, one worker, no retries, 60 s per test, results in
`tmp/e2e-results`, a screenshot only on failure. `REDMINE_URL` sets the Redmine under test (default
`http://redmine:3000`).

Run one spec or test by name: `tools/check.sh --only e2e --match smoke` (builds first, then `playwright test -g`).

`tests/e2e/global-setup.ts` runs once. It waits up to 120 s for `<redmine>/login` to answer 200 and fails with a
clear message otherwise. Then it reads the admin API key (HTTP Basic `admin:admin` on `/users/current.json`) into
the environment for the REST factory.

Fixtures (`tests/e2e/support/fixtures.ts`; import `test` and `expect` from there):

| Fixture | What it gives |
|---|---|
| `context` | A fresh Chromium profile per test (temp user-data dir, removed after), `channel: 'chromium'`, headless, with `dist/chrome-e2e` loaded. Fails at once if the build is missing; the browser does not get the admin key in its environment |
| `extensionId` | The extension id, from the service worker URL |
| `optionsPage()` | Opens the options page in a new tab and returns the page |
| `redmineUrl` | The Redmine under test, no trailing slash |

`loginAs(page, login, password)` (`tests/e2e/support/login.ts`) fills and submits Redmine's own login form.
`openActive(page, url)` (`tests/e2e/support/pages.ts`) reloads `url` until the content script has marked the page
(it registers a moment after a site is added).
Board helpers (`tests/e2e/support/board.ts`): `openBoard(fixtures, project, login?)` adds the site, signs in
(password `<login>-password` by default) and opens the board from the Kanban tab; `cell(page, status, assignee)`,
`cardOf(page, issue)`, `counts(page)` locators; `dragOver(page, from, to)` (button still down) and `dragTo` (with
release).
Touch (`tests/e2e/support/touch.ts`): `await Finger.of(page)` sends real touches through CDP
`Input.dispatchTouchEvent`: `down(point)`, `move(point, steps?, delayMs?)`, `up()`, `longPress(point, ms?)`. The
context needs `hasTouch`: `test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })` (the `context`
fixture passes `viewport` and `hasTouch` on).

Admin forms (`tests/e2e/support/admin.ts`), for what REST cannot do: `ensureTracker(name, disabled?)` creates the
global tracker `name` once (reused on later runs) and sets its core fields to all but `disabled`. Redmine clears a
disabled field whenever an issue is saved: set the value first, then disable the field.

REST factory (`tests/e2e/support/redmine.ts`), acting as admin:

| Function | Does |
|---|---|
| `createProject(name?)` | Private project `e2e-<timestamp>-<random>`, all trackers, issue + time tracking modules |
| `addMember(project, login, roleName)` | Adds a user with a role (`'Developer'`, `'Reporter'`, ...) |
| `addGroupMember(project, groupName, roleName)` | Adds a group (`'Team Blue'`) with a role |
| `createIssue(project, attrs)` | Creates an issue; `attrs` as the REST API takes them (`subject`, `tracker_id`, ...) |
| `updateIssue(id, attrs)` | PUT; re-read with `getIssue` to check, Redmine drops fields silently |
| `getIssue(id, include?)` | Reads an issue |
| `userId(login)`, `groupId(name)` | Ids for `assigned_to_id` and similar fields |
| `setProjectModules(project, names)` | Sets the enabled modules (`['time_tracking']` turns issue tracking off) |
| `deleteProject(project)` | Deletes the project |

**Data isolation.** Each spec creates its own project, members and issues with the factory and deletes the
project in `afterAll`. A spec never reads or changes `boards-demo` issues or another spec's data. The database
persists across runs: never rely on issue ids or counts outside your own project.

Screenshots of key moments go to `tmp/screenshots/<name>.png`.

## Test Redmine

The `redmine` service runs the stock image. The `redmine-seed` service prepares it once:
REST API on, users `admin`, `alice`, `bob`, `carol`, group "Team Blue", project `boards-demo`.

End-to-end tests create their own projects and issues through the REST API. They never depend on each other's data.

## CI

`.github/workflows/ci.yml` runs the same `tools/check.sh` steps on GitHub Actions (ubuntu runner, no
devcontainer). Job `versions` reads `tools/versions.env`. Job `checks` runs ShellCheck and `tools/check.sh --only`
for lint, typecheck, i18n, unit, build and weblint. Job `e2e` starts `db` and `redmine` from
`.devcontainer/docker-compose.yml`, runs `redmine-seed`, maps `redmine` to `127.0.0.1` in `/etc/hosts`, installs
Playwright Chromium for the version in `package.json` and runs `tools/check.sh --only e2e` with
`REDMINE_URL=http://redmine:3020` (the published port). On failure it uploads `tmp/e2e-results` and `tmp/check`.
Job `zizmor` audits the workflows with a pinned zizmor version (bump it on purpose: new releases add audits).

`tests/unit/workflows.test.ts` also pins the shape of `codeql.yml`, `scorecard.yml` and `release.yml` (step order,
release job permissions). `tests/unit/repository.test.ts` checks `.github/dependabot.yml` (prefixes the commit-msg
hook accepts), `.github/zizmor.yml`, the templates, and that `tools/github-settings.sh` allows exactly the
third-party actions the workflows use and requires exactly the `ci.yml` job names. It also runs
`tools/release-notes.sh` against temporary `package.json` and `CHANGELOG.md` files.

## Firefox

`web-ext lint` checks `dist/firefox` in every run. Firefox behaviour is checked by hand before each release.
It runs with `--self-hosted`: the Firefox manifest has an `update_url`, which plain `web-ext lint` reports as an
error for add-ons hosted on addons.mozilla.org. Ours is signed as unlisted and updates from the GitHub releases.
The one expected warning is that `data_collection_permissions` needs Firefox for Android 142.
