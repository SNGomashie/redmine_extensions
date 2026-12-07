#!/usr/bin/env bash
# Checks a release tag against the package.json version and prints the CHANGELOG.md section of that version
# (the release notes). Exits non-zero, with a message on stderr, when the tag is not v<version> or the CHANGELOG
# has no non-empty section "## [<version>]". The release workflow runs it before it builds anything.
#
# Usage: tools/release-notes.sh <tag> [package.json] [CHANGELOG.md] > notes.md
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
tag="${1:?usage: tools/release-notes.sh <tag> [package.json] [CHANGELOG.md]}"
package_json="${2:-$ROOT/package.json}"
changelog="${3:-$ROOT/CHANGELOG.md}"

version=$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).version ?? ""))' "$package_json")
if [ -z "$version" ] || [ "$tag" != "v$version" ]; then
  echo "::error file=package.json::Tag $tag does not match the package.json version '$version' (expected v$version)" >&2
  exit 1
fi

# The lines between "## [<version>]" and the next "## [" heading. index() compares literally (no regex dots).
notes=$(awk -v head="## [$version]" '
  index($0, head) == 1 { found = 1; next }
  found && index($0, "## [") == 1 { exit }
  found { print }
' "$changelog")
if ! grep -q '[^[:space:]]' <<<"$notes"; then
  echo "::error file=CHANGELOG.md::No CHANGELOG.md section for $version" >&2
  exit 1
fi
printf '%s\n' "$notes"
