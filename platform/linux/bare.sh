#!/usr/bin/env bash
# Builds an app as a program for Linux whose window needs no toolkit, see "Bare windows" in docs/guide.md:
#   platform/linux/bare.sh APP    writes out/linux/APP/APP
# Needs blood, clang, lld and llvm-dis.
set -euo pipefail
cd "$(dirname "$0")/../.."
app=$1; here=platform/linux; desk=platform/desktop; out=out/linux/$app; made=$out-parts
rm -rf "out/linux/${app:?}-parts" "out/linux/${app:?}"
for use in $(sh tools/flodd parts "$app" "linux-$(uname -m | sed 's/x86_64/x64/; s/aarch64/arm64/')"); do
  case $use in
    actions|contrast|keep|linger|now|open|sets|states|tables|texts|timer) ;;
    *) echo "$app uses $use, which a bare window does not have. | fix: take \"bare\" out of \"window\" in its flodd.json, and it gets a window of GTK" >&2; exit 1 ;;
  esac
done
mkdir -p "$made/cc" "$out"
sh tools/flodd desktop "$app" "$made" plain > /dev/null
bin=$(dirname "$(readlink -f "$(command -v clang)")")
printf '%s\n' -std=c17 -D_GNU_SOURCE -DBARE=1 -Wall -Wextra -Werror -Oz -flto -ffunction-sections -fdata-sections -fvisibility=hidden -fno-asynchronous-unwind-tables \
  -include "$PWD/$made/app.h" -I"$PWD/$made" -I"$PWD/$desk" "$PWD/$here/bare.c" "$PWD/$desk/desk.c" "$PWD/$made/files.c" \
  -fuse-ld=lld -Wl,--gc-sections -Wl,-s -Wl,--icf=all -Wl,--build-id=none -Wl,--as-needed -lm > "$made/link.txt"
ln -sf "$bin/ld.lld" "$made/cc/"
{ echo "${FLODD_SMALL:-}"; cat $here/bare.c $here/keys.h $desk/*.* "$made"/*.*; } | sh platform/small/stand_in.sh link "$made/cc/clang"
FLODD_CLANG="$bin/clang" FLODD_LINK="$PWD/$made/link.txt" FLODD_THREADS='' BLOOD_CC="$PWD/$made/cc/clang" \
  blood build "$app" --opt z --lto full --strip-blame --emit cdylib -o "$PWD/$out/$app"
ls -l "$out"
