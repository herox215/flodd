#!/usr/bin/env bash
# Builds an app of this workspace as a program for Linux, with a window of GTK 4:
#   platform/linux/build.sh [PACKAGE]    default tasks; writes out/linux/PACKAGE/PACKAGE, and PACKAGE.deb there where dpkg-deb is
#   DEV=1                                 a build that says where a trap happened, and starts building sooner
#   BARE=1                                a window without GTK, see platform/linux/bare.sh
#   RELOAD=1                              only the window, for hot reload: `flodd dev` gives it the app's code
# Needs blood, clang and lld, pkg-config, and the development files of GTK 4.10, libsoup 3 and OpenGL ES,
# and those of SQLite for an app with a database.
set -euo pipefail
cd "$(dirname "$0")/../.."
# Since Bash 5.2 an & in the name of a folder would stand for what is replaced below.
shopt -u patsub_replacement 2>/dev/null || :
if [ "$(uname)" != Linux ]; then echo "Programs for Linux are built on Linux." >&2; exit 1; fi
# An app that says so in flodd.json gets a window without GTK, see "Bare windows" in docs/guide.md.
if [ -z "${DEV:-}${RELOAD:-}" ]; then
  case "${BARE:+linux}$(sh tools/flodd about "${1:-tasks}" bare)" in *linux*) exec bash platform/linux/bare.sh "${1:-tasks}" ;; esac
fi
name=${1:-tasks}; here=platform/linux; desk=platform/desktop; gpu=platform/gpu
out=out/linux/$name; made=$out-parts
rm -rf "out/linux/${name:?}-parts" "out/linux/${name:?}"
mkdir -p "$made" "$out"
{ read -r title; read -r id; } < <(sh tools/flodd desktop "$name" "$made")
sh $gpu/shaders.sh "$made"
blood pkg fetch
libs="gtk4 libsoup-3.0 egl glesv2"; needs=
if [ -n "${DEV:-}${RELOAD:-}" ]; then blood=(--dev); c=(-g -O1); link=(); uses=all
else blood=(--opt z --lto full --strip-blame); c=(-Oz -flto -ffunction-sections -fdata-sections -fvisibility=hidden); link=(-Wl,--gc-sections -Wl,-s -Wl,--icf=all)
  uses=$(sh tools/flodd parts "$name" "linux-$(uname -m | sed 's/x86_64/x64/; s/aarch64/arm64/')"); fi
case " $uses " in *" space "*) blood=("${blood[@]/#z/s}") ;; esac # a space is a lot to compute, see "Size" in docs/guide.md
# What only some apps use of packages/flodd/extras/device/device.blood.
more=(); case " $uses " in *" all "*|*" share "*|*" file "*|*" photo "*|*" note "*|*" reminder "*) uses="$uses device" ;; esac
case " $uses " in *" all "*|*" pick "*|*" clip "*|*" buzz "*|*" awake "*|*" full "*|*" sound "*|*" socket "*|*" keys "*|*" back "*|*" online "*) uses="$uses gear" ;; esac
if [ "${uses/ device/}" != "$uses" ]; then c+=(-DDEVICE); more=($here/device.c); fi
if [ "${uses/ gear/}" != "$uses" ]; then c+=(-DGEAR); more+=($here/gear.c $here/media.c); fi
case " $uses " in *" all "*|*" held "*|*" rumble "*) c+=(-DHOLDS); more+=($desk/held.c $here/held.c) ;; esac
case " $uses " in *" all "*|*" asset "*) c+=(-DASSETS) ;; esac
case " $uses " in *" all "*|*" rumble "*) c+=(-DRUMBLES) ;; esac
case " $uses " in *" all "*|*" catch "*) c+=(-DCATCHES); more+=($desk/catch.c $here/catch.c); libs="$libs x11 wayland-client" ;; esac
case " $uses " in *" all "*|*" view "*) c+=(-DVIEW); more+=($here/views.c)
  case " ${more[*]} " in *"/media.c "*) ;; *) more+=($here/media.c) ;; esac ;;
