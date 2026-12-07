# Contributing

Thanks for helping. This file holds the project conventions. Keep changes small and focused, one logical change
per pull request.

## Environment

- Develop in the devcontainer (`.devcontainer/`). Services:
  - `app`: Node, npm and Playwright Chromium. The repository is mounted at `/workspace`.
  - `redmine`: a stock Redmine image. `http://redmine:3000` from `app`, `http://localhost:3020` from the host.
  - `redmine-seed`: a one-shot job that switches the REST API on and creates demo users and the `boards-demo`
    project.
  - `db`: PostgreSQL.
- Drive it from the host with `tools/dev-container.sh` (`up`, `shell`, `run <cmd>`, `watch`, `status`, `down`).
- The extension must work on a stock Redmine. Never patch or extend the `redmine` service.
- Versions are pinned in `tools/versions.env` only (`.devcontainer/.env` is a symlink to it). `PLAYWRIGHT_VERSION`
  must equal `@playwright/test` in `package.json`. To bump, edit both and rebuild the container. CI reads the same
  file.
- Personal compose overrides go in `.devcontainer/docker-compose.local.yml` (ignored by git).
- Logins: `admin` / `admin`, `alice` / `alice-password`, `bob` / `bob-password`, `carol` / `carol-password`
  (Reporter, read-only).

## Commands

Inside the container:

```sh
tools/check.sh --quick                       # lint + typecheck + unit tests, while working
tools/check.sh --only e2e --match Drag       # one step: lint typecheck i18n unit build weblint e2e
tools/check.sh --changed                     # before each commit
tools/check.sh                               # everything
npm run build                                # dist/chrome, dist/firefox, dist/chrome-e2e
npm run watch                                # rebuild on change
```

To try a build, load `dist/chrome` (chrome://extensions > "Load unpacked") or `dist/firefox`
(about:debugging > "Load Temporary Add-on") in your own browser. Then add `http://localhost:3020` in the
extension options.

## Code conventions

**Layout.**
- `src/manifest.ts`: one manifest source; `tools/build.mjs` emits one manifest per browser.
- `src/background/`: site permissions and content-script registration.
- `src/content/`: the content script: origin check, route detection, feature modules.
- `src/features/<module>/`: one folder per feature module (`kanban/`).
- `src/lib/redmine/`: the typed REST client and endpoint functions. `src/lib/`: browser wrapper, storage, DOM
  builder, i18n, URL helpers.
- `src/options/`: the options page. `src/_locales/en/messages.json`: every user-visible string.
- `tests/unit/`, `tests/e2e/`, `tools/`.

**Redmine access.**
- Only the REST API with the user's API key (`X-Redmine-API-Key`) and pages the logged-in user sees. Never require
  admin rights or a Redmine setting other than "Enable REST web service".
- Build every URL from the configured base URL. Redmine may live under a sub-path.
- Redmine can silently ignore a field the user may not change. After an update, read the issue again and compare.

**Security.**
- Never `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `document.write` with data. Build nodes and set
  `textContent`.
- No `eval`, `new Function`, remote scripts or remote CSS.
- Permissions: `storage`, `scripting` and optional host permissions only.
- The API key is stored in `storage.local` only. It never goes to `storage.sync`, logs, URLs or the page DOM.
- The content script acts only on configured Redmine sites.

**i18n.** Every user-visible string is a key in `src/_locales/en/messages.json`. Keys are `snake_case` with an area
prefix (`kanban_`, `options_`, `common_`). `tools/check.sh` fails on missing and unused keys.

**UI.** Plain DOM, no framework. Reuse Redmine's markup and CSS classes so themes keep working. Extension classes
and ids are prefixed `rb-`. Board-only URL parameters are prefixed `rb_`.

**TypeScript.** Strict mode, no `any`, ESLint clean. Pure logic lives in modules without DOM or browser API access.
File names are `kebab-case.ts`.

**Dependencies.** No runtime dependencies. New dev dependencies only after discussion. Exact versions; the lockfile
is committed.

## Tests

- Write the failing test first, see it fail for the right reason, then implement.
- Never skip, weaken or delete a test to get green.
- `tests/unit/**/*.test.ts`: Vitest. Pure modules; DOM code under happy-dom; the REST client with a mocked `fetch`.
- `tests/e2e/**/*.spec.ts`: Playwright with the real extension in Chromium, against the devcontainer Redmine. Use
  real input (clicks, mouse drags, touch events), never direct calls into extension code. Each spec creates its own
  project and issues through REST.
- Firefox: `web-ext lint` runs in every check; behaviour is checked by hand before a release.
- When you add a new area, extend `E2E_RE` / `EVERYTHING_RE` at the top of `tools/check.sh`.
- Details: [docs/dev/testing.md](docs/dev/testing.md). Architecture: [docs/dev/architecture.md](docs/dev/architecture.md).

## Pull requests

A change is ready when:
1. its tests pass and `tools/check.sh --changed` is green;
2. a user-visible change is reachable from the normal UI;
3. the docs it touches (README, `docs/dev/`, CHANGELOG "Unreleased") are updated in the same change.

`main` only takes squash-merged pull requests with green checks.

**Workflow changes.** Pin every third-party action to a full commit SHA with a version comment
(`uses: owner/action@<sha> # vX.Y.Z`); Dependabot updates both. A new third-party action must also be added to the
allow-list in `tools/github-settings.sh`. Give jobs the least `permissions` they need, and pass `${{ }}` values to
`run:` scripts through `env:`, never inline.

## Commits

[Conventional Commits](https://www.conventionalcommits.org), checked by `.githooks/commit-msg`
(`git config core.hooksPath .githooks`; `post-create.sh` sets it):

```
<type>(<scope>)!: <subject>

<body: 2-5 lines, what changed and why>
```

- Types: `build chore ci docs feat fix perf refactor revert style test`.
- Scopes (optional): `kanban options api ui i18n build devcontainer deps tools test docs ci`.
  To add a scope, update the hook and this list together.
- Header at most 72 characters, no trailing period. `!` marks a breaking change.
- Never use `--no-verify`.
