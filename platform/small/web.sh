#!/bin/sh
# Builds the module of a released app for the web, as small as possible: web.sh APP OUT.wasm
#   FLODD_SMALL=0    lets Blood link it alone, to find out whether an error comes from here
#   FLODD_CALLS=..   the functions that the page calls, see build.sh in platform/web; without it all stay
# With LLVM's tools beside wasm-ld it goes through packages/command/small/wasm.blood, which saves 5 % compressed. With wasm-opt, from the npm package binaryen,
# it gets another 9 % smaller. Without them it only gets larger, and the last line here says what to install.
set -eu
app=$1; out=$2; small=$PWD/out/small
mkdir -p "$small"
FLODD_WASM_LD=$(command -v "${BLOOD_WASM_LD:-wasm-ld}" || true)
if [ -n "$FLODD_WASM_LD" ]; then
  # The folder that has llvm-link too. The name of the linker tells it what to do, so it stays.
  FLODD_WASM_LD=$(dirname "$(readlink -f "$FLODD_WASM_LD")")/wasm-ld
  echo "$FLODD_WASM_LD ${FLODD_SMALL:-} ${FLODD_CALLS:-}" | sh platform/small/stand_in.sh wasm "$small/wasm-ld"
  export FLODD_WASM_LD BLOOD_WASM_LD="$small/wasm-ld"
fi
# A space with thousands of solids is a lot to compute, see "Size" in docs/guide.md.
case " ${DEVICE:-} " in *" space "*) opt=s ;; *) opt=z ;; esac
# A worker does the steps of falling solids, and another one what the app computes beside itself.
from=.; far=
case " ${DEVICE:-} " in *" matter "*) far=platform/matter/embed_far.blood ;; esac
case " ${DEVICE:-} " in *" compute "*) far="$far platform/compute/embed_compute.blood" ;; esac
if [ -n "$far" ]; then from=$small/$app-far; sh tools/flodd overlay "$app" "$from" $far; fi
case $out in /*) to=$out ;; *) to=$PWD/$out ;; esac
(cd "$from" && blood build "$app" --opt $opt --lto full --strip-blame --target wasm32-unknown-unknown --emit cdylib -o "$to")
# No instruction says how its address is aligned, which no browser asks for: the file repeats itself more often then.
# Only what every browser with SIMD has. No app reads the first 1,024 bytes, which lie below the stack.
if command -v wasm-opt >/dev/null; then
  wasm-opt --enable-simd --enable-bulk-memory --enable-mutable-globals --enable-sign-ext --enable-nontrapping-float-to-int --strip-target-features \
    --low-memory-unused --always-inline-max-function-size=5 --one-caller-inline-max-function-size=20 --flatten --rereloop --merge-similar-functions \
    -Oz -Oz --converge --coalesce-locals --reorder-locals --dealign "$out" -o "$out"
fi
# Functions that are alike get next to each other: packages/command/small/order.blood.
sh tools/flodd order "$out"
lacks=
command -v esbuild >/dev/null || lacks=" esbuild"
command -v wasm-opt >/dev/null || lacks="$lacks binaryen"
if [ -n "$lacks" ]; then echo "platform/small: the website is about an eighth smaller after npm install -g$lacks"; fi
