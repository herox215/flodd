#!/usr/bin/env bash
# Opens finished programs as a person gets them, and sees that each stays open and draws something.
#   platform/linux/build.sh showcase && platform/linux/tests/open_test.sh out/linux/showcase/showcase      needs xvfb, xdotool and ImageMagick
# Leaves a picture of each in out/linux/open-test.
set -euo pipefail
cd "$(dirname "$0")/../../.."
if [ -z "${IN_XVFB:-}" ]; then IN_XVFB=1 exec xvfb-run -a -s "-screen 0 1000x760x24" bash "$0" "$@"; fi
out=$PWD/out/linux/open-test; home=$out/home; mkdir -p "$out"
for program in "$@"; do
  name=$(basename "$program")
  # A home of its own leaves alone what the app saved here before.
  rm -rf "$home"; mkdir -p "$home"
  HOME=$home XDG_DATA_HOME=$home XDG_CONFIG_HOME=$home "$program" 2> "$out/$name.log" & app=$!
  sleep 4
  if ! kill -0 $app 2> /dev/null; then echo "$name ended by itself:" >&2; cat "$out/$name.log" >&2; exit 1; fi
  import -window root "$out/$name.png"
  kill $app; wait $app 2> /dev/null || :
  colors=$(identify -format %k "$out/$name.png")
  [ "$colors" -gt 8 ] || { echo "$name draws nothing, see $out/$name.png" >&2; exit 1; }
  echo "$name opens, $colors colours"
done
