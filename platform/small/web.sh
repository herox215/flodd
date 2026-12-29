#!/bin/sh
# Builds the module of a released app for the web, as small as possible: web.sh APP OUT.wasm
#   FLODD_SMALL=0    lets Blood link it alone, to find out whether an error comes from here
# With LLVM's tools beside wasm-ld it goes through wasm.py, which saves 5 % compressed. With wasm-opt, from the npm package binaryen,
# it gets another 9 % smaller. Without them it only gets larger.
set -eu
app=$1; out=$2; small=$PWD/out/small
mkdir -p "$small"
FLODD_WASM_LD=$(command -v "${BLOOD_WASM_LD:-wasm-ld}" || true)
if [ -n "$FLODD_WASM_LD" ]; then
  # The folder that has llvm-link too. The name of the linker tells it what to do, so it stays.
  FLODD_WASM_LD=$(dirname "$(readlink -f "$FLODD_WASM_LD")")/wasm-ld
  # Blood links again only when the app or this script changed, so the script names all else that counts.
  printf '#!/bin/sh\n# %s\nexec python3 "%s" "$@"\n' "$( (echo "$FLODD_WASM_LD ${FLODD_SMALL:-}"; cat platform/small/*.py) | cksum)" \
    "$PWD/platform/small/wasm.py" > "$small/wasm-ld"; chmod +x "$small/wasm-ld"
  export FLODD_WASM_LD BLOOD_WASM_LD="$small/wasm-ld"
fi
blood build "$app" --opt z --lto full --strip-blame --target wasm32-unknown-unknown --emit cdylib -o "$out"
# The functions stay in Blood's order, in which those alike are near each other, and no instruction says how its address is aligned,
# which no browser asks for: the file repeats itself more often then.
# Only what every browser with SIMD has. No app reads the first 1,024 bytes, which lie below the stack.
if command -v wasm-opt >/dev/null; then
  wasm-opt --enable-simd --enable-bulk-memory --enable-mutable-globals --enable-sign-ext --enable-nontrapping-float-to-int --strip-target-features \
    --low-memory-unused --flatten --rereloop -Oz -Oz --converge --coalesce-locals --dealign "$out" -o "$out"
fi
