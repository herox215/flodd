#!/usr/bin/env bash
# Tests the window for iOS from inside of the app: what the keyboard writes, and what VoiceOver and test tools read and do.
#   platform/ios/tests/run.sh           in the simulator that is open, or in DEVICE=ID when several are
#   FOR=mac platform/ios/tests/run.sh   on this Mac with Mac Catalyst, which needs no Xcode and opens a window for some seconds
set -euo pipefail
cd "$(dirname "$0")/../../.."
where=${FOR:-simulator}; device=${DEVICE:-booted}
if [ "$where" != mac ]; then . platform/ios/xcode.sh; fi
# try APP TEST: `tasks` for the keyboard and the usual controls, `gallery` for menus, forms, tables and actions.
try() {
  DEV=1 FOR=$where TEST=platform/ios/tests/$2.m platform/ios/build.sh "$1"
  local app home; app=$(echo "out/ios/$1/"*.app)
  # With a name and a home of its own it leaves alone what the app saved here before.
  home=$PWD/out/ios/$1-home; rm -rf "$home"; mkdir -p "$home"
  if [ "$where" = mac ]; then HOME=$home "$app/Contents/MacOS/$1"; return; fi
  /usr/libexec/PlistBuddy -c 'Set :CFBundleIdentifier dev.flodd.test' "$app/Info.plist"
  codesign --force --sign - "$app"
  xcrun simctl install "$device" "$app"
  trap 'xcrun simctl uninstall $device dev.flodd.test' EXIT
  # simctl does not say how the app ended, but the app does.
  SIMCTL_CHILD_HOME=$home xcrun simctl launch --console "$device" dev.flodd.test 2>&1 | tee "$home/said"
  grep -qx ok "$home/said"
}
try tasks window
try gallery roles
