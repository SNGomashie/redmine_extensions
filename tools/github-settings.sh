#!/usr/bin/env bash
# Applies the repository's security settings on GitHub. Idempotent: safe to re-run after a change here.
# Runs on the host with the GitHub CLI, logged in as a repository admin (`gh auth login`).
#
# Usage: tools/github-settings.sh [owner/repo]     (default: the repository of the current directory)
#
# Run it after the first push of main: the rulesets need the branch and the CI check names. The required checks are
# the job names in .github/workflows/ci.yml (tests/unit/repository.test.ts keeps them in step).
# Settings that GitHub's API cannot change (account 2FA, notification preferences) are listed at the end.
set -euo pipefail

repo="${1:-$(gh repo view --json nameWithOwner --jq .nameWithOwner)}"
echo "==> $repo"

api() { gh api --silent -H "X-GitHub-Api-Version: 2022-11-28" "$@"; }
# Newer or plan-dependent endpoints. 404/422 mean "not available here": skip with a note. Anything else (no admin
# rights, bad request) stops the script.
try() {
  local what="$1" err; shift
  if err=$(api "$@" 2>&1); then echo "  ok    $what"; return 0; fi
  if grep -Eq 'HTTP (404|422)' <<<"$err"; then
    echo "  SKIP  $what (not available for this repository: set it in Settings by hand)"
    echo "        $err" | head -n 2
    return 0
  fi
  echo "  FAIL  $what" >&2
  echo "$err" >&2
  exit 1
}
ok() { echo "  ok    $1"; }

echo "--- repository"
api -X PATCH "repos/$repo" --input - <<'JSON'
{
  "allow_squash_merge": true,
  "allow_merge_commit": false,
  "allow_rebase_merge": false,
  "squash_merge_commit_title": "PR_TITLE",
  "squash_merge_commit_message": "BLANK",
  "delete_branch_on_merge": true,
  "has_wiki": false,
  "has_projects": false
}
JSON
ok "squash merges only, PR title as commit header, branches deleted after merge"

echo "--- security features"
try "Dependabot alerts" -X PUT "repos/$repo/vulnerability-alerts"
try "Dependabot security updates" -X PUT "repos/$repo/automated-security-fixes"
try "private vulnerability reporting" -X PUT "repos/$repo/private-vulnerability-reporting"
try "immutable releases" -X PUT "repos/$repo/immutable-releases"
try "secret scanning + push protection" -X PATCH "repos/$repo" --input - <<'JSON'
{
  "security_and_analysis": {
    "secret_scanning": { "status": "enabled" },
    "secret_scanning_push_protection": { "status": "enabled" }
  }
}
JSON

echo "--- GitHub Actions"
api -X PUT "repos/$repo/actions/permissions" -f allowed_actions=selected -F enabled=true
# GitHub-owned actions (actions/*, github/*) plus the third-party ones the workflows use. Add new ones here
# (tests/unit/repository.test.ts compares this list with .github/workflows/).
# The allow-list can only be set once "selected" is on; if it fails, go back to "all" so CI is not locked out.
restore_all_actions() {
  echo "  FAIL  action allow-list: restoring allowed_actions=all" >&2
  api -X PUT "repos/$repo/actions/permissions" -f allowed_actions=all -F enabled=true
  exit 1
}
api -X PUT "repos/$repo/actions/permissions/selected-actions" --input - <<'JSON' || restore_all_actions
{
  "github_owned_allowed": true,
  "verified_allowed": false,
  "patterns_allowed": [
    "ossf/scorecard-action@*",
    "zizmorcore/zizmor-action@*"
  ]
}
JSON
ok "only GitHub-owned and listed actions may run"
api -X PUT "repos/$repo/actions/permissions/workflow" \
  -f default_workflow_permissions=read -F can_approve_pull_request_reviews=false
ok "default GITHUB_TOKEN read-only; Actions cannot approve pull requests"
try "approval required for workflows from outside contributors" \
  -X PUT "repos/$repo/actions/permissions/fork-pr-contributor-approval" -f approval_policy=all_external_contributors

# Create a ruleset, or update the one with the same name.
ruleset() {
  local name="$1" body id
  body=$(cat)
  id=$(gh api "repos/$repo/rulesets" --jq ".[] | select(.name == \"$name\") | .id")
  if [ -n "$id" ]; then
    api -X PUT "repos/$repo/rulesets/$id" --input - <<<"$body"
  else
    api -X POST "repos/$repo/rulesets" --input - <<<"$body"
  fi
  ok "ruleset \"$name\""
}

echo "--- rulesets"
# main: changes arrive through pull requests with green CI. No force-push, no deletion. Admins may merge a pull
# request without the checks (bypass "pull_request"), never push directly. 15368 is the GitHub Actions app, so a
# commit status from anywhere else cannot satisfy a check.
ruleset main <<'JSON'
{
  "name": "main",
  "target": "branch",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
  "bypass_actors": [ { "actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "pull_request" } ],
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "required_linear_history" },
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": false,
        "allowed_merge_methods": ["squash"]
      }
    },
    {
      "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": false,
        "required_status_checks": [
          { "context": "Versions", "integration_id": 15368 },
          { "context": "Checks", "integration_id": 15368 },
          { "context": "E2E tests", "integration_id": 15368 },
          { "context": "Workflow security (zizmor)", "integration_id": 15368 }
        ]
      }
    }
  ]
}
JSON

# Release tags: pushing v* publishes a release, so only admins may create, move or delete them.
ruleset "release tags" <<'JSON'
{
  "name": "release tags",
  "target": "tag",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["refs/tags/v*"], "exclude": [] } },
  "bypass_actors": [ { "actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always" } ],
  "rules": [ { "type": "creation" }, { "type": "update" }, { "type": "deletion" } ]
}
JSON

cat <<'TXT'

Done. Set these by hand (the API cannot):
  - Your GitHub account: two-factor authentication with a passkey or security key.
  - Repository > Watch > Custom: Releases, Security alerts.
  - Settings > Notifications (account): email on failed workflow runs.
TXT
