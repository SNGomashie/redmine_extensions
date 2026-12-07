#!/usr/bin/env bash
# The gate for every commit. Runs inside the devcontainer or CI.
#
# Usage:
#   tools/check.sh                 everything: lint typecheck i18n unit build weblint e2e
#   tools/check.sh --changed       commit gate: every fast step always; e2e only when the changed files can affect it
#   tools/check.sh --quick         lint + typecheck + unit tests (while implementing)
#   tools/check.sh --only STEP [--match NAME]
#                                  one step: lint | typecheck | i18n | unit | build | weblint | e2e
#                                  --match filters test names (vitest -t / playwright -g)
#
# "Changed" means since the last green full/--changed run (tmp/check-green.tree), else since HEAD.
# Step logs: tmp/check/<step>.log. Exit code 0 only if every selected step passed.
# Each step runs an npm script from package.json; a missing script fails the step.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
LOG_DIR="$ROOT/tmp/check"
GREEN_FILE="$ROOT/tmp/check-green.tree"

# Paths whose change selects the e2e tests / everything.
E2E_RE='^(src/|tests/e2e/|playwright\.config\.|tools/build\.mjs|tools/seed/)'
EVERYTHING_RE='^(tools/check\.sh|tools/versions\.env|package(-lock)?\.json|tsconfig[^/]*\.json|\.devcontainer/)'

MODE=full
ONLY=""
MATCH=""
while [ $# -gt 0 ]; do
  case "$1" in
    --changed) MODE=changed; shift ;;
    --quick) MODE=quick; shift ;;
    --full) MODE=full; shift ;;
    --only) MODE=only; ONLY="${2:?--only needs a step}"; shift 2 ;;
    --match) MATCH="${2:?--match needs a name}"; shift 2 ;;
    -h|--help) sed -n '2,14p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; exit 64 ;;
  esac
done

mkdir -p "$LOG_DIR"
cd "$ROOT" || exit 2

# --- changed files ------------------------------------------------------------------------------
# Tree of the working directory as it is now (tracked + untracked, minus .gitignore'd).
worktree_tree() {
  local idx
  idx=$(mktemp)
  rm -f "$idx"   # an empty file is a corrupt index to git; no file means "empty index"
  cp "$(git rev-parse --git-dir)/index" "$idx" 2>/dev/null || true
  GIT_INDEX_FILE="$idx" git add -A . >/dev/null 2>&1
  local rc=0
  GIT_INDEX_FILE="$idx" git write-tree || rc=$?
  rm -f "$idx"
  return "$rc"
}

CURRENT_TREE=$(worktree_tree) || { echo "Cannot snapshot the working tree (git write-tree failed)." >&2; exit 2; }
changed_files() {
  local base=""
  if [ -f "$GREEN_FILE" ] && git cat-file -e "$(cat "$GREEN_FILE")" 2>/dev/null; then
    base=$(cat "$GREEN_FILE")
  elif git rev-parse -q --verify HEAD >/dev/null; then
    base=$(git rev-parse 'HEAD^{tree}')
  else
    git ls-tree -r --name-only "$CURRENT_TREE"   # no history yet: everything is new
    return
  fi
  git diff --name-only "$base" "$CURRENT_TREE"
}

# --- step selection -----------------------------------------------------------------------------
STEPS=()
case "$MODE" in
  full)  STEPS=(lint typecheck i18n unit build weblint e2e) ;;
  quick) STEPS=(lint typecheck unit) ;;
  only)  STEPS=("$ONLY") ;;
  changed)
    CHANGED=$(changed_files)
    STEPS=(lint typecheck i18n unit build weblint)
    if grep -Eq "$EVERYTHING_RE|$E2E_RE" <<<"$CHANGED"; then
      STEPS+=(e2e)
    fi
    ;;
esac

# --- steps --------------------------------------------------------------------------------------
has_script() { node -e "process.exit(require('./package.json').scripts?.['$1'] ? 0 : 1)" 2>/dev/null; }

npm_script() {
  local name="$1"; shift
  has_script "$name" || { echo "npm script '$name' is missing from package.json"; return 1; }
  npm run -s "$name" -- "$@"
}

has_tests() { [ -n "$(find "$1" -name "$2" -print -quit 2>/dev/null)" ]; }

step_lint() {
  shellcheck tools/*.sh .devcontainer/*.sh .githooks/* || return 1
  npm_script lint
}

step_typecheck() { npm_script typecheck; }
step_i18n() { npm_script i18n; }

step_unit() {
  has_tests tests/unit '*.test.ts' || { echo "no unit tests"; return 0; }
  if [ -n "$MATCH" ]; then npm_script test:unit -t "$MATCH"; else npm_script test:unit; fi
}

step_build() { npm_script build; }
step_weblint() { npm_script lint:ext; }

step_e2e() {
  has_tests tests/e2e '*.spec.ts' || { echo "no e2e tests"; return 0; }
  local want have
  want="${PLAYWRIGHT_VERSION:-}"
  have=$(npx --no-install playwright --version 2>/dev/null | awk '{print $2}')
  if [ -n "$want" ] && [ "$have" != "$want" ]; then
    echo "Playwright $have is installed, the image has browsers for $want (tools/versions.env)."
    echo "Set the same version in package.json and tools/versions.env, then rebuild the container."
    return 1
  fi
  # The e2e build (dist/chrome-e2e) must be current.
  [ "$MODE" = only ] && { npm_script build || return 1; }
  if [ -n "$MATCH" ]; then npm_script test:e2e -g "$MATCH"; else npm_script test:e2e; fi
}

# --- run ----------------------------------------------------------------------------------------
for s in "${STEPS[@]}"; do
  case "$s" in lint|typecheck|i18n|unit|build|weblint|e2e) ;;
    *) echo "Unknown step: $s" >&2; exit 64 ;; esac
done
[ -d node_modules ] || { echo "node_modules is missing: run npm ci (.devcontainer/post-create.sh)." >&2; exit 2; }

echo "check.sh ($MODE): ${STEPS[*]}"
FAILED=()
for s in "${STEPS[@]}"; do
  printf '  %-12s ' "$s"
  start=$(date +%s)
  if "step_$s" >"$LOG_DIR/$s.log" 2>&1; then
    echo "ok ($(( $(date +%s) - start ))s)"
  else
    echo "FAIL ($(( $(date +%s) - start ))s) -> tmp/check/$s.log"
    tail -n 40 "$LOG_DIR/$s.log" | sed 's/^/      /'
    FAILED+=("$s")
  fi
done

if [ ${#FAILED[@]} -gt 0 ]; then
  echo "FAILED: ${FAILED[*]}"
  exit 1
fi
# Only a run that covered the gate records a green snapshot (--changed then diffs against it).
if [ "$MODE" = full ] || [ "$MODE" = changed ]; then
  echo "$CURRENT_TREE" > "$GREEN_FILE"
fi
echo "All checks passed."
