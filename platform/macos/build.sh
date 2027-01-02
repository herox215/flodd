#!/usr/bin/env bash
# Builds an app of this workspace as a program for a Mac with an Apple chip, macOS 15 or newer:
#   platform/macos/build.sh [PACKAGE]    default tasks; writes out/macos/PACKAGE/TITLE.app, and PACKAGE.zip there
#   DEV=1                                 a build that says where a trap happened, and starts building sooner
#   RELOAD=1                              only the window, for hot reload: `flodd dev` gives it the app's code
#   SIGN="Developer ID Application: .."  signs it for other Macs; without it only this Mac trusts it
# Needs a Mac with blood and Xcode's command line tools.
set -euo pipefail
cd "$(dirname "$0")/../.."
if [ "$(uname)" != Darwin ]; then echo "Apps for macOS are built on a Mac." >&2; exit 1; fi
name=${1:-tasks}; here=platform/macos; desk=platform/desktop; gpu=platform/gpu
out=out/macos/$name; made=$out-parts; target=arm64-apple-macos15.0
rm -rf "out/macos/${name:?}-parts" "out/macos/${name:?}"
mkdir -p "$made/icon.iconset"
{ read -r title; read -r id; } < <(sh tools/flodd desktop "$name" "$made")
sh $gpu/shaders.sh "$made"
app=$out/${title//\//-}.app; inside=$app/Contents
mkdir -p "$inside/MacOS" "$inside/Resources"
blood pkg fetch
if [ -n "${DEV:-}${RELOAD:-}" ]; then blood=(--dev); c=(-g -O1); uses=all
else blood=(--opt z --lto off --strip-blame); c=(-Oz -flto -fvisibility=hidden); uses=$(sh tools/flodd parts "$name" macos-arm64); fi
more=()
if [ -n "${TEST:-}" ]; then more+=("$TEST"); fi # see tests/run.sh
. platform/apple/parts.sh
if [ "${uses/ device/}" != "$uses" ]; then more+=("$here/camera.m"); fi
case " $uses " in *" all "*|*" catch "*) c+=(-DCATCHES); more+=("$desk/catch.c" "$here/catch.m") ;; esac
code=$made/app.a
if [ -n "${RELOAD:-}" ]; then c+=(-DRELOAD -DMATTER -DCOMPUTES); more+=("$desk/compute.c"); code=
else
  from=.; if [ -n "$extra" ]; then from=$made/more; sh tools/flodd overlay "$name" "$from" $extra; fi
  if [ -z "${DEV:-}" ]; then
    # Blood gets a clang that gives bitcode, so that the last link sees the app and the host's code as one program and drops what this app never
    # uses. Blood's own --lto would make a finished object of the app first, in which every function stays.
    mkdir "$made/cc"; printf '#!/bin/sh\nexec "%s" -flto "$@"\n' "$(command -v clang)" > "$made/cc/clang"; chmod +x "$made/cc/clang"
    export BLOOD_CC=$PWD/$made/cc/clang
  fi
  to=$PWD/$code; (cd "$from" && blood build "$name" "${blood[@]}" --emit staticlib --target macos-arm64 -o "$to")
fi
# As on iPhone, for a faster first start on each Mac.
if [ -z "${DEV:-}${RELOAD:-}" ]; then
  sh $gpu/library.sh macosx "${target/arm64/air64}" "$made" "${c[@]}"
  if [ -f "$made/shaders.metallib" ]; then c+=(-DLIBRARY); cp "$made/shaders.metallib" "$inside/Resources/"; fi
