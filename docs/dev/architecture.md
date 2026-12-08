# Architecture

Boards for Redmine is a Manifest V3 browser extension for Chrome and Firefox. It adds a Kanban board to an
unmodified Redmine 7. It talks to Redmine only through the REST API and the pages a logged-in user sees.

This file describes what exists. It grows with each feature.

## Build

`tools/build.mjs` (esbuild) builds three targets from one source tree. Each target gets IIFE bundles
(`background.js`, `content.js`, `options/options.js`, no code splitting), the static files (`options/options.html`,
`options/options.css`, `styles/`, `_locales/`, `icons/`) and a `manifest.json` from `buildManifest(target, version)` in
`src/manifest.ts`. The version comes from `package.json`.

| Target | Background | Extra |
|---|---|---|
| `dist/chrome` | `service_worker` | |
| `dist/firefox` | `scripts` (event page) | `browser_specific_settings.gecko`: fixed id, `strict_min_version`, `data_collection_permissions`, `update_url` |
| `dist/chrome-e2e` | `service_worker` | `host_permissions: ["http://redmine/*"]` and inline sourcemaps. Test-only, never shipped |

### Icons

`src/icons/icon-small.svg` (16-unit grid, for 16 and 32 px) and `src/icons/icon.svg` (48 px and up) are the
sources: a red tile with three white columns of cards whose top cards form an arch, a nod to the Redmine logo.
`tools/render-icons.mjs` (`npm run icons`) renders them with Playwright Chromium to the committed
`src/icons/icon-{16,32,48,96,128}.png`. Run it after editing an SVG. The build copies only the PNGs and
`src/icons/LICENSE.md` into `dist/<target>/icons/`; every manifest lists the five sizes in `icons`
(`ICON_SIZES` in `src/manifest.ts`). The options page uses `icons/icon-32.png` as favicon. The icon files are
CC BY-SA 2.5 (derived from the Redmine logo); the rest of the project is GPL-2.0.

### Packaging

`tools/package.sh` (`npm run package`) runs the build, then `web-ext lint --self-hosted` on `dist/firefox`, then
zips `dist/chrome` and `dist/firefox` into `dist/boards-for-redmine-<version>-chrome.zip` and `-firefox.zip`. Each
zip has `manifest.json` at its root. `dist/chrome-e2e` is never packaged. Last, `tools/updates-json.mjs <version>`
writes `dist/updates.json`. Any failed step stops the script with a non-zero exit code. The release steps are in
`docs/dev/release-checklist.md`.

### Firefox updates

