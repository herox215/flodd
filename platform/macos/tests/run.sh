#!/usr/bin/env bash
# Tests an app on a Mac from inside of it. It opens a window for some seconds.
#   platform/macos/tests/run.sh [roles]   what VoiceOver and test tools read and do in `gallery`
#   platform/macos/tests/run.sh catch     `yard` catches the mouse, but not the one of the person
set -euo pipefail
cd "$(dirname "$0")/../../.."
test=${1:-roles}; case $test in roles) name=gallery ;; catch) name=yard ;; *) echo "There is no test $test." >&2; exit 2 ;; esac
DEV=1 TEST=platform/macos/tests/$test.m platform/macos/build.sh $name
app=$(echo out/macos/$name/*.app)
# With a home of its own it leaves alone what the app saved here before.
home=$PWD/out/macos/$name-home; rm -rf "$home"; mkdir -p "$home"
HOME=$home "$app/Contents/MacOS/$name"
