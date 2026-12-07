#!/usr/bin/env bash
# Builds the extension and writes the installable zips:
#   dist/boards-for-redmine-<version>-chrome.zip
#   dist/boards-for-redmine-<version>-firefox.zip
# Each zip has manifest.json at its root. The test-only chrome-e2e build is never packaged.
# Runs `web-ext lint` on dist/firefox first. Exits non-zero on any failure.
#
# Usage: tools/package.sh   (or: npm run package)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$ROOT"

VERSION=$(node -p "require('./package.json').version")
[ -n "$VERSION" ] || { echo "No version in package.json." >&2; exit 1; }

# The build empties dist/ first, so no zip of an older build is left behind.
node tools/build.mjs
npx --no-install web-ext lint --source-dir dist/firefox

for target in chrome firefox; do
  [ -f "dist/$target/manifest.json" ] || { echo "dist/$target/manifest.json is missing." >&2; exit 1; }
  zip_file="$ROOT/dist/boards-for-redmine-$VERSION-$target.zip"
  rm -f "$zip_file"
  # -X: no extra file attributes, -q: quiet. Run inside the target folder so the manifest is at the zip root.
  (cd "dist/$target" && zip -r -X -q "$zip_file" .)
  echo "Wrote ${zip_file#"$ROOT"/}"
done