fi
common=(-target "$target" -Wall -Wextra -Werror "${c[@]}" -include "$made/app.h" -I"$made" -I"$here" -I"$desk" -I"$gpu")
# The system's SQLite, only for an app with a database.
files=("$desk/desk.c" "$made/files.c" "$gpu/batch.c"); sqlite=
if grep -q DATABASE "$made/app.h"; then sqlite=-lsqlite3; files+=(platform/database/database.c platform/database/worker.c); fi
if [ -n "${RELOAD:-}" ]; then files+=("$desk/dev.c" platform/dev/core.c); fi
for file in "${files[@]}"; do clang -std=c17 "${common[@]}" -c "$file" -o "$made/$(basename "$file" .c).o"; done
clang -fobjc-arc "${common[@]}" "$here"/window.m "$apple"/work.m "$here"/reader.m ${more[@]+"${more[@]}"} "$gpu/metal.m" "$made"/*.o ${code:+"$code"} \
  -framework Cocoa -framework Metal -framework QuartzCore -framework CoreText -framework ImageIO ${sqlite:+"$sqlite"} -Wl,-dead_strip -o "$inside/MacOS/$name"
if [ -z "${DEV:-}${RELOAD:-}" ]; then strip -x "$inside/MacOS/$name"; fi

if [ -f "$made/icon.png" ]; then
  clang -fobjc-arc -framework Cocoa "$here/icon.m" -o "$made/icon"
  "$made/icon" "$made/icon.png" "$made/icon.iconset"
  iconutil -c icns "$made/icon.iconset" -o "$inside/Resources/icon.icns"
fi
# The system ends a program that opens the camera without saying why, and never tells one where it is.
case " $uses " in *" all "*|*" photo "*|*" scan "*) camera='<key>NSCameraUsageDescription</key><string>To take a photo or read a code when you ask for it.</string>' ;; *) camera= ;; esac
case " $uses " in *" all "*|*" place "*|*" exact "*) place='<key>NSLocationUsageDescription</key><string>To find out where you are when you ask for it.</string>' ;; *) place= ;; esac
case " $uses " in *" all "*|*" record "*) voice='<key>NSMicrophoneUsageDescription</key><string>To record what you say when you ask for it.</string>' ;; *) voice= ;; esac
shown=$(printf %s "$title" | sed 's/&/\&amp;/g; s/</\&lt;/g')
# A web address stays with the browser here.
links=; for one in $(sh tools/flodd about "$name" links); do
  case $one in https:*) ;; *) links="$links<dict><key>CFBundleURLName</key><string>$id</string><key>CFBundleURLSchemes</key><array><string>${one%://}</string></array></dict>" ;; esac
done
if [ -n "$links" ]; then links="<key>CFBundleURLTypes</key><array>$links</array>"; fi
cat > "$inside/Info.plist" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>$name</string>
  <key>CFBundleIdentifier</key><string>$id</string>
  <key>CFBundleName</key><string>$shown</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${VERSION:-0.1}</string>
  <key>CFBundleVersion</key><string>${VERSION:-0.1}</string>
  <key>LSMinimumSystemVersion</key><string>15.0</string>
  <key>NSHighResolutionCapable</key><true/>
  $camera
  $place
  $voice
  $links
  <key>NSPrincipalClass</key><string>NSApplication</string>
</dict></plist>
XML
if [ -n "${SIGN:-}" ]; then
  rights=()
  if [ -n "$camera$place$voice" ]; then
    printf '<plist version="1.0"><dict>%s%s%s</dict></plist>' "${camera:+<key>com.apple.security.device.camera</key><true/>}" \
      "${place:+<key>com.apple.security.personal-information.location</key><true/>}" "${voice:+<key>com.apple.security.device.audio-input</key><true/>}" > "$made/rights.plist"
    rights=(--entitlements "$made/rights.plist")
  fi
  codesign --force --options runtime --timestamp ${rights[@]+"${rights[@]}"} --sign "$SIGN" "$app"
else codesign --force --sign - "$app"; fi
if [ -n "${RELOAD:-}" ]; then exit; fi
ditto -c -k --keepParent "$app" "$out/$name.zip"
du -sk "$app"; ls -l "$inside/MacOS/$name" "$out/$name.zip"
