# Boards for Redmine

A Chrome and Firefox extension that adds a Kanban board to Redmine 7. It needs no Redmine plugin and no admin
rights: it uses Redmine's REST API with your own API key.

**Status:** in development. Nothing is released yet.

## Planned features

- A "Kanban" tab in each project menu.
- One column per issue status and one row per assignee.
- Filters by tracker, target version and assignee.
- Drag and drop to change an issue's status or assignee, following Redmine's workflow and permissions.
- Touch drag on phones and tablets.
- A details popup on each card.
- Per-project choice of the statuses shown as columns.

## Requirements

- Redmine 7.0 with "Enable REST web service" switched on (Administration > Settings > API).
- Chrome, or Firefox.

## Development

Everything runs in the devcontainer (Docker). From the host:

```sh
tools/dev-container.sh up        # Node + Playwright, a stock Redmine on http://localhost:3020, PostgreSQL
tools/dev-container.sh shell     # a shell in the container
tools/check.sh --quick           # inside the container
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the conventions.

## License

GPL-2.0. See [LICENSE](LICENSE).
