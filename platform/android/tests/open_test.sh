#!/usr/bin/env bash
# Opens finished apps as a person gets them, and sees that they stay open and show something. No other test starts the APK itself.
#   platform/android/tests/open_test.sh FILE.apk [OLDER.apk]    with an older one of the same app, also as an update that keeps its data
# Needs ANDROID_HOME and an emulator. It touches a real phone only when ANDROID_SERIAL names it. An app that was not there before is gone afterwards.
# Leaves a picture of each start in out/android/open-test.
set -euo pipefail
cd "$(dirname "$0")/../../.."
apk=${1:?which APK?}; older=${2:-}; out=out/android/open-test; mkdir -p "$out"
PATH=$PATH:${ANDROID_HOME:-$HOME/Library/Android/sdk}/platform-tools
if [ -z "${ANDROID_SERIAL:-}" ]; then
  ANDROID_SERIAL=$(adb devices | awk '/^emulator-.*\tdevice$/ { print $1; exit }')
  [ -n "$ANDROID_SERIAL" ] || { echo "No emulator is running. Start one, or name a phone with ANDROID_SERIAL." >&2; exit 1; }
fi
export ANDROID_SERIAL
aapt2=$(find "${ANDROID_HOME:-$HOME/Library/Android/sdk}/build-tools" -name aapt2 | sort -V | tail -1)
app=$("$aapt2" dump packagename "$apk")
moves=$(adb shell settings get global animator_duration_scale)
scale=$(adb shell settings get system font_scale); night=$(adb shell cmd uimode night | sed 's/.*: //')
known=$(adb shell pm list packages "$app" | tr -d '\r' | grep -xF "package:$app" || :)
# What moves all the time cannot be read, so an app that does is read without animations.
# Where the setting was never made it goes back to 1 first: Android keeps the last one it heard of when it is deleted.
animate() {
  adb shell settings put global animator_duration_scale "${1/null/1}"
  if [ "$1" = null ]; then adb shell settings delete global animator_duration_scale > /dev/null; fi
}
back() {
  animate "$moves"
  adb shell settings put system font_scale "${scale/null/1.0}"; adb shell cmd uimode night "$night" > /dev/null
  if [ -z "$known" ]; then adb uninstall "$app" > /dev/null || :; else adb shell am force-stop "$app"; fi
}
trap back EXIT

start() {
  adb shell am force-stop "$app"
  adb shell am start -W -n "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER "$app" | tail -1 | tr -d '\r')" > "$out/$1.txt"
  sleep 4
}
alive() {
  if [ -z "$(adb shell pidof "$app" || :)" ] || adb logcat -b crash -d | grep -qF "$app"; then
    echo "$app crashed when it was opened ($1):" >&2; adb logcat -b crash -d | tail -40 >&2; exit 1
  fi
}
# Everything that a screen reader finds, apart from the bars of the system.
count() { adb exec-out uiautomator dump /dev/tty 2>&1 | tee "$out/$1.xml" | tr '>' '\n' | grep -F "package=\"$app\"" | grep -cE '(text|content-desc)="[^"]' > "$out/$1.count" || :; }

# try NAME: opens the app afresh and looks at it for some seconds.
try() {
  adb logcat -b crash -c; start "$1"
  adb exec-out screencap -p > "$out/$1.png"
  alive "$1"; count "$1"
  if grep -q "could not get idle state" "$out/$1.xml"; then
    animate 0; start "$1"; alive "$1"; count "$1"; animate "$moves"
  fi
  [ "$(cat "$out/$1.count")" -gt 0 ] || { echo "$app shows nothing ($1), see $out/$1.png" >&2; exit 1; }
  echo "$1: open, $(cat "$out/$1.count") things on the screen"
}

if [ -n "$older" ]; then
  [ -z "$known" ] || { echo "$app is installed already. Remove it first, so that its data is that of the older version." >&2; exit 1; }
  adb install -r "$older" > /dev/null; try older; adb install -r "$apk" > /dev/null; try update
  adb uninstall "$app" > /dev/null
fi
adb install -r "$apk" > /dev/null
try first
try again
adb shell settings put system font_scale 1.3; adb shell cmd uimode night yes > /dev/null
try large-dark
echo "$app opens"
