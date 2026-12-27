#!/usr/bin/env bash
set -euo pipefail
[[ ${CI:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
export OPENSKY_FIXTURE
OPENSKY_FIXTURE=$(mktemp -d "${RUNNER_TEMP:?}/sky-secret-XXXXXXXX")
trap 'rm -rf -- "$OPENSKY_FIXTURE"' EXIT
export HOME="$OPENSKY_FIXTURE/home" XDG_RUNTIME_DIR="$OPENSKY_FIXTURE/runtime"
export XDG_CONFIG_HOME="$HOME/.config" XDG_DATA_HOME="$HOME/.local/share" XDG_CACHE_HOME="$HOME/.cache"
mkdir -m 700 "$HOME" "$XDG_RUNTIME_DIR" "$OPENSKY_FIXTURE/profile"
unset GNOME_KEYRING_CONTROL DBUS_SESSION_BUS_ADDRESS
timeout 120s xvfb-run -a dbus-run-session -- bash -eu -o pipefail -c '
  openssl rand -hex 24 | tr -d "\n" | gnome-keyring-daemon --unlock --components=secrets
  gnome-keyring-daemon --start --components=secrets
  for phase in seed upgrade revoke verify; do
    node scripts/start.js scripts/smoke-r10d.js "$phase"
  done
'
