#!/usr/bin/env bash
# Exercise the packaged extension in a private Shell, never the signed-in session.
set -euo pipefail
export LC_ALL=C.UTF-8
version=$(gnome-shell --version)
echo "$version"
if [[ $version != "GNOME Shell ${1:?Expected Shell major version}."* ]]; then
    echo "Expected GNOME Shell $1" >&2
    exit 1
fi

archive=${2:?Usage: scripts/test-extension.sh SHELL_MAJOR ARCHIVE}
panel_test=$(cd "$(dirname "$0")/../tests/shell" && pwd)/panel.js
uuid=mitoshi-cleaner@tomashgombosh.github.io
export uuid
sandbox=$(mktemp -d)
trap 'rm -rf "$sandbox"' EXIT
export HOME="$sandbox" XDG_RUNTIME_DIR="$sandbox/run" XDG_DATA_HOME="$sandbox/data"
export XDG_CONFIG_HOME="$sandbox/config" XDG_CACHE_HOME="$sandbox/cache" XDG_STATE_HOME="$sandbox/state"
export LIBGL_ALWAYS_SOFTWARE=1
unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS XDG_SESSION_ID
destination="$XDG_DATA_HOME/gnome-shell/extensions/$uuid"
mkdir -p -m 700 "$XDG_RUNTIME_DIR" "$destination"
unzip -q "$archive" -d "$destination"
gjs -m "$destination/engine/main.js" programs | python3 -c '
import json, sys
sample = json.load(sys.stdin)
if not all(isinstance(sample[key], list) for key in ("cpu", "memory")):
    sys.exit("Invalid program sample")
'

if ! timeout 75 dbus-run-session -- bash -eu <<'SESSION'
gnome-shell --headless --wayland --no-x11 --virtual-monitor 1280x800 > "$HOME/shell.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" || true' EXIT

wait_for_state() {
    for attempt in {1..40}; do
        kill -0 "$pid" || return 1
        info=$(gnome-extensions info "$uuid" 2>/dev/null || true)
        if grep -Eq "State: ($1)$" <<< "$info"; then
            echo "$info" | grep 'State:'
            return
        fi
        sleep 0.25
    done
    echo "Expected $1, got $info" >&2
    return 1
}

gdbus wait --session --timeout 20 org.gnome.Shell
wait_for_state 'INACTIVE|DISABLED|INITIALIZED'
for cycle in 1 2; do
    gnome-extensions enable "$uuid"
    wait_for_state 'ACTIVE|ENABLED'
    sleep 6
    gnome-extensions disable "$uuid"
    wait_for_state 'INACTIVE|DISABLED'
done
SESSION
then
    cat "$HOME/shell.log" >&2
    exit 1
fi

# Use the panel in a second Shell, on files the test makes in this temporary home.
if ! MITOSHI_THROWAWAY_SHELL=1 timeout 75 dbus-run-session -- gnome-shell --headless --wayland --no-x11 \
    --virtual-monitor 1280x800 --virtual-monitor 1600x900 --automation-script "$panel_test" > "$HOME/panel.log" 2>&1
then
    cat "$HOME/panel.log" >&2
    echo 'The panel test failed:' >&2
    grep -E '^(ok |FAIL)' "$HOME/panel.log" >&2
    exit 1
fi
grep '^ok ' "$HOME/panel.log"

if grep -Ei 'JS ERROR.*mitoshi|mitoshi.*(error|critical)|/mitoshi-cleaner@.*\.js:' "$HOME/shell.log" "$HOME/panel.log"; then
    exit 1
fi
