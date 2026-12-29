#!/bin/sh
# Tests core.c on a desktop with four versions of the example app. Needs blood, clang and python3.
set -eu
cd "$(dirname "$0")/../../../.."
out="$PWD/out/android-dev-tests"
mkdir -p "$out"
core() { # NAME: builds what is in $out/app
  (cd "$out/app" && blood build tasks --dev --emit cdylib -o "$out/$1.so")
}
python3 platform/overlay.py tasks "$out/app" platform/dev/embed_dev.blood
core first
view="$out/app/examples/tasks/app.blood"
sed -i 's/"Anlegen"/"Dazu"/; s/    size: f32 = 0.3/    size: str = "big"/; s/s\.size = v/s.size = "$v"/; s/\* s\.size/* 0.3/; s/ui.slider(s.size,/ui.slider(0.3,/' "$view"
core changed
sed -i 's/^pub fn view(.*/&\n    let none: Vec<u64> = []\n    if none[s.tasks.len()] == 1 { return }/' "$view"
core broken
sed -i '/let none: /d; /if none\[/d; s/\.Dark => .*/.Dark => { let none: Vec<u64> = []; s.dark = none[s.tasks.len()] == 1 }/' "$view"
core late
clang -std=c17 -D_GNU_SOURCE -g -Wall -Wextra -Werror platform/dev/core.c platform/android/dev/tests/reload.c -ldl -o "$out/reload"
rm -rf "$out/new"; mkdir "$out/new"
FLODD_APP="$out/first.so" FLODD_DEV="$out/new" "$out/reload" "$out" assets/WorkSans-Regular.ttf assets/WorkSans-Bold.ttf assets/drop.png
