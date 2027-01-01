#!/bin/sh
# Builds an example for the browser: build.sh [tasks|gallery]. Needs blood and wasm-ld.
#   out/APP/        a website for any server that sends files
#   out/APP.html    the same in a single file, which opens without a server but loads slower
#   DEV=1           a debug build: it marks what is larger than its box, and an error names the functions it came from
set -eu
cd "$(dirname "$0")/../.."
mkdir -p out
app=${1:-tasks}
if [ -n "${DEV:-}" ]; then
  sh tools/flodd overlay "$app" "out/dev/$app-debug" platform/dev/embed_dev.blood
  (cd "out/dev/$app-debug" && blood build "$app" --dev --symbols --target wasm32-unknown-unknown --emit cdylib -o "$OLDPWD/out/$app.wasm")
  sh tools/flodd page "$app" "out/$app.wasm" "out/$app.html"
  sh tools/flodd page "$app" "out/$app.wasm" "out/$app/"
  exit
fi
# Optional, with node: what the website shows before the app is there, and what search engines read. FIRST=0 leaves out the
# picture and TEXT=0 the texts. An app with a file web/paths has real paths as addresses, and one
# with about.blood says what each page is about, see docs/guide.md. SITE=https://example.com/, or "site" in flodd.json, is where the website will be.
# It comes from a build that nobody downloads, which is made beside the app's.
pages=
paths=$(ls "examples/$app/web/paths" 2>/dev/null || true)
about=$(ls "examples/$app/about.blood" 2>/dev/null || true)
first() {
  sh tools/flodd overlay "$app" "out/first/$app" platform/first/embed_first.blood ${about:+platform/first/embed_about.blood}
  cd "out/first/$app" && blood build "$app" --dev --target wasm32-unknown-unknown --emit cdylib -o "../$app.wasm"
}
if [ "${FIRST:-1}${TEXT:-1}$paths$about" != 00 ] && command -v node >/dev/null; then
  pages="out/first/$app.json"
  mkdir -p out/first
  first > "out/first/$app.log" 2>&1 &
fi
DEVICE=$(sh tools/flodd parts "$app" wasm32-unknown-unknown)
export DEVICE
# What the scripts of the page never call need not be in the module.
FLODD_CALLS=$(sh tools/flodd calls "$app")
export FLODD_CALLS
sh platform/small/web.sh "$app" "out/$app.wasm"
sh tools/flodd page "$app" "out/$app.wasm" "out/$app.html"
if [ -n "$pages" ]; then
  if ! wait $!; then cat "out/first/$app.log"; exit 1; fi
  fonts=$(sh tools/flodd letters "$app")
  sh tools/flodd about "$app" website > "out/first/$app.website"
  node platform/first/pages.mjs "out/first/$app.wasm" "$fonts" "$(sh tools/flodd piece "$fonts")" "out/first/$app.website" $paths > "$pages"
fi
# Optional, with node: the first frame of the website needs only the first half of the module, see packages/command/small/halves.blood. What draws on
# the GPU from the first frame on, or gives a worker the module, needs all of it.
module=out/$app.wasm
case " $DEVICE " in *" space "*|*" effect "*|*" behind "*|*" matter "*|*" compute "*) ;; *)
  if [ "${HALVES:-1}" != 0 ] && command -v node >/dev/null; then
    halves=out/halves/$app
    rm -f "$halves".*
    mkdir -p out/halves
    sh tools/flodd counted "$module" "$halves.counted.wasm"
    if [ -f "$halves.counted.wasm" ]; then
      sh tools/flodd about "$app" website > "$halves.website"
      if node platform/first/used.mjs "$halves.counted.wasm" "$(sh tools/flodd letters "$app" first)" "$halves.website" $pages > "$halves.used"; then
        sh tools/flodd halves "$module" "$halves.used" "$halves.wasm"
      fi
    fi
    if [ -f "$halves.wasm" ]; then module=$halves.wasm; else echo "the module of $app stays in one piece" >&2; fi
  fi ;;
esac
sh tools/flodd page "$app" "$module" "out/$app/" $pages
echo "out/$app/index.html and out/$app.html"
