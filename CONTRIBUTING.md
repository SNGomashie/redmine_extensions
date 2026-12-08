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
npm run package                              # zips for Chrome and Firefox in dist/ (release steps: docs/dev/release-checklist.md)
npm run icons                                # render src/icons/*.svg to the committed PNGs
```

The npm scripts behind `tools/check.sh`: `lint` (ESLint), `typecheck` (`tsc` over `src/`, `tests/` and
`tools/*.mjs`), `i18n` (`tools/check-i18n.mjs`: missing and unused message keys), `test:unit` (Vitest),
`build` (`tools/build.mjs`), `lint:ext` (`web-ext lint --self-hosted` on `dist/firefox`) and `test:e2e` (Playwright).
Each step's log is in `tmp/check/<step>.log`.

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
- `src/icons/`: the icon SVGs and the PNGs `npm run icons` renders from them (commit both). The icon files are
  CC BY-SA 2.5 (`src/icons/LICENSE.md`).
- `tests/unit/`, `tests/e2e/`, `tools/`.

**Anonymous files.** Code, comments, tests and docs hold no personal names, emails or host paths. The only
exception is a credit a licence requires, such as the icon's "Based on the Redmine logo, Copyright (C) 2009 Martin
Herr, CC BY-SA 2.5".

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
`src/manifest.ts` is loaded by `tools/build.mjs` through Node's type stripping, so it uses erasable TypeScript only
(no `enum`). Tools in `tools/*.mjs` carry JSDoc types (checked by `tsc`) and export their testable logic as pure
functions.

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

`main` only takes squash-merged pull requests with green checks. CI (`.github/workflows/ci.yml`) runs on every
push and pull request:
- **Versions**: reads `tools/versions.env` for the other jobs;
- **Checks**: ShellCheck, then `tools/check.sh --only` for lint, typecheck, i18n, unit, build and weblint;
- **E2E tests**: the Playwright tests against a stock Redmine started from `.devcontainer/docker-compose.yml`
  (test results are uploaded when they fail);
- **Workflow security (zizmor)**: an audit of the GitHub Actions workflows.

`tests/unit/workflows.test.ts` checks the workflow rules below, so `tools/check.sh` catches most mistakes locally.

**Workflow changes.** Pin every action (GitHub-owned ones too) to a full commit SHA with a version comment
(`uses: owner/action@<sha> # vX.Y.Z`); Dependabot updates both. A new third-party action must also be added to the
allow-list in `tools/github-settings.sh`, and a renamed CI job to its required checks
(`tests/unit/repository.test.ts` checks both). Give jobs the least `permissions` they need, and pass `${{ }}` values to
`run:` scripts through `env:`, never inline.

## Releases

Steps: [docs/dev/release-checklist.md](docs/dev/release-checklist.md). In short: bump `version` in `package.json`,
move the CHANGELOG "Unreleased" entries to a dated `[<version>] - <YYYY-MM-DD>` section, merge that pull request, then push the tag
`v<version>` on the squash-merge commit. Only repository admins can push `v*` tags.

The tag starts `.github/workflows/release.yml`. It runs the full CI first. Then a read-only job checks that the tag
is `v<package.json version>` and that `CHANGELOG.md` has a section for it (`tools/release-notes.sh`), and packages
the zips and `updates.json` with `tools/package.sh`. Job `sign-firefox` has Mozilla sign the Firefox build as an
unlisted add-on: it installs only the pinned `web-ext` (`npm ci --ignore-scripts`, no cache), uploads the Firefox
build and a `git archive` of the tag (the source code Mozilla asks for with bundled code) with
`web-ext sign --channel=unlisted`, and keeps the signed `boards-for-redmine-<version>-firefox.xpi`. It needs the
repository secrets `AMO_JWT_ISSUER` and `AMO_JWT_SECRET`: an API key and secret from addons.mozilla.org (Developer
Hub > Tools > Manage API Keys). Only the signing step gets them; without them the job fails and nothing is
published. A last job, which runs no repository or npm code, writes `SHA256SUMS`, attests build provenance and
publishes a GitHub release with the zips, the signed `.xpi`, `updates.json`, the checksums and the CHANGELOG
section as notes. Check a downloaded file with `sha256sum -c SHA256SUMS --ignore-missing` and
`gh attestation verify <file> --repo SNGomashie/redmine_extensions`.

**Repository settings.** `tools/github-settings.sh` applies the GitHub settings (run it as a repository admin with
the GitHub CLI): squash merges only, branches deleted after merge, Dependabot alerts and security updates, secret
scanning, private vulnerability reporting, an Actions allow-list, and rulesets for `main` (pull requests with the CI
checks) and `v*` tags. Security scans: CodeQL (`codeql.yml`) and OpenSSF Scorecard (`scorecard.yml`). While the repository is private, the Actions variable `PRIVATE_REPO=true` skips both and the release's
provenance attestation (GitHub offers them on public repositories only); delete the variable when it goes public. Dependabot
(`.github/dependabot.yml`) opens monthly updates for npm, GitHub Actions and the devcontainer images; it never bumps
`@playwright/test`, which moves with the devcontainer image, and skips TypeScript major versions until TypeScript 7.1
and a stable `typescript-eslint` support them. The versions in `tools/versions.env` are bumped by hand.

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
