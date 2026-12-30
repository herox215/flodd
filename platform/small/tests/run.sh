#!/bin/sh
# Uses each app in two forms in the same random way, as Blood links it and as platform/small does, and compares every frame,
# answer and text for screen readers. Needs Linux, blood, and clang with lld and LLVM's tools beside it.
#   platform/small/tests/run.sh [APP...]    default hello tasks gallery notes space
set -eu
cd "$(dirname "$0")/../../.."
out=$PWD/out/small-tests; bin=$(dirname "$(readlink -f "$(command -v clang)")")
mkdir -p "$out/cc"; ln -sf "$bin/ld.lld" "$out/cc/"
sh platform/small/stand_in.sh link "$out/cc/clang" < /dev/null
echo '{ global: fl_*; local: *; };' > "$out/exports.txt"
printf '%s\n' -shared -fPIC -Oz -flto -fuse-ld=lld -lm -Wl,--gc-sections "-Wl,--version-script=$out/exports.txt" > "$out/link.txt"
small() { FLODD_CLANG="$bin/clang" FLODD_LINK="$out/link.txt" BLOOD_CC="$out/cc/clang" "$@"; }
# The heap by itself: a long time, and with the threads that an app with a scanner has.
for with in "" -DTHREADS; do
  clang -std=c17 -Wall -Wextra -Werror -O2 $with platform/small/tests/heap.c -lpthread -o "$out/heap" && "$out/heap"
done
clang -std=c17 -Wall -Wextra -Werror -O2 platform/small/tests/compare.c -ldl -lm -o "$out/compare"
checks=
for app in ${@:-hello tasks gallery notes space}; do
  # As platform/linux/build.sh does it, a space is made for speed.
  case $app in space) how=s ;; *) how=z ;; esac
  blood build "$app" --opt $how --lto full --strip-blame --emit cdylib -o "$out/$app-blood.so"
  small blood build "$app" --opt $how --lto full --strip-blame --emit cdylib -o "$out/$app-small.so"
  "$out/compare" "$out/$app-blood.so" "$out/$app-small.so" assets/WorkSans.fonts &
  checks="$checks $!"
done
# The same for the web, with wasm-ld and node. It also tells how long the frames took.
for app in ${@:-hello tasks gallery notes space}; do
  command -v node wasm-ld >/dev/null || break
  FLODD_SMALL=0 sh platform/small/web.sh "$app" "$out/$app-blood.wasm"
  sh platform/small/web.sh "$app" "$out/$app-small.wasm"
  # A space takes the processor long, and is made with other options for speed.
  case $app in space) steps=60; export DEVICE=space ;; *) steps=1500; unset DEVICE ;; esac
  node platform/small/tests/compare.mjs "$out/$app-blood.wasm" "$out/$app-small.wasm" $steps &
  checks="$checks $!"
done
for check in $checks; do wait "$check"; done
