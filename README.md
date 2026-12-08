# Boards for Redmine

A Chrome and Firefox extension that adds features to Redmine 7. It needs no Redmine plugin and no admin rights. It
runs in your browser and talks to Redmine through the REST API, with your own API key.

The extension is not in the browser stores yet. Install it from the
[releases](https://github.com/SNGomashie/redmine_extensions/releases).

## Contents

- [Features](#features)
- [Quick start](#quick-start)
- [Install](#install)
- [Setup](#setup)
- [Kanban board](#kanban-board)
- [Privacy](#privacy)
- [Development](#development)
- [Credits](#credits)
- [License](#license)

## Features

- **[Kanban board](#kanban-board)**: a "Kanban" tab in every project. Issues are cards in status columns and
  assignee rows. Drag a card to change its status or assignee.

## Quick start

1. A Redmine administrator switches on "Enable REST web service" (Administration > Settings > API). This is needed
   only once.
2. Install the extension (see [Install](#install)).
3. Open the extension options, add your Redmine address and allow access.
4. Sign in to Redmine, open a project and click the "Kanban" tab.

## Install

You need Redmine 7.0 with the REST API on, and Firefox 140 or later or Chrome (or another Chromium browser).

Each release has a Firefox build signed by Mozilla (`.xpi`), zips for Chrome and Firefox, `updates.json` and
`SHA256SUMS`. To check a download: `sha256sum -c SHA256SUMS --ignore-missing`.

### Firefox

1. Download `boards-for-redmine-<version>-firefox.xpi` from the release.
2. Drag the file into a Firefox window. Or open `about:addons`, click the gear icon, choose
   "Install Add-on From File…" and pick the file.
3. Click "Add". The add-on stays installed after a restart. It updates itself when a new release comes out (once
   the repository is public).

For development, you can load an unsigned build instead. Open `about:debugging#/runtime/this-firefox`, click
"Load Temporary Add-on…" and choose the Firefox zip (or `dist/firefox/manifest.json`). Firefox removes it on
restart.

### Chrome

1. Unzip `boards-for-redmine-<version>-chrome.zip` into a folder you keep.
2. Open `chrome://extensions` and switch on "Developer mode" (top right).
3. Click "Load unpacked" and choose the unzipped folder.
4. To update, unzip the new version over the same folder and click the reload icon on the extension's card.

## Setup

1. Open the extension options.
   - Chrome: `chrome://extensions`, then "Details" > "Extension options".
   - Firefox: the extension's "…" menu in `about:addons`, then "Options".
2. Under "Redmine sites", type the address you open Redmine at, then click "Add". Examples:
   `https://redmine.example.com`, `https://example.com/redmine`.
3. Allow access when the browser asks. If you refuse, the site is not added.
4. Sign in to Redmine in a tab. The extension reads your API key from "My account" (`/my/api_key`). Opening that
   page creates a key if you have none yet.

Or paste your key under the site and click "Save key". "Test connection" shows whose key it is. "Forget key"
removes it from the browser.

## Kanban board

The "Kanban" tab follows "Issues" in each project menu. The board opens inside Redmine, at
`<your Redmine>/projects/<project>/issues?rb_view=kanban`.

### The board

- One column per issue status, with a count.
- One row per assignee: users, then groups, then Unassigned. The Unassigned row is always there, so you can drag a
  card away from its assignee.
- Each card shows the issue id, tracker, subject (a link to the issue) and priority. The most urgent cards come
  first.
- The board shows open issues and issues closed in the last 14 days. Change this with the "Closed issues" filter.

### Moving cards

- Drag a card to another cell to change its status, its assignee, or both. Escape cancels a drag.
- On a touch screen, press and hold the card first, then slide it.
- Redmine's workflow and permissions decide. A move Redmine refuses puts the card back, with a message. Cards you
  may not edit cannot be dragged.

### Card details

Rest the mouse on a card, or tap it, to see its details: description, assignee, author, dates, % done, target
version, category and hours. Fields the tracker turns off are left out.

### Filters

- Filter by tracker, target version or assignee. "<< me >>" includes your groups.
- "Closed issues" sets how far back closed issues go: none, or the last 7 to 365 days.
- Click "Apply". The filters are part of the board URL, so you can bookmark a filtered board. They never change your
  saved Redmine issue query.

### New issue

"New issue" at the top right opens the project's new issue form in a new tab. It shows only if you may add issues.
Reload the board to see the new card.

### Settings

"Settings" at the top right sets, for this project:

- which statuses show as columns;
- the column order (arrow buttons; "Redmine order" resets it);
- the default for "Closed issues". The filter can still pick another window.

Settings are stored in your browser and change nothing in Redmine.

## Privacy

- The extension talks only to the Redmine sites you add, with your own API key. No data goes anywhere else: no
  analytics, no remote servers.
- Your API key is stored in the browser's local extension storage, one per site. It is never synced, logged or put
  in a URL.
- The list of sites and the board settings are stored in the browser's sync storage. With browser sync on, they
  follow you to your other browsers.
- Removing a site also removes the browser's access to it, unless another site you added is on the same host.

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
