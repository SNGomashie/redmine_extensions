#!/usr/bin/env bash
# Runs development (shell, checks, watch build) in the devcontainer stack
# (.devcontainer/docker-compose.yml: app + redmine + redmine-seed + db) from the host, with no environment variables.
#
# Usage:
#   tools/dev-container.sh up                 start the stack (builds the image if missing), first-time setup
#   tools/dev-container.sh shell              bash in the app container (the default)
#   tools/dev-container.sh run <cmd...>       one command, e.g. tools/check.sh --quick
#   tools/dev-container.sh watch              rebuild dist/ on every change (npm run watch)
#   tools/dev-container.sh status             containers of the stack
#   tools/dev-container.sh down               stop the stack (volumes kept)
#
# Redmine: http://localhost:3020 (admin / admin). Load dist/chrome or dist/firefox in your browser by hand.
# Git commits made in the container use the host's `git config user.name/user.email`.
# Personal overrides go in .devcontainer/docker-compose.local.yml (ignored by git); when the file exists it is
# added to every compose call.
set -euo pipefail

if [ -f /.dockerenv ] || [ "${IN_DEVCONTAINER:-}" = "1" ]; then
  echo "tools/dev-container.sh runs on the host. Inside the container, run the command directly." >&2
  exit 1
fi

repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
workdir=/workspace
setup_marker=/home/dev/.post-create-done

compose_files=(-f "$repo/.devcontainer/docker-compose.yml")
[ -f "$repo/.devcontainer/docker-compose.local.yml" ] \
  && compose_files+=(-f "$repo/.devcontainer/docker-compose.local.yml")
compose() { docker compose "${compose_files[@]}" "$@"; }

tty_flags() {
  if [ -t 0 ] && [ -t 1 ]; then echo "-it"; else echo "-T"; fi
}

# Environment for every exec: git identity from the host.
exec_env() {
  local name email
  name=$(git -C "$repo" config user.name || true)
  email=$(git -C "$repo" config user.email || true)
  if [ -n "$name" ] && [ -n "$email" ]; then
    printf '%s\n' -e "GIT_AUTHOR_NAME=$name" -e "GIT_COMMITTER_NAME=$name" \
      -e "GIT_AUTHOR_EMAIL=$email" -e "GIT_COMMITTER_EMAIL=$email"
  else
    echo "warning: no git user.name/user.email on the host; commits in the container will fail" >&2
  fi
  return 0
}

# Run a command as dev in the workspace. Extra `docker compose exec` options go before `--`.
in_app() {
  local opts=()
  while [ "$#" -gt 0 ] && [ "$1" != "--" ]; do opts+=("$1"); shift; done
  [ "$#" -gt 0 ] && shift
  local env_args=()
  mapfile -t env_args < <(exec_env)
  # shellcheck disable=SC2046 # tty_flags is one word on purpose
  compose exec $(tty_flags) -w "$workdir" "${env_args[@]}" "${opts[@]}" app "$@"
}

up() {
  if [ -n "$(compose ps --status running -q app 2>/dev/null)" ]; then
    # Already running: stay quiet (compose still recreates app if its config changed).
    compose up -d >/dev/null 2>&1 || compose up -d
  else
    echo "==> starting the stack (the first start migrates and seeds Redmine, ~1-2 min)"
    compose up -d
  fi
  if ! compose exec -T app test -f "$setup_marker"; then
    echo "==> first-time setup in this container (.devcontainer/post-create.sh)"
    in_app -- .devcontainer/post-create.sh
    compose exec -T app touch "$setup_marker"
  fi
}

cmd="${1:-shell}"
[ "$#" -gt 0 ] && shift
case "$cmd" in
  up) up ;;
  shell) up; in_app -- bash ;;
  run)
    [ "$#" -gt 0 ] || { echo "usage: $0 run <cmd...>" >&2; exit 1; }
    up; in_app -- "$@" ;;
  watch) up; in_app -- npm run watch ;;
  status) compose ps -a ;;
  down) compose stop ;;
  *) echo "unknown command: $cmd (up|shell|run|watch|status|down)" >&2; exit 1 ;;
esac
