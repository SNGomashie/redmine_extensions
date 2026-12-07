#!/usr/bin/env bash
# One-time (and idempotent) setup inside the app container: npm packages, git hooks, version checks.
# Safe to re-run after a rebuild or a package.json change.
set -euo pipefail

cd /workspace

echo "==> npm ci"
npm ci --no-audit --no-fund

echo "==> Playwright version"
want="${PLAYWRIGHT_VERSION:?PLAYWRIGHT_VERSION is not set (tools/versions.env)}"
have=$(node -p "require('./package.json').devDependencies['@playwright/test']")
if [ "$have" != "$want" ]; then
  echo "WARNING: package.json has @playwright/test $have, the image has browsers for $want."
  echo "  Set the same version in both (tools/versions.env and package.json), then rebuild the container."
fi

echo "==> git"
git config --global --add safe.directory /workspace
git config core.hooksPath .githooks
if [ -z "$(git config user.email || true)" ]; then
  echo "WARNING: git user.email is not set in this container. Set it before committing:"
  echo "  git config --global user.name 'Your Name'; git config --global user.email you@example.com"
fi

cat <<'MSG'

Ready.
  Redmine:  http://redmine:3000 in the container, http://localhost:3020 on the host (admin / admin)
  Checks:   tools/check.sh --quick
MSG
