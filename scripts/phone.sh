#!/usr/bin/env bash
# Reconnect a single USB Android device to the local Irisline site.
set -eu
cd "$(dirname "$0")/.."
adb_bin=${ADB:-"$PWD/.local-tools/adb"}
if [[ ! -x "$adb_bin" ]]; then
  adb_bin=$(command -v adb) || { echo 'Install Android platform-tools (adb) first.' >&2; exit 1; }
fi
url=http://127.0.0.1:8000/
if ! curl -fsS --max-time 3 "$url" | grep -q '<title>Irisline'; then
  echo 'Start Irisline in another terminal first with python3 -m http.server 8000 --bind 127.0.0.1 --directory dist' >&2
  exit 1
fi
if ! "$adb_bin" -d get-state >/dev/null; then
  echo 'Connect one Android phone by USB, unlock it and authorize USB debugging on this laptop.' >&2
  exit 1
fi
serial=$("$adb_bin" -d get-serialno)
phone() { "$adb_bin" -s "$serial" "$@"; }
if ! phone reverse --list | grep -qE ' tcp:8000 tcp:8000$'; then
  phone reverse --no-rebind tcp:8000 tcp:8000
fi
phone reverse --list | grep -E ' tcp:8000 tcp:8000$'
echo "USB connected. Open $url on the phone. Run this command again after any USB disconnect."
if [[ ${1:-} != --no-open ]]; then
  phone shell am start -a android.intent.action.VIEW -d "$url"
fi
