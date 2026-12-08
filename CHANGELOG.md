# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.1] - 2026-12-08

### Added

- A "New issue" link on the board, for users who may add issues. It opens the project's new issue form in a new tab.

### Fixed

- The Unassigned row stays on the board when every card has an assignee, so a card can still be dragged there.
- Firefox: in a card popup without a description, the % done bar no longer sticks out of the box. The popup is now
  always 320 px wide, with the percentage next to the bar.

## [0.1.0] - 2026-12-08

### Added

- Firefox: the extension checks the project's GitHub releases for updates (`updates.json`) and updates itself once
  the repository is public.
- The extension has its own icon, in the Redmine logo's colours, in the browser's extension lists and on the
  options page tab.
- Installable zips for Chrome and Firefox (`npm run package`), and install, setup and privacy notes in the README.
- GitHub releases with the Chrome and Firefox zips, SHA-256 checksums and build provenance attestations.
- Releases include a Firefox build signed by Mozilla (`.xpi`, unlisted): it installs permanently, without a store
  listing.
- Options page: add the Redmine sites the extension works on. The browser asks for access to each site; removing a
  site gives that access back (unless another added site is on the same host).
- A "Kanban" tab after "Issues" in each project menu. It opens the board page inside Redmine. Without an API key
  it shows a warning with a button to the extension options.
- The board: one column per status with a count, one row per assignee (users, groups, then Unassigned) with an
  initials avatar, and the issues as cards (id, tracker, subject linked to the issue, priority). Open issues and
  issues closed in the last 14 days show.
- Drag a card with the mouse to another cell of the board. A copy follows the pointer and the target cell is
  highlighted; the card lands in priority order and the column counts update. Escape cancels the drag.
- Touch screens: press and hold a card (about a third of a second) to drag it; a quick swipe still scrolls. While
  dragging (mouse or touch), the board and the page scroll when you get near their edges.
- A dropped card is saved to Redmine: its status and assignee change, with a normal journal entry. Redmine's
  workflow and permissions decide: a refused move, a validation error or an issue someone else changed meanwhile
  puts the card back with a message. Cards you may not edit cannot be dragged.
- Card details: rest the mouse on a card (or tap it on a touch screen) to see its description, assignee, author,
  dates, % done, target version, category and hours. Fields the tracker turns off are left out. Tap a lane avatar
  to see the assignee's name.
- Board settings: the "Settings" link on the board lets you choose which statuses show as columns, per project.
  Hidden statuses and their cards leave the board at once. The choice is stored in your browser profile (synced
  with it) and changes nothing in Redmine.
- Column order: in the board settings, "Move up" / "Move down" buttons on each status change the order of the
  columns for that project; "Redmine order" resets it. Saved together with the hidden statuses.
- A "Closed issues" board filter: none, or the last 7, 14, 30, 90 or 365 days (default 14). It lives in the board
  URL (`rb_closed`) like the other filters.
- Default closed-issue window per project: "Closed issues shown" in the board settings. The filter's first option
  names it ("Default (90 days)"); a window picked in the filter still wins.
- Board filters by tracker, target version and assignee ("<< me >>" includes your groups). They live in the board
  URL, so a filtered board can be bookmarked, and never change your saved Redmine issue query.
- API key per Redmine site: read from Redmine for the signed-in user, or pasted in the options page. "Test
  connection" shows whose key it is; "Forget key" removes it.
