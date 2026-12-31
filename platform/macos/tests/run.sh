#!/usr/bin/env bash
# Tests on a Mac what VoiceOver and test tools read and do, from inside of the app. It opens a window for some seconds.
set -euo pipefail
cd "$(dirname "$0")/../../.."
DEV=1 TEST=platform/macos/tests/roles.m platform/macos/build.sh gallery
app=$(echo out/macos/gallery/*.app)
# With a home of its own it leaves alone what the app saved here before.
home=$PWD/out/macos/gallery-home; rm -rf "$home"; mkdir -p "$home"
HOME=$home "$app/Contents/MacOS/gallery"
