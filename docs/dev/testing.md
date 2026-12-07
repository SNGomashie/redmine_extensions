# Testing

## check.sh

`tools/check.sh` is the gate. It runs inside the devcontainer and in CI.

| Mode | Steps |
|---|---|
| `tools/check.sh` | lint typecheck i18n unit build weblint e2e |
| `tools/check.sh --changed` | every fast step; e2e when the changed files can affect it |
| `tools/check.sh --quick` | lint typecheck unit |
| `tools/check.sh --only STEP [--match NAME]` | one step |

Each step runs an npm script (`lint`, `typecheck`, `i18n`, `test:unit`, `build`, `lint:ext`, `test:e2e`).
Step logs go to `tmp/check/<step>.log`.

## Layers

- `tests/unit/**/*.test.ts`: Vitest. Pure modules, DOM code under happy-dom, the REST client with a mocked `fetch`.
- `tests/e2e/**/*.spec.ts`: Playwright. The real extension in Chromium against the stock Redmine in the
  devcontainer (`http://redmine:3000`).

## Test Redmine

The `redmine` service runs the stock image. The `redmine-seed` service prepares it once:
REST API on, users `admin`, `alice`, `bob`, `carol`, group "Team Blue", project `boards-demo`.

End-to-end tests create their own projects and issues through the REST API. They never depend on each other's data.

## Firefox

`web-ext lint` checks `dist/firefox` in every run. Firefox behaviour is checked by hand before each release.
