#!/usr/bin/env bash
set -euo pipefail
: "${DSTACK_TEST_HOST:?Set DSTACK_TEST_HOST to the installed pi-herdr-agents-lite package directory}"
case $(uname -s) in
  Linux)
    isolate=(unshare -Urn /usr/bin/env)
    if [[ ${GITHUB_ACTIONS:-} == true ]]; then
      # Ubuntu runners deny unprivileged uid maps. Drop privileges before running any project code.
      isolate=(sudo -n /usr/bin/unshare --net /usr/bin/setpriv --reuid="$(id -u)" --regid="$(id -g)" --init-groups /usr/bin/env)
    fi ;;
  Darwin) isolate=(/usr/bin/env) ;;
  *) echo 'Unsupported platform' >&2; exit 1 ;;
esac
host=$(cd "$DSTACK_TEST_HOST" && pwd -P)
package=${DSTACK_TEST_PACKAGE:-$PWD/src/extension.ts}
review() (
  scratch=$(mktemp -d /tmp/dstack-test.XXXXXXXX)
  scratch=$(cd "$scratch" && pwd -P)
  trap 'rm -rf "$scratch"' EXIT
  mkdir -p "$scratch/home/.pi/agent/dstack" "$scratch/repo"
  "${isolate[@]}" -i PATH="$PATH" HOME="$scratch/home" SHELL=/bin/sh TERM=xterm-256color \
    XDG_RUNTIME_DIR="$scratch" HERDR_CONFIG_PATH="$scratch/config.toml" HERDR_SOCKET_PATH="$scratch/herdr.sock" \
    PI_CODING_AGENT_DIR="$scratch/home/.pi/agent" PI_OFFLINE=1 DSTACK_TEST_HOST="$host" DSTACK_TEST_PACKAGE="$package" \
    DSTACK_TEST_CHILD="$1" node --test tests/herdr/host.test.ts
)
review fixture/child
review github-copilot/claude-haiku-5.5