The Firefox build is self-hosted (signed by Mozilla as unlisted, not on addons.mozilla.org). Its manifest has
`browser_specific_settings.gecko.update_url` = `UPDATE_URL` in `src/manifest.ts`:
`<REPOSITORY_URL>/releases/latest/download/updates.json`. GitHub redirects that URL to the `updates.json` asset of
the latest release. That file (from `updatesJson(version)` in `tools/updates-json.mjs`) lists one update for
`GECKO_ID`: the version and the link `<REPOSITORY_URL>/releases/download/v<version>/boards-for-redmine-<version>-firefox.xpi`.
Firefox checks the URL about once a day and installs a newer signed `.xpi` by itself. Chrome builds have no
`update_url`. Each release attaches the signed `.xpi` and its `updates.json` (see "Repository security and
releases").

This works only once the repository is public. While it is private, the URL answers 404 to Firefox (no login), so
Firefox finds no update and keeps the installed version. No GitHub Pages or other hosting is needed.
`REPOSITORY_URL` is the one place the repository address lives in code; `tests/unit/repository.test.ts` checks it.

### Continuous integration

`.github/workflows/ci.yml` runs on every push to a branch, every pull request, by hand and when another workflow
calls it (`workflow_call`). Jobs: `versions` (reads `tools/versions.env` into outputs), `checks` (ShellCheck and
the fast `tools/check.sh` steps), `e2e` (the Playwright tests against a stock Redmine from
`.devcontainer/docker-compose.yml`) and `zizmor` (workflow security). Every job has read-only `contents`
permission. A new run on the same ref cancels the previous one. Details: `docs/dev/testing.md` ("CI").

### Repository security and releases

- `.github/workflows/release.yml`: on a `v*.*.*` tag it calls `ci.yml` (which exposes `node-version` as a
  `workflow_call` output). Job `build` (read-only, no dependency cache) runs `tools/release-notes.sh <tag>` (tag
  must be `v<package.json version>`, prints the CHANGELOG section), `npm ci` and `tools/package.sh`, and uploads the
  zips, notes and `updates.json` as the artifact `release`. Job `sign-firefox` (read-only, no dependency cache)
  checks out the tag only for `npm ci --ignore-scripts` (the pinned `web-ext`) and `git archive` (the source zip
  Mozilla gets with generated code). It unzips the Firefox zip, runs `web-ext sign --channel=unlisted --no-config-discovery` and uploads
  `boards-for-redmine-<version>-firefox.xpi` as the artifact `firefox-signed`. Only its signing step gets the
  repository secrets `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` (addons.mozilla.org API key and secret), through
  `env:`; a missing secret fails the job, so no release goes out without the `.xpi`. Job `release` needs both,
  downloads both artifacts, writes `SHA256SUMS` (zips and `.xpi`), attests build provenance (zips and `.xpi`) and
  publishes the GitHub release with the zips, the `.xpi`, `updates.json` and `SHA256SUMS` (draft first, then
  published). Only `release` has write permissions (`contents`, `id-token`, `attestations`), and it never checks
  out or runs repository or npm code.
- `.github/workflows/codeql.yml` (CodeQL for `javascript-typescript` and `actions`) and `scorecard.yml` (OpenSSF
  Scorecard) upload to code scanning (`security-events: write`). The Actions variable `PRIVATE_REPO=true` skips them and the
  release's attestation step while the repository is private. `.github/zizmor.yml` makes zizmor require SHA pins
  for every action.
- `.github/dependabot.yml`: npm (not `@playwright/test`, no `typescript` majors until TypeScript 7.1 and a stable
  `typescript-eslint` support them), GitHub Actions and the `.devcontainer` images; monthly,
  7-day cooldown, minor and patch updates grouped; commit prefixes `build(deps)` and `ci(deps)`. The devcontainer
  image versions come from `tools/versions.env`, which Dependabot does not read: bump them by hand.
- `.github/ISSUE_TEMPLATE/` (bug, feature, security link) and `.github/PULL_REQUEST_TEMPLATE.md`.
- `tools/github-settings.sh` (run by an admin with the GitHub CLI): squash-only merges, security features, Actions
  allow-list, rulesets for `main` (required checks = the `ci.yml` job names) and `v*` tags.

`src/lib/browser.ts` is the only place that touches `chrome.*`; `src/lib/i18n.ts` (`t()`) reads
`src/_locales/en/messages.json` through it.

## Scripts

| Script | Runs in | Job |
|---|---|---|
| background | Chrome service worker / Firefox event page | `syncRegistrations()` (`src/background/registration.ts`): keeps one dynamic content script registered for the saved sites. `listenForMessages()` (`src/background/messages.ts`): messages from content scripts |
| content | Hosts of the saved sites | `activate()` (`src/content/activate.ts`): acts only when `findSite` matches the page; then sets the page marker, detects the route, runs each feature's `decorate()`, `syncApiKey()` (`src/content/api-key-sync.ts`) and the matching feature's `mount()` |
| options | Extension options page | Add and remove Redmine sites (`src/options/sites-form.ts`); per site, the API key status, paste, test and forget (`src/options/api-key-form.ts`) |

### Sites and the content script

1. The options page normalizes the typed address with `normalizeBaseUrl` (`src/lib/url.ts`): scheme, lowercased
   host, port, sub-path; no trailing slash, query or hash.
2. "Add" calls `permissions.request({ origins: [originPattern(site)] })` as the first `await` of the handler.
   The pattern is `scheme://host/*`: Firefox rejects ports in match patterns.
3. Granted: the site goes into `storage.sync` `sites` (once). Denied: an error, nothing saved. Host permissions
   are per browser while `sites` syncs: adding a listed site again only asks for its permission.
4. The background listens to `runtime.onInstalled`, `runtime.onStartup`, `storage.onChanged` (`sync`, `sites`) and
   `permissions.onAdded`/`onRemoved`. Each runs `syncRegistrations()`. Runs are queued one after the other.
5. `syncRegistrations()` registers, updates or unregisters the content script `rb-content` (`content.js`,
   `styles/content.css`, `document_start`). Its `matches` are the patterns of saved sites with a granted
   permission.
6. The pattern ignores the port and the path, so the content script checks itself: `findSite(sites, location.href)`
   needs the exact origin (port included) and the base path at a `/` boundary; the longest base path wins.
7. "Remove" deletes the site and removes the origin permission when no other site uses the same pattern. A
   permission the manifest requires (the `chrome-e2e` test origin) cannot be removed; the error is ignored.

`src/lib/sites.ts` reads and writes `sites` (malformed entries are dropped on read). `src/lib/dom.ts` has `h()`,
the DOM builder for every injected or extension UI node.

### API key

1. `src/lib/api-key.ts` keeps one key per site in `storage.local` `apiKey:<baseUrl>`: `{ key, source, login }`.
   `source` is `page` (read from Redmine) or `pasted`. `login` is the user the key belongs to (`''` when unknown).
2. Content script, after `activate()` and once the DOM is parsed: `loggedInLogin(document)`
   (`src/lib/redmine/api-key-page.ts`) reads `@login` from `#account .user-login` (older layouts:
   `#loggedas a.user`). Nobody signed in: nothing happens.
3. A stored key of the same login is kept. Otherwise (no key, another user, a pasted key Redmine never
   confirmed) one `fetch(<base>/my/api_key)` (same origin, session cookie). `parseApiKeyPage(html, response.url,
   base)` sorts the answer into `key` (`#content .box pre`), `sudo` (password form), `login` (redirected to
   sign-in) or `unknown`. Only `key` is stored, with `source: 'page'` and the login shown on the key page itself
   (the session may have changed since the current page was rendered).
4. Options page: "Save key" stores the pasted key, then checks it. "Test connection" and the check call
   `checkConnection(client)` (`src/lib/redmine/current-user.ts`): `GET <base>/users/current.json` through the
   REST client. `unauthorized` → rejected, `forbidden` → REST disabled, `network` → unreachable. A pasted key
   that works gets the user's login, so the content script keeps it while that user is signed in.
5. The options page follows `storage.onChanged` (`local`, `apiKey:*`), so a key read in a Redmine tab shows at once.
   Removing a site forgets its key. The key never goes into the DOM, a URL or a log.

### REST client

`createClient({ baseUrl, apiKey, fetch? })` (`src/lib/redmine/client.ts`) is the only way to call the REST API.
Endpoint functions take a client and check the `unknown` responses with small type guards (`isRecord`).

- `get(path, params)`, `getAll(path, collectionKey, params)`, `put(path, body)`. `path` starts with `/` and is
  appended to the base URL, so sub-paths are kept. Absolute and `//` paths throw a `TypeError` before any request.
- Every request: `X-Redmine-API-Key`, `Accept: application/json`, `credentials: 'omit'`, `cache: 'no-store'`,
  `redirect: 'error'` (the key header never follows a redirect; a redirect fails as `network`).
  Bodies are JSON with `Content-Type: application/json`. The key is never in the URL or an error message.
- `getAll` adds `limit=100` and `offset` and fetches pages until `total_count` items are in. A list without
  `total_count` is one page. An empty page stops the loop.
- `204` and empty bodies resolve to `undefined`; they are never parsed.
- Failures throw `RedmineError` with `kind`, `status` (0 for `network`) and `messages`:

| `kind` | When |
|---|---|
| `unauthorized` | 401: unknown or revoked key |
| `forbidden` | 403: no permission, or the REST API is off |
| `not_found` | 404 |
| `unprocessable` | 422; `messages` holds Redmine's `errors` array |
| `server` | 5xx |
| `http` | any other non-2xx status |
| `network` | `fetch` threw (offline, DNS, CORS) |
| `invalid_response` | a 2xx body that is not JSON, or not the expected shape |

### Endpoints

`src/lib/redmine/endpoints.ts` maps Redmine's JSON into camelCase models. Each function checks the shape; one bad
item fails the whole list as `invalid_response`. Project ids go into the path through `encodeURIComponent`; `.`, `..` and empty ids throw a `TypeError`.

| Function | Request | Returns |
|---|---|---|
| `fetchIssueStatuses` | `GET /issue_statuses.json` | `IssueStatus[]` (`isClosed`), API order |
| `fetchIssuePriorities` | `GET /enumerations/issue_priorities.json` | `IssuePriority[]` (`active`; inactive ones too), lowest first |
| `fetchTrackers` | `GET /trackers.json` | `Tracker[]` (`defaultStatusId`, `enabledStandardFields` when the API lists them) |
| `fetchProject` | `GET /projects/<id>.json?include=trackers,issue_categories,enabled_modules` | `Project` |
| `fetchVersions` | `GET /projects/<id>/versions.json` | `Version[]` (shared ones too, `projectId` = owner) |
| `fetchMemberships` | `getAll /projects/<id>/memberships.json` | `Membership[]`, `principal.type` `user`/`group` |
| `fetchCurrentUser` | `GET /users/current.json?include=memberships` | `CurrentUser` (role ids per project) |
| `fetchIssues` | `getAll /issues.json` with the given params | `Issue[]`; optional fields left out when absent |
| `fetchIssue` | `GET /issues/<id>.json` | `Issue` |
| `updateIssue` | `PUT /issues/<id>.json` with `{ issue: { status_id, assigned_to_id } }` (`''` unassigns) | nothing (204) |
| `fetchRole` | `GET /roles/<id>.json` | `Role` (`permissions` names) |

### Messages

| Message | From → to | Effect |
|---|---|---|
| `{ type: 'rb-open-options' }` | content (board "No API key" warning) → background | `runtime.openOptionsPage()`. Only from this extension (`sender.id === runtime.id`) |

### Routes and feature modules

1. `src/lib/route.ts` (pure): `parseRoute(url, baseUrl)` → `{ view: 'kanban', projectId, params }` for
   `<base>/projects/<identifier>/issues?rb_view=kanban` (same origin, under the base path, one path segment as
   identifier, decoded). `params` holds every `rb_*` query parameter. Other pages: `null`.
   `boardUrlFromIssues(issuesUrl, baseUrl)` turns a project's Issues tab URL into its board route (query and hash
   dropped). `isBoardCandidate(url)` is the same check without a base URL.
