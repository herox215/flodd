#!/usr/bin/env bash
# Builds out/terminal/APP, one file that shows an app of this workspace in a terminal.
#   platform/terminal/build.sh [PACKAGE] [TARGET]    default tasks for this computer; TARGET as for `blood build`
#   DEV=1                                            a debug build, which is larger and says where it crashed
# Needs blood and python3.
set -euo pipefail
cd "$(dirname "$0")/../.."
name=${1:-tasks}; out=out/terminal; app=$out/$name-app
small=(--opt z --lto full --strip-blame); if [ -n "${DEV:-}" ]; then small=(--dev); fi
mkdir -p "$out"
python3 platform/terminal/overlay.py "$name" "$app"
(cd "$app" && blood pkg fetch && blood build "$name.terminal.main" "${small[@]}" ${2:+--target "$2"} -o "$PWD/../$name")
ls -l "$out/$name"
