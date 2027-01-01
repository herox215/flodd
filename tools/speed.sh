#!/usr/bin/env bash
# Shows whether frames take more work than before, before a merge:
#   tools/speed.sh [BASE [CASE...]]    compares the working tree with BASE, by default origin/main, or main without it
# The cases are `JOBS` in examples/bench/main.blood, and BASE gets that file from the working tree, so both do the same work.
# `blood profile --compare` counts instructions, allocations and copies, which hardly vary, unlike time. A processor that does not tell its
# instructions, as in most virtual machines, is counted by valgrind if that is installed. Fails when a case takes over 2 % more.
# Both are built like a finished app. In a plain build the same code takes more or less work when it only moves to another file.
set -euo pipefail
cd "$(dirname "$0")/.."
base=${1:-$(git rev-parse -q --verify --abbrev-ref origin/main || echo main)}; shift || true
out=$PWD/out/speed; old=$out/base; fonts=$PWD/assets/WorkSans.fonts
mkdir -p "$out"
git worktree remove --force "$old" 2>/dev/null || true
git worktree add -q --detach "$old" "$base"
trap 'git worktree remove --force "$old"' EXIT
cp examples/bench/*.blood "$old/examples/bench/"
finished=(--opt z --lto full --strip-blame)
(cd "$old" && blood build bench.main "${finished[@]}" -o "$out/before" >&2) || { echo "$base does not build with the cases of today" >&2; exit 1; }
blood build bench.main "${finished[@]}" -o "$out/after" >&2

# Instructions of the program $1 in the case $2, by valgrind.
count() { valgrind --tool=callgrind --callgrind-out-file=/dev/null "$1" "$fonts" "$2" 2>&1 >/dev/null | sed -n 's/.*Collected : //p'; }

# Compares the case $1 and leaves its line in $1.line. Answers 2 when it takes more work and 1 when it cannot run.
compare() {
  local one=$1 program=$out/bench-$1 code=0 before after slower=
  # Blood compares only what lies in the same place.
  cp "$out/before" "$program"
  blood profile --bin "$program" --runs 3 --warmup 0 --no-checksum --save "$out/$one.jsonl" -- "$fonts" "$one" > "$out/$one.txt" 2>&1 || { cat "$out/$one.txt" >&2; return 1; }
  cp "$out/after" "$program"
  blood profile --bin "$program" --runs 3 --warmup 0 --no-checksum --compare "$out/$one.jsonl" -- "$fonts" "$one" > "$out/$one.txt" 2>&1 || code=$?
  if [ $code != 0 ] && [ $code != 2 ]; then cat "$out/$one.txt" >&2; return 1; fi
  # A few more copies in the whole run are work of one time, such as those of another mesh.
  if grep -q 'SLOWER — buffer_copies grew$' "$out/$one.txt"; then
    before=$(sed -n 's/.*"buffer_copies":\([0-9]*\).*/\1/p' "$out/$one.jsonl" | head -1); after=$(sed -n 's/.*buf-copies \([0-9]*\) .*/\1/p' "$out/$one.txt" | head -1)
    if [ "$after" -le $((before * 102 / 100 + 5)) ]; then code=0; fi
  fi
  if ! grep -q '"insns":null' "$out/$one.jsonl"; then
    printf '%-8s %s\n' "$one" "$(sed -n 's/^COMPARE ([^)]*): //p' "$out/$one.txt")" > "$out/$one.line"; return $code
  fi
  if [ $blind = 0 ]; then
    before=$(count "$out/before" "$one"); after=$(count "$out/after" "$one")
    if [ $((after * 100)) -gt $((before * 102)) ]; then code=2; fi
    awk -v name="$one" -v a="$before" -v b="$after" 'BEGIN { printf "%-8s %8.1f -> %8.1f million instructions (%+.1f %%)", name, a / 1e6, b / 1e6, (b / a - 1) * 100 }' > "$out/$one.line"
  else printf '%-8s' "$one" > "$out/$one.line"; fi
  if [ $code = 2 ]; then slower=', SLOWER'; fi
  printf ', %s%s\n' "$(sed -n 's/.*\(allocs [-+][0-9]*\).*/\1/p' "$out/$one.txt" | tail -1)" "$slower" >> "$out/$one.line"
  return $code
}

all=$(sed -n 's/^    Job { name: "\([^"]*\)".*/\1/p' examples/bench/main.blood)
cases=${*:-$all}
for one in $cases; do grep -qx -- "$one" <<< "$all" || { echo "no case $one, only" $all >&2; exit 1; }; done
blind=0; command -v valgrind >/dev/null || blind=1
# One case for each core, as counts do not depend on what else runs.
cores=$(getconf _NPROCESSORS_ONLN); failed=0; broken=0; set -- $cases
while [ $# -gt 0 ]; do
  names=(); jobs=()
  while [ $# -gt 0 ] && [ ${#names[@]} -lt "$cores" ]; do rm -f "$out/$1.jsonl" "$out/$1.line"; compare "$1" & jobs+=($!); names+=("$1"); shift; done
  for i in "${!names[@]}"; do
    code=0; wait "${jobs[$i]}" || code=$?
    if [ $code = 2 ]; then failed=1; elif [ $code != 0 ]; then broken=1; echo "${names[$i]} did not run" >&2; continue; fi
    cat "$out/${names[$i]}.line"
  done
done
if [ $broken = 1 ]; then exit 1; fi
if [ $blind = 1 ] && grep -q '"insns":null' "$out"/*.jsonl; then echo "Only allocations and copies were compared: this processor does not count instructions, and valgrind is not installed." >&2; fi
if [ $failed = 1 ]; then echo "A case takes more work than in $base. \`blood profile bench.main --alloc\` or \`--sample\` shows where; or say why it is worth it." >&2; exit 1; fi
