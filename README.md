# Boards for Redmine

A Chrome and Firefox extension that adds a Kanban board to Redmine 7. It needs no Redmine plugin and no admin
rights: it uses Redmine's REST API with your own API key.

**Status:** in development. No release is published yet: build the zips yourself with `npm run package` (see
Development).

## Features

- A "Kanban" tab after "Issues" in each project menu. The board opens inside Redmine.
- One column per issue status, with a count, and one row per assignee (users, groups, then Unassigned). The
  Unassigned row is always there, so a card can be dragged away from its assignee.
- Filters by tracker, target version and assignee ("<< me >>" includes your groups). Filters live in the board URL,
  so a filtered board can be bookmarked. They never change your saved Redmine issue query.
- A "Closed issues" filter: how far back closed issues go (none, or the last 7 to 365 days). The default is 14 days,
  or what you set per project in "Settings".
- Drag and drop to change an issue's status or assignee. Redmine's workflow and permissions decide: a refused move
  puts the card back with a message.
- Touch drag on phones and tablets: press and hold a card, then slide it.
- A details popup on each card: description, assignee, author, dates, % done, version and hours.
- Per-project choice of the statuses shown as columns and of their order ("Settings" on the board).
- "New issue" on the board opens Redmine's new issue form for the project in a new tab.

## Requirements

- Redmine 7.0 with "Enable REST web service" switched on (Administration > Settings > API). An administrator does
  this once. The extension itself needs no admin rights and no Redmine plugin.
- Chrome (or another Chromium browser), or Firefox 140 or later.

## Install

Each [release](https://github.com/SNGomashie/redmine_extensions/releases) has
`boards-for-redmine-<version>-chrome.zip`, `boards-for-redmine-<version>-firefox.zip`, a Firefox build signed by
Mozilla (`boards-for-redmine-<version>-firefox.xpi`), `updates.json` and `SHA256SUMS`.
To check a download: `sha256sum -c SHA256SUMS --ignore-missing`, or with the GitHub CLI
`gh attestation verify <file> --repo SNGomashie/redmine_extensions` (the file was built by the release workflow).
The extension is not in the browser stores yet.

### Chrome

1. Unzip `boards-for-redmine-<version>-chrome.zip` into a folder you keep. Chrome loads the extension from it.
2. Open `chrome://extensions` and switch on "Developer mode" (top right).
3. Click "Load unpacked" and choose the unzipped folder (the one with `manifest.json` in it).
4. To update later, unzip the new version over the same folder and click the reload icon on the extension's card.

### Firefox

1. Download `boards-for-redmine-<version>-firefox.xpi` from the release.
2. Drag the file into a Firefox window. Or open `about:addons`, click the gear icon, choose
   "Install Add-on From File…" and pick the file.
3. Click "Add" when Firefox asks. The add-on stays installed after a restart.
4. The add-on updates itself when a new release comes out (once the repository is public).

For development, load an unsigned build as a temporary add-on instead: open `about:debugging#/runtime/this-firefox`,
click "Load Temporary Add-on…" and choose `boards-for-redmine-<version>-firefox.zip` (or `manifest.json` in
`dist/firefox`). Firefox removes a temporary add-on when it restarts.

## First-time setup

1. Open the extension options: on `chrome://extensions`, "Details" > "Extension options"; in Firefox, the
   extension's "…" menu in `about:addons` > "Options" (or "Preferences", depending on the Firefox version).
2. Under "Redmine sites", type the address you open Redmine at (for example `https://redmine.example.com` or
   `https://example.com/redmine`) and click "Add".
3. The browser asks to allow access to that site. Allow it. Without it the site is not added.
4. Open Redmine in a tab and sign in. The extension reads your API key from "My account" > "API access key"
   (`/my/api_key`) by itself. Note: opening that page creates an API key for you if you have none yet.
5. Or paste your key in the options page under the site and click "Save key". "Test connection" shows whose key it
   is. "Forget key" removes it from the browser.

## Usage

1. Open a project in Redmine. A "Kanban" tab follows "Issues" in the project menu.
2. The tab opens the board at `<your Redmine>/projects/<project>/issues?rb_view=kanban`. Each issue is a card that
   links to the issue.
3. The "Filters" box above the board narrows it by tracker, target version or assignee. "Closed issues" sets how
   far back closed issues go ("None" hides them). Click "Apply".
4. Drag a card to another cell to change its status, its assignee, or both. Escape cancels a drag. On a touch
   screen, press and hold the card first.
5. Rest the mouse on a card (or tap it) for its details.
6. "New issue" at the top right of the board opens the project's new issue form in a new tab. Reload the board
   afterwards to see the new card.
7. "Settings" on the board chooses the statuses shown as columns for this project. The arrow buttons next to
   each status change the column order; "Redmine order" resets it. "Closed issues shown" sets the project's default
   closed-issue window; the filter can still pick another one.

## Privacy

- The extension talks only to the Redmine sites you add, from your browser, with your own API key. No data goes
  anywhere else: no analytics, no remote servers.
- Your API key is stored in the browser's local extension storage, one per site. It is never synced, logged or put
  in a URL.
- The list of sites and the hidden statuses per project are stored in the browser's sync storage. If you sign in to
  the browser with sync on, they follow you to your other browsers.
- Removing a site in the options page also removes the browser's access to it, unless another site you added is on
  the same host.

## Development

Everything runs in the devcontainer (Docker). From the host:

```sh
tools/dev-container.sh up        # Node + Playwright, a stock Redmine on http://localhost:3020, PostgreSQL
tools/dev-container.sh shell     # a shell in the container
tools/check.sh --quick           # inside the container
npm run package                  # inside the container: dist/boards-for-redmine-<version>-{chrome,firefox}.zip
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the conventions.

## Credits

Icon: Based on the Redmine logo, Copyright (C) 2009 Martin Herr, CC BY-SA 2.5
(http://creativecommons.org/licenses/by-sa/2.5/). The icon files in `src/icons/` are licensed CC BY-SA 2.5: see
[src/icons/LICENSE.md](src/icons/LICENSE.md).

## License

GPL-2.0. See [LICENSE](LICENSE). The icon files are CC BY-SA 2.5 (see Credits).
