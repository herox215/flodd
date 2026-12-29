#!/usr/bin/env bash
# Builds an app of this workspace as a program for Linux, with a window of GTK 4:
#   platform/linux/build.sh [PACKAGE]    default tasks; writes out/linux/PACKAGE/PACKAGE, and PACKAGE.deb there where dpkg-deb is
#   DEV=1                                 a build that says where a trap happened, and starts building sooner
#   RELOAD=1                              only the window, for hot reload: platform/dev/dev.py gives it the app's code
# Needs blood, python3, clang and lld, pkg-config, and the development files of GTK 4.10, libsoup 3 and OpenGL ES,
# and those of SQLite for an app with a database.
set -euo pipefail
cd "$(dirname "$0")/../.."
if [ "$(uname)" != Linux ]; then echo "Programs for Linux are built on Linux." >&2; exit 1; fi
name=${1:-tasks}; here=platform/linux; desk=platform/desktop; gpu=platform/gpu
out=out/linux/$name; made=$out-parts
rm -rf "out/linux/${name:?}-parts" "out/linux/${name:?}"
mkdir -p "$made" "$out"
{ read -r title; read -r id; } < <(python3 $desk/pack.py "$name" "$made")
sh $gpu/shaders.sh "$made"
blood pkg fetch
libs="gtk4 libsoup-3.0 egl glesv2"; needs=
if [ -n "${DEV:-}${RELOAD:-}" ]; then blood=(--dev); c=(-g -O1); link=(); uses=all
else blood=(--opt z --lto full --strip-blame); c=(-Oz -flto -ffunction-sections -fdata-sections -fvisibility=hidden); link=(-Wl,--gc-sections -Wl,-s -Wl,--icf=all)
  uses=$(python3 tools/parts.py "$name" "linux-$(uname -m | sed 's/x86_64/x64/; s/aarch64/arm64/')"); fi
# What only some apps use of packages/flodd/device.blood.
more=(); if [ -n "${uses/database/}" ]; then c+=(-DDEVICE); more=($here/device.c); fi
# The system's SQLite, only for an app with a database.
if grep -q DATABASE "$made/app.h"; then libs="$libs sqlite3"; needs=", libsqlite3-0"; more+=(platform/database/database.c platform/database/worker.c); fi
code=$made/app.a
if [ -n "${RELOAD:-}" ]; then c+=(-DRELOAD); more+=($desk/dev.c); code=platform/dev/core.c
else blood build "$name" "${blood[@]}" --emit staticlib -o "$PWD/$code"; fi
# shellcheck disable=SC2046
clang -std=c17 -D_GNU_SOURCE -DGDK_VERSION_MIN_REQUIRED=GDK_VERSION_4_10 -DGDK_VERSION_MAX_ALLOWED=GDK_VERSION_4_10 -Wall -Wextra -Werror \
  "${c[@]}" -include "$made/app.h" -I"$made" -I$desk -I$gpu $(pkg-config --cflags $libs | sed 's/-I/-isystem /g') \
  $here/window.c $here/work.c $here/reader.c "${more[@]}" $desk/desk.c "$made/files.c" $gpu/gl.c $gpu/loader.c $gpu/batch.c "$code" \
  -fuse-ld=lld "${link[@]}" -Wl,--as-needed $(pkg-config --libs $libs) -lm -lpthread -o "$out/$name"

# The package brings the entry in the menu and the icon. Its name takes no capitals and no _.
if [ -z "${RELOAD:-}" ] && command -v dpkg-deb > /dev/null; then
  root=$made/root
  mkdir -p "$root/DEBIAN" "$root/usr/bin" "$root/usr/share/applications" "$root/usr/share/icons/hicolor/512x512/apps"
  cp "$out/$name" "$root/usr/bin/$id"
  if [ -f "$made/icon.png" ]; then cp "$made/icon.png" "$root/usr/share/icons/hicolor/512x512/apps/$id.png"; fi
  printf '[Desktop Entry]\nType=Application\nName=%s\nExec=%s\nIcon=%s\nCategories=Utility;\n' "$title" "$id" "$id" > "$root/usr/share/applications/$id.desktop"
  printf 'Package: %s\nVersion: %s\nArchitecture: %s\nMaintainer: Flodd\nDepends: libgtk-4-1 (>= 4.10), libsoup-3.0-0, libgles2, libegl1%s\nDescription: %s\n' \
    "$(printf %s "$id" | tr 'A-Z_' 'a-z-')" "${VERSION:-0.1}" "$(dpkg --print-architecture)" "$needs" "$title" > "$root/DEBIAN/control"
  dpkg-deb --root-owner-group -Zxz --build "$root" "$out/$name.deb" > /dev/null
fi
ls -l "$out"