2. At `document_start`, before any `await`, `hideContentEarly()` (`src/content/early.ts`) sets
   `<html data-rb-hide="content">` on a board-like URL; `styles/content.css` hides `#content` while it is set. It is
   removed again when the page is not on a saved site, no feature takes the route, or the content script fails
   before the board is in place.
3. `src/features/registry.ts` lists the feature modules; the content entry knows only this list. A module
   (`Feature`, `src/features/types.ts`) has `id`, `matches(route)`, `mount(ctx)` and an optional `decorate(ctx)`
   for every page. `ctx` is `{ site, route, document }`.
4. Once the DOM is parsed: every module's `decorate()`, then `syncApiKey()`, then `mount()` of the first module
   that matches the route.

## Kanban module (`src/features/kanban/`)

- `index.ts`: the module `kanban` (`id: 'kanban'`, matches `route.view === 'kanban'`).
- `menu-tab.ts`: `decorate()`. When `#main-menu a.issues` (or `.js-project-menu a.issues`: on narrow screens
  Redmine moves the menu list into that flyout on DOM ready) points to a project issue list of the site, inserts
  `li > a.rb-kanban` ("Kanban") right after the Issues item, linking to `boardUrlFromIssues(issues.href)`. On the
  board route the tab gets `selected` and Issues loses it. No Issues tab (module off, global menu): no tab.
