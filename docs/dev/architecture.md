# Architecture

Boards for Redmine is a Manifest V3 browser extension for Chrome and Firefox. It adds a Kanban board to an
unmodified Redmine 7. It talks to Redmine only through the REST API and the pages a logged-in user sees.

This file describes what exists. It grows with each feature.

## Scripts

| Script | Runs in | Job |
|---|---|---|
| background | Chrome service worker / Firefox event page | Site list, host permissions, content-script registration |
| content | Redmine pages of configured sites | Route detection, menu tab, feature modules (Kanban) |
| options | Extension options page | Add/remove sites, API key, connection test |

## Storage

| Area | Key | Value |
|---|---|---|
| (none yet) | | |

## Permissions

(none yet)
