#!/usr/bin/env bash
set -euo pipefail
: "${DSTACK_TEST_HOST:?Set DSTACK_TEST_HOST to the installed pi-herdr-agents-lite package directory}"
host=$(realpath "$DSTACK_TEST_HOST")
scratch=$(mktemp -d /tmp/dstack-test.XXXXXXXX)
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$scratch/home/.pi/agent/dstack" "$scratch/repo"
unshare -Urn env -i PATH="$PATH" HOME="$scratch/home" SHELL=/bin/sh TERM=xterm-256color \
  XDG_RUNTIME_DIR="$scratch" HERDR_CONFIG_PATH="$scratch/config.toml" HERDR_SOCKET_PATH="$scratch/herdr.sock" \
  PI_CODING_AGENT_DIR="$scratch/home/.pi/agent" PI_OFFLINE=1 DSTACK_TEST_HOST="$host" \
  node --test tests/herdr/host.test.ts