- `page.ts`: `mount()`. Replaces `#content` with `div#rb-kanban` (styled like `#content`), adds `nosidebar` to
  `#main`, and sets the title to `Kanban - <project> - <app>`. The stored key is used only for the
  signed-in user: its `login` must match `#account .user-login`, or it is a pasted key not yet confirmed (`login`
  `''`); nobody signed in means no key. States in `#rb-kanban`: `p.rb-loading`; no usable key:
  `div.flash.warning` with a button that sends `rb-open-options`; `RedmineError`: `div.flash.error` with the error
  text (method, path, status; never the key or the query). Loaded: statuses, priorities, memberships, the project
  (trackers), its versions, the current user (with memberships) and all trackers (enabled fields) in parallel; then the route's `rb_*` filters are checked against those lists
  (`filters.ts`) and the board issues load with the valid ones; `buildBoard()` without the statuses the user hid
  (`hidden-statuses.ts`), in the user's column order (`status-order.ts`), with the closed-issue window of `rb_closed` or
  else the project default (`closed-default.ts`; the three read in parallel); the
  user's roles in the board's project and the projects of the loaded issues are read once each (`fetchRole`, none
  for an admin); then
  `renderFilterBar()` and `renderBoard()` with `canEdit` from `permissions.ts`, `attachPopup()` (card models from
  the board, placed with `currentCard()`), and `attachDrag()` with the `onMove` of `moves.ts` (saving through
  `saveMove`) and `onStart` hiding the popup. Last, `div.contextual` goes first in `#rb-kanban`: Redmine's "New issue" link
  (`a.icon-add.new-issue` to `<base>/projects/<identifier>/issues/new`, `target="_blank"`, `rel="noopener"`; only when
  the project has trackers and `canAddIssues`), then the "Settings" link (`a.icon-settings`). Its dialog's Save waits for the moves being saved (`onMove.idle()`), reloads the
  issues and replaces the board element below the filter bar (no page reload), renames the filter's default option,
  then writes the hidden ids, the column order and the closed default; a failed reload or write keeps the old
  settings (all three put back). The popup and drag engine listen on `#rb-kanban`, so they keep working; the
  card models and lanes are rebuilt.
