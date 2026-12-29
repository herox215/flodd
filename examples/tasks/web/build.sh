#!/bin/sh
# Builds an example for the browser: build.sh [tasks|gallery]. Needs blood, wasm-ld and python3.
#   out/APP/        a website for any server that sends files
#   out/APP.html    the same in a single file, which opens without a server but loads slower
#   DEV=1           a debug build: it marks what is larger than its box, and an error names the functions it came from
set -eu
cd "$(dirname "$0")/../../.."
mkdir -p out
app=${1:-tasks}
if [ -n "${DEV:-}" ]; then
  python3 platform/overlay.py "$app" "out/dev/$app-debug" platform/dev/embed_dev.blood
  (cd "out/dev/$app-debug" && blood build "$app" --dev --symbols --target wasm32-unknown-unknown --emit cdylib -o "$OLDPWD/out/$app.wasm")
  python3 examples/tasks/web/page.py "$app" "out/$app.wasm" "out/$app.html"
  python3 examples/tasks/web/page.py "$app" "out/$app.wasm" "out/$app/"
  exit
fi
DEVICE=$(python3 tools/parts.py "$app" wasm32-unknown-unknown)
export DEVICE
blood build "$app" --opt z --lto full --strip-blame --target wasm32-unknown-unknown --emit cdylib -o "out/$app.wasm"
# Optional, from the npm package binaryen: another eighth smaller. page.py uses esbuild in the same way.
if command -v wasm-opt >/dev/null; then wasm-opt -Oz --all-features "out/$app.wasm" -o "out/$app.wasm"; fi
python3 examples/tasks/web/page.py "$app" "out/$app.wasm" "out/$app.html"
# Optional, with node: what the website shows before the app is there, and what search engines read. FIRST=0 leaves out the
# picture and TEXT=0 the texts. An app with a file web/paths has real paths as addresses, and one
# with about.blood says what each page is about, see docs/guide.md. SITE=https://example.com/ is where the website will be.
pages=
paths=$(ls "examples/$app/web/paths" 2>/dev/null || true)
about=$(ls "examples/$app/about.blood" 2>/dev/null || true)
if [ "${FIRST:-1}${TEXT:-1}$paths$about" != 00 ] && command -v node >/dev/null; then
  pages="out/first/$app.json"
  mkdir -p out/first
  python3 platform/overlay.py "$app" "out/first/$app" platform/first/embed_first.blood ${about:+platform/first/embed_about.blood}
  (cd "out/first/$app" && blood build "$app" --release --target wasm32-unknown-unknown --emit cdylib -o "../$app.wasm")
  node platform/first/pages.mjs "out/first/$app.wasm" assets/WorkSans-Regular.ttf assets/WorkSans-Bold.ttf $paths > "$pages"
fi
python3 examples/tasks/web/page.py "$app" "out/$app.wasm" "out/$app/" $pages
echo "out/$app/index.html and out/$app.html"
