#!/usr/bin/env bash
# Shows how much larger or smaller apps become, before a merge:
#   tools/size.sh [BASE]    compares the working tree with BASE, by default origin/main, or main without it
# `hello` is what every app carries, so a new widget must not change it. `tasks` uses most of Flodd.
# Sizes are compressed WebAssembly, as a browser loads it. Fails when hello grows by more than LIMIT bytes (500).
set -euo pipefail
cd "$(dirname "$0")/.."
base=${1:-$(git rev-parse -q --verify --abbrev-ref origin/main || echo main)}; limit=${LIMIT:-500}
old=$PWD/out/size/base; new=$PWD
git worktree remove --force "$old" 2>/dev/null || true
git worktree add -q --detach "$old" "$base"
trap 'git worktree remove --force "$old"' EXIT

# Compressed bytes of the app $2 in the checkout $1, or 0 when it has no such app.
size() {
  local module=$new/out/size/$2.wasm
  [ -f "$1/examples/$2/package.blood" ] || { echo 0; return; }
  (cd "$1" && blood build "$2" --opt z --lto full --strip-blame --target wasm32-unknown-unknown --emit cdylib -o "$module" >&2)
  gzip -9nc "$module" | wc -c
}

failed=0
for app in hello tasks; do
  before=$(size "$old" $app); after=$(size "$new" $app); grown=$((after - before))
  if [ "$before" = 0 ]; then echo "$app: $after bytes, not in $base"; continue; fi
  printf '%s: %d -> %d bytes (%+d)\n' $app "$before" "$after" $grown
  if [ $app = hello ] && [ $grown -gt "$limit" ]; then failed=1; fi
done
if [ $failed = 1 ]; then
  echo "Every app grows by this. Reach new code only through the widget that needs it, or say why it is worth it and set LIMIT." >&2
  exit 1
fi