- `hidden-statuses.ts`: `hiddenStatusesKey(baseUrl, identifier)`, `parseHiddenStatusIds(value, knownIds)` (pure:
  integer ids of existing statuses, sorted, unique; a value hiding every status hides none), `readHiddenStatusIds()`, `writeHiddenStatusIds()` (nothing
  hidden removes the key). Per browser profile and project identifier; nothing goes to Redmine.
- `status-order.ts`: `statusOrderKey(baseUrl, identifier)`, pure `applyStatusOrder(statuses, storedOrder)`
  (statuses in the stored order; unknown and duplicate ids dropped, statuses missing from it appended in Redmine's
  order, a non-array means Redmine's order), `readStatusOrder()` (every status id, ordered), `writeStatusOrder()`
  (Redmine's order removes the key).
- `closed-default.ts`: `closedDefaultKey(baseUrl, identifier)`, pure `parseClosedDefault(value)` (a number in
  `CLOSED_WINDOWS`, else 14), pure `effectiveClosedWindow(values, projectDefault)` (`rb_closed` beats the default),
  `readClosedDefault()`, `writeClosedDefault()` (14 removes the key).
- `settings.ts`: `openSettingsDialog(document, { statuses, statusOrder, hiddenStatusIds, closedDays, onSave })`: a modal native
  `dialog#rb-kanban-settings` on `body` with one row per status in the board's order: checkbox, name, Move up /
  Move down buttons (`aria-label` "Move <status> up"; the ends disabled; focus stays on the pressed button or its
  pair). "Redmine order" resets the rows, not the checkboxes. Below, a "Closed issues shown" select (`None`, `Last <n>
  days`) with the project default. All unchecked: inline error, no save. Save calls
  `onSave({ hiddenStatusIds, statusOrder, closedDays })`. A rejected `onSave` keeps it open with an error. Cancel, Escape (not
  while saving) and a successful save remove it, discarding unsaved changes.
- `icon.ts`: `spriteIcon(name)`: Redmine's `icon--<name>` sprite icon from the sprite URL of an icon on the page.
- `popup.ts`: card details popup. Pure: `excerpt(text)` (whitespace collapsed, 300 code points + "…"),
  `popupRows(card, enabledFields | null, today)` (rows in display order; empty fields, fields the tracker's
  `enabled_standard_fields` lack and spent hours the API left out are dropped; % done always; due date `overdue`
  when before today and the issue is open), `currentCard(model, place, statuses, lanes)` (status, assignee and
  `updated_on` from where the card is now: cards move), `refreshModel(model, issue)` (details from the issue a save
  re-read: Redmine may derive % done from the status), `placePopup(anchor, size, view)` (right of the card, else
  left, clamped 8 px inside the viewport). DOM: `renderPopupContent(rows)`; `attachPopup(root, { model,
  enabledFields, today })` → `{ hide({ untilLeave? }), destroy() }`. Mouse: `pointerover` on a card starts a 400 ms
  timer (measured at the origin, then placed), `pointerout` to outside the shown card hides. Touch or pen: the `click` of a tap on a card (not on a link) toggles it,
  a tap on `th.rb-lane` shows the lane's name (`title`), a `pointerdown` outside the shown anchor or any scroll
  hides it. Escape hides it. Never shown while `body.rb-kanban-dragging`; the drag engine's `onStart` hides it with
  `untilLeave`: after the drop, the card under the pointer shows nothing until the pointer leaves it. The page
  wraps `saveMove` to refresh the card model with `refreshModel`.
- `permissions.ts` (pure): `roleIdsFor(user, projectIds)`, `canEditIssue({ user, roles }, issue)`: admin, or a
  role in the issue's project with `edit_issues`, or `edit_own_issues` when the user wrote the issue. A hint for
  which cards drag: per-tracker permissions and the Non-member role are not in the API; Redmine's answer rules.
  `canAddIssues({ user, roles }, projectId)`: admin, or a role in the project with `add_issues`.
- `save.ts`: `saveMove(client, { issueId, updatedOn, statusId, assigneeId })` → `SaveResult`. Re-reads the issue:
  another `updated_on` is a `conflict` (no PUT). Else PUTs status + assignee and re-reads: another status or
  assignee is `not_accepted` (Redmine dropped a value; still 204). Errors: 422 with messages → `invalid`, 403 →
  `forbidden`, 404 → `not_found`, network → `network`, anything else → `failed`. A PUT whose answer is lost
  (network) or a failed re-read after the PUT → `unknown`: Redmine may have the move.
- `moves.ts`: `moveSaver({ root, save, reloadUrl })` → the drag engine's `onMove`, with `idle()` (resolves when no
  save is in flight). The card has `rb-card-saving`
  (and cannot drag) until the answer. Success: `data-updated-on` takes the saved value, the flash goes. Failure:
  the card goes back to its cell and the counts update; after `not_accepted` it goes to the cell where Redmine
  has the issue now if the board shows that cell (with the new `updated_on`). `unknown`: the card stays where it
  was dropped with its old `updated_on` (its next drop reports a conflict). The message replaces
  `div#rb-kanban-flash.flash.error[data-issue-id]` at the top of `#rb-kanban` (conflict and unknown: plus a
  "Reload the board." link); a later success of the same card removes it, another card's success does not.
- `filters.ts` (pure): `filterOptions({ trackers, versions, memberships, meLabel })` → the values each filter
  accepts: project trackers (API order); versions labelled `<project> - <version>` and sorted like Redmine's
  `Version.sort_by_status` (open, locked, closed; dated by due date, then undated; then name); assignee `me`, then
  member users by name, then member groups by name. Trackers and members are the project's own, not its
  subprojects'. `parseFilters(route.params, options)` keeps `rb_tracker`,
  `rb_version`, `rb_assignee` only when the value is in its list (anything else: no filter), and `rb_closed`
  (as `closed`, a number) only when it is one of `CLOSED_WINDOWS` (`0, 7, 14, 30, 90, 365`; anything else: the
  default `DEFAULT_CLOSED_WINDOW` = 14). `toBoardFilters()` maps the issue filters to `loadBoardIssues()` filters
  (`me` stays `me`: Redmine adds the user's groups); the page passes `closed`, else the project default, as the window.
  `boardUrl(baseUrl, projectId, values)` builds the board route with the set filters (`rb_closed=0` included).
- `filter-bar.ts`: `renderFilterBar({ options, values, closedDefault, baseUrl, projectId, navigate })`: Redmine's query form look.
  A fourth select, "Closed issues" (`rb_closed`), starts with "Default (<n> days)" or "Default (none)" for the
  project default (`''`, no param), then "None" (`0`) and "Last <n> days". `showClosedDefault(form, days)` renames
  that first option after a settings Save; `closedWindowLabel(days)` is shared with the settings dialog.
  "Apply" calls `navigate(boardUrl(...))` with the non-"All" / non-default values (the page passes `location.assign`); "Clear"
  is a link to the board route without filters. Its reload icon reuses the sprite URL of an icon already on the
  page (the asset name has a digest); no sprite on the page means a text-only link. The `rb_*` params never
  reach Redmine's issue query: the board reads them itself and the REST calls ignore the session.
- `render.ts`: `renderBoard(board, { baseUrl, priorities, canEdit })` builds the board with `h()` only (Redmine data is
  always text): `div.autoscroll.rb-kanban-scroll > table.list.rb-kanban`, or `p.nodata` when there is no card.
  `priorityPositionNames(priorities)` is Redmine's `IssuePriority#position_name` for active priorities (an
  inactive default stays the baseline). An inactive priority gets only `priority-<id>`: REST does not expose the
  name Redmine stored for it.
  `initials(name)` gives the avatar letters.
- `drag.ts`: mouse, touch and pen drag and drop on Pointer Events. `attachDrag(root, { onMove, elementFromPoint?,
  requestFrame? })` listens on `#rb-kanban` (mousedown, dragstart), the document (pointerdown, move, up, cancel,
  Escape, click, contextmenu, non-passive touchmove) and `window` (blur), and returns `{ destroy() }`. Only
  `.rb-card[data-editable="true"]` in a cell drags: with the main mouse button after 5 px; with touch or a pen after
  a 350 ms press that stays within 8 px (then `navigator.vibrate(10)` if present). A quicker touch move is left to
  the browser, so it scrolls. While a touch drag runs, `touchmove` is cancelled (the page does not scroll under the
  finger) and the context menu is suppressed, also for 1 s after it ends. Auto-scroll: every animation frame of a
  drag, `.rb-kanban-scroll` (the table's `.autoscroll` box), `#rb-kanban` and the window scroll by pure
  `autoScrollDelta`/`edgeDelta` (within 40 px of an edge, up to 20 px per frame); a board box only while the pointer
  is over it or less than 40 px outside. The window's edges are those of `visualViewport` (the visible part when
  pinch-zoomed). The drop target is re-read after each scroll.
  While dragging: the card has `rb-dragging`, a fixed-position copy `.rb-card.rb-card-helper` (no `data-*`) follows
  the pointer inside `#rb-kanban`, `body` has `rb-kanban-dragging`, and the cell under the pointer
  (`elementFromPoint`, not the card's own cell) has `rb-drop-target`. A drop on another cell moves the card with
  `insertSorted` (pure `insertIndex`: `data-priority-rank` high first, then id), recounts with `updateCounts`, then
  calls `onMove(card, from, to)`. `onStart()` (optional) runs when a drag starts. The same cell, no cell, Escape, blur, `pointercancel` or a release the engine did not see leave
  the card in place. The click that ends a drag (or the release after Escape) is cancelled; a plain click is not, nor the next click
  after a blur or an unseen release. A card with `rb-card-saving` does not drag.

- `load.ts`: `loadBoardIssues(client, projectId, { trackerId, versionId, assigneeId }, closedDays)` runs two
  paginated `/issues.json` queries in parallel: `status_id=open`, and `status_id=closed&closed_on=>t-<closedDays>`.
  A `closedDays` of `0` skips the closed query. Both carry
  `project_id` and the filters (`tracker_id`, `fixed_version_id`, `assigned_to_id`); no `subproject_id`, so
  Redmine's own subproject default applies. An issue in both answers is kept once (the closed copy).
- `board.ts`: pure `buildBoard({ statuses, priorities, issues, memberships, hiddenStatusIds, statusOrder? })` →
  `{ columns, lanes, cells }`. Columns: visible statuses in `statusOrder` (`applyStatusOrder`; absent = API order)
  with a card `count`. Lanes: assignees with at
  least one visible card; users by name, then groups by name, then Unassigned (key `none`, `assignee: null`).
  Unassigned is there whenever any card is, even empty, so a card can always be dropped there.
  Lane keys are `principal:<id>`; a principal missing from the memberships is a user. `cells` maps
  `cellKey(lane, statusId)` to cards for every lane × column; `cardsAt(board, lane, statusId)` reads it. Cards
  sort by priority rank (index in the priorities list, highest first; unknown = -1), then id.

## Injected DOM

| Where | What |
|---|---|
| `<html data-rb-ext="active">` | Set by the content script on a page of a saved site. Later features build on it |
| `<html data-rb-hide="content">` | Board route, from `document_start` until the board replaces `#content` (or the page is not ours) |
| `#main-menu li > a.rb-kanban` | Kanban tab after Issues; `selected` on the board route |
| `div#rb-kanban` | Replaces `#content` on the board route; `#main` gets `nosidebar` |
| `form.rb-filters` | In `#rb-kanban`, above the board. `fieldset > legend` "Filters"; `span.rb-filter` × 4 (`label` + `select#rb-filter-{tracker,version,assignee}[name=rb_*]`, first option "All" = `''`; `select#rb-filter-closed[name=rb_closed]`, first option "Default (<n> days)" / "Default (none)" = `''`); `span.rb-filter-buttons` with `input[type=submit].button-small` "Apply" and `a.icon.icon-reload` "Clear" (optional `svg.icon-svg` + `span.icon-label`) |
| `table.list.rb-kanban` | In `#rb-kanban`. `thead`: `th.rb-corner` (empty), `th.rb-column[data-status-id]` with `span.rb-status-name` and `span.badge.badge-count.rb-count`. `tbody`: `tr.rb-row[data-assignee-id]` with `th.rb-lane` (`span.rb-avatar.rb-avatar-c<0-7>` initials, `title` = name, or `span.rb-avatar.rb-avatar-unassigned`; plus `span.hidden-for-sighted` name) and `td.rb-cell[data-status-id][data-assignee-id]` (`''` = Unassigned) |
| `div.rb-card[data-issue-id][data-priority-rank][data-editable][data-updated-on]` | In a cell. `data-priority-rank` = index of the priority (higher first), `data-editable="true"` = can be dragged (`"false"` plus class `rb-card-readonly` otherwise), `data-updated-on` = the issue's `updated_on` as last read (conflict check). Classes `priority-<id>` and `priority-<position name>` (Redmine's, for themes). `div.rb-card-header` (`span.rb-card-id` `#id`, `span.rb-card-tracker`), `div.rb-card-subject > a[href=<base>/issues/<id>]`, `div.rb-card-priority` |
| `.rb-card.rb-card-helper` | In `#rb-kanban` while a card is dragged: a fixed-position copy without `data-*`, `aria-hidden` |
| `rb-dragging`, `rb-drop-target`, `body.rb-kanban-dragging` | While a card is dragged: on the source card, the cell under the pointer, and `body` |
| `div#rb-card-popup[role=tooltip]` | Last child of `#rb-kanban`, created on first show, `hidden` otherwise. Fixed position, `pointer-events: none`, 320 px wide (at most the viewport less 16 px: a content-sized popup came out too narrow for the progress bar in Firefox). `p.rb-popup-description`, then Redmine's `div.attributes > div.attribute.<assigned-to\|author\|start-date\|due-date\|progress\|updated\|fixed-version\|category\|estimated-hours\|spent-time>` with `div.label` + `div.value` (`overdue` on a past due date); progress: `table.progress.progress-<n>` (`td.closed`/`td.todo`, widths through CSSOM) + `p.percent`, side by side in a flex row. For a lane tap: `span.rb-popup-name`. The shown card gets `aria-describedby="rb-card-popup"` |
| `.rb-card.rb-card-saving` | While a dropped card's move is being saved |
| `div#rb-kanban-flash.flash.error[role=alert][data-issue-id]` | First child of `#rb-kanban` after a failed move: the message (conflict, unknown: plus `a` "Reload the board." to the board URL). Removed by the next successful move of the same card |
| `p.nodata` | In `#rb-kanban` when the board has no issue ("No data to display") |
| `div.contextual > a.icon.icon-settings[role=button]` | Top of `#rb-kanban`: opens the board settings |
| `dialog#rb-kanban-settings.rb-dialog` | Modal on `body` while the board settings are open: `h3.title`, `form > p.rb-settings-error.flash.error[role=alert]`, `fieldset.box` of `div.rb-settings-statuses > div.rb-settings-status[data-status-id]` (`label.block > input[type=checkbox][value=<status id>]`, `span.rb-settings-move > button.rb-settings-up` + `button.rb-settings-down`, sprite icons `angle-up`/`angle-down` or text) and `p.rb-settings-reset-row > button.rb-settings-reset`, `div.box.tabular.rb-settings-closed > p > label + select#rb-settings-closed`, `p.buttons` (Save, `button.rb-settings-cancel`) |

## Storage

| Area | Key | Value |
|---|---|---|
| `storage.sync` | `sites` | Array of normalized base URLs (`https://example.com/redmine`), no duplicates |
| `storage.sync` | `kanban:hidden:<baseUrl>:<projectIdentifier>` | Sorted ids of the statuses the user hides from that project's board; absent when none. Unknown ids are dropped on read |
| `storage.sync` | `kanban:order:<baseUrl>:<projectIdentifier>` | Every status id in the user's column order for that project; absent when it equals Redmine's order. Cleaned on read (`applyStatusOrder`) |
| `storage.sync` | `kanban:closed:<baseUrl>:<projectIdentifier>` | The project's default closed-issue window in days (`0, 7, 30, 90, 365`); absent at 14. Any other value reads as 14 |
| `storage.local` | `apiKey:<baseUrl>` | `{ key, source: 'page' \| 'pasted', login }`: the user's API key for that site. Never synced |

## Permissions

| Permission | Kind | Why |
|---|---|---|
| `storage` | required | Settings and per-site data |
| `scripting` | required | Register the content script for the sites the user adds |
| `http://*/*`, `https://*/*` | optional host | Granted per Redmine site at run time; no install warning |
| `http://redmine/*` | required host, `chrome-e2e` only | The test Redmine, so tests need no permission prompt |

## Tests

| Part | Where | Job |
|---|---|---|
| Unit | `tests/unit/` | Vitest: pure modules, DOM code under happy-dom, fakes for `chrome.*` |
| E2E | `tests/e2e/`, `playwright.config.ts` | Playwright loads `dist/chrome-e2e` in Chromium against the test Redmine |
| Packaging | `tests/unit/package.test.ts` | Runs `tools/package.sh` and checks both zips: manifest at the root, background key per browser, no `host_permissions` |
| E2E support | `tests/e2e/global-setup.ts`, `tests/e2e/support/` | Waits for Redmine, reads the admin key, fixtures, login helper, REST factory for per-spec data |