esac
case " $uses " in *" all "*|*" place "*|*" exact "*) c+=(-DPLACES); more+=($here/where.c) ;; esac
extra=; case " $uses " in *" all "*|*" scan "*) c+=(-DSCANS); more+=($here/scan.c); extra=platform/scan/embed_scan.blood ;; esac
# Both use the core from another thread. With DEV=1 an app does without that for falling solids.
case " $uses " in *" matter "*) c+=(-DMATTER); extra="$extra platform/matter/embed_matter.blood platform/matter/embed_crew.blood" ;; esac
if [ -n "${DEV:-}" ] && grep -q '^fn compute(' examples/"$name"/*.blood; then uses="$uses compute"; fi
case " $uses " in *" compute "*) c+=(-DCOMPUTES); more+=($desk/compute.c); extra="$extra platform/compute/embed_compute.blood" ;; esac
case " $uses " in *" all "*|*" secret "*) c+=(-DSECRETS); more+=($here/secrets.c); needs="$needs, libsecret-1-0" ;; esac
case " $uses " in *" all "*|*" enter "*) c+=(-DENTERS); more+=($here/enter.c) ;; esac
case " $uses " in *" all "*|*" stream "*) c+=(-DSTREAMS) ;; esac
# These are a lot to draw, so the program starts with the GPU, see platform/linux/slim.h. A development build has them from the start,
# because an app can come to use them while it runs.
case " $uses " in *" all "*|*" space "*|*" effect "*|*" sprites "*) c+=(-DGPU) ;; esac
case " $uses " in *" all "*|*" space "*) c+=(-DSPACE) ;; esac
for part in surfaces shade figures crowds built depths grains sky mirrors lamps bloom sprays samples turn sprites; do case " $uses " in *" all "*|*" $part "*) c+=("-D$(echo $part | tr a-z A-Z)") ;; esac; done
case " $uses " in *" all "*|*" effect "*) c+=(-DEFFECT) ;; esac
case " $uses " in *" all "*|*" looks "*) c+=(-DLOOKS) ;; esac
case " $uses " in *" all "*|*" behind "*) c+=(-DBEHIND) ;; esac
case " $uses " in *" all "*|*" record "*) c+=(-DRECORDS); more+=($here/record.c) ;; esac
# The system's SQLite, only for an app with a database.
if grep -q DATABASE "$made/app.h"; then libs="$libs sqlite3"; needs="$needs, libsqlite3-0"; more+=(platform/database/database.c platform/database/worker.c); fi
code=$made/app.a
if [ -n "${RELOAD:-}" ]; then c+=(-DRELOAD -DMATTER -DCOMPUTES); more+=($desk/dev.c $desk/compute.c); code=platform/dev/core.c
else
  from=.; if [ -n "$extra" ]; then from=$made/more; sh tools/flodd overlay "$name" "$from" $extra; fi
  to=$PWD/$code
fi
sources=("$here/window.c" "$here/work.c" "$here/reader.c" "${more[@]}" "$desk/desk.c" "$made/files.c" "$gpu/gl.c" "$gpu/loader.c" "$gpu/batch.c")
# shellcheck disable=SC2046
# The oldest versions that work are named, so that what newer ones call deprecated is no error.
args=(-std=c17 -D_GNU_SOURCE -DGDK_VERSION_MIN_REQUIRED=GDK_VERSION_4_10 -DGDK_VERSION_MAX_ALLOWED=GDK_VERSION_4_10
  -DGDK_PIXBUF_VERSION_MIN_REQUIRED=GDK_PIXBUF_VERSION_2_40 -DGDK_PIXBUF_VERSION_MAX_ALLOWED=GDK_PIXBUF_VERSION_2_40 -Wall -Wextra -Werror
  "${c[@]}" -include "$PWD/$made/app.h" -I"$PWD/$made" -I"$PWD/$desk" -I"$PWD/$gpu" $(pkg-config --cflags $libs | sed 's/-I/-isystem /g')
  "${sources[@]/#/$PWD/}"
  -fuse-ld=lld "${link[@]}" -Wl,--as-needed $(pkg-config --libs $libs) -lm -lpthread)
bin=$(dirname "$(readlink -f "$(command -v clang)")")
if [ -z "${DEV:-}${RELOAD:-}" ] && [ -x "$bin/ld.lld" ] && [ -x "$bin/llvm-dis" ]; then
  # A released app gets a smaller heap and is optimised together with the host's code, see packages/command/small.
  printf '%s\n' "${args[@]}" > "$made/link.txt"
  mkdir -p "$made/cc"; ln -sf "$bin/ld.lld" "$made/cc/"
  { echo "${FLODD_SMALL:-}$extra"; cat $gpu/*.* $here/*.* $desk/*.* platform/database/*.* "$made"/*.*; } | sh platform/small/stand_in.sh link "$made/cc/clang"
  to=$PWD/$out/$name
  (cd "$from" && FLODD_CLANG="$bin/clang" FLODD_LINK="$OLDPWD/$made/link.txt" FLODD_THREADS=$extra BLOOD_CC="$OLDPWD/$made/cc/clang" blood build "$name" "${blood[@]}" --emit cdylib -o "$to")
else
  if [ -z "${DEV:-}${RELOAD:-}" ]; then echo "platform/linux: ld.lld or llvm-dis is not beside $bin/clang, so the app is up to three times as large. The packages lld and llvm have them." >&2; fi
  if [ -z "${RELOAD:-}" ]; then (cd "$from" && blood build "$name" "${blood[@]}" --emit staticlib -o "$to"); fi
  clang "${args[@]}" "$PWD/$code" -o "$out/$name"
fi

# The package brings the entry in the menu and the icon. Its name takes no capitals and no _.
if [ -z "${RELOAD:-}" ] && command -v dpkg-deb > /dev/null; then
  root=$made/root
  mkdir -p "$root/DEBIAN" "$root/usr/bin" "$root/usr/share/applications" "$root/usr/share/icons/hicolor/512x512/apps"
  cp "$out/$name" "$root/usr/bin/$id"
  if [ -f "$made/icon.png" ]; then cp "$made/icon.png" "$root/usr/share/icons/hicolor/512x512/apps/$id.png"; fi
  # A web address stays with the browser here.
  kinds=$(sh tools/flodd about "$name" links | tr ' ' '\n' | sed -n '/^https:/d; s|\(.*\)://|x-scheme-handler/\1;|p' | tr -d '\n')
  printf '[Desktop Entry]\nType=Application\nName=%s\nExec=%s\nIcon=%s\nCategories=Utility;\n%s' "${title//\\/\\\\}" "$id${kinds:+ %u}" "$id" "${kinds:+MimeType=$kinds
}" > "$root/usr/share/applications/$id.desktop"
  printf 'Package: %s\nVersion: %s\nArchitecture: %s\nMaintainer: Flodd\nDepends: libgtk-4-1 (>= 4.10), libsoup-3.0-0, libgles2, libegl1%s\nDescription: %s\n' \
    "$(printf %s "$id" | tr 'A-Z_' 'a-z-')" "${VERSION:-0.1}" "$(dpkg --print-architecture)" "$needs" "$title" > "$root/DEBIAN/control"
  dpkg-deb --root-owner-group -Zxz --build "$root" "$out/$name.deb" > /dev/null
fi
ls -l "$out"
