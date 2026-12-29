#!/usr/bin/env bash
# Builds an app of this workspace as a program for a Mac with an Apple chip, macOS 15 or newer:
#   platform/macos/build.sh [PACKAGE]    default tasks; writes out/macos/PACKAGE/TITLE.app, and PACKAGE.zip there
#   DEV=1                                 a build that says where a trap happened, and starts building sooner
#   RELOAD=1                              only the window, for hot reload: platform/dev/dev.py gives it the app's code
#   SIGN="Developer ID Application: .."  signs it for other Macs; without it only this Mac trusts it
# Needs a Mac with blood, python3 and Xcode's command line tools.
set -euo pipefail
cd "$(dirname "$0")/../.."
if [ "$(uname)" != Darwin ]; then echo "Apps for macOS are built on a Mac." >&2; exit 1; fi
name=${1:-tasks}; here=platform/macos; desk=platform/desktop; gpu=platform/gpu
out=out/macos/$name; made=$out-parts; target=arm64-apple-macos15.0
rm -rf "out/macos/${name:?}-parts" "out/macos/${name:?}"
mkdir -p "$made/icon.iconset"
{ read -r title; read -r id; } < <(python3 $desk/pack.py "$name" "$made")
sh $gpu/shaders.sh "$made"
app=$out/${title//\//-}.app; inside=$app/Contents
mkdir -p "$inside/MacOS" "$inside/Resources"
blood pkg fetch
if [ -n "${DEV:-}${RELOAD:-}" ]; then blood=(--dev); c=(-g -O1); uses=all
else blood=(--opt z --lto full --strip-blame); c=(-Oz -flto -fvisibility=hidden); uses=$(python3 tools/parts.py "$name" macos-arm64); fi
# What only some apps use of packages/flodd/device.blood.
more=()
if [ -n "${uses/database/}" ]; then c+=(-DDEVICE); more=("$here/device.m" "$here/camera.m" -framework AVFoundation -framework UniformTypeIdentifiers -framework UserNotifications); fi
code=$made/app.a
if [ -n "${RELOAD:-}" ]; then c+=(-DRELOAD); code=
else blood build "$name" "${blood[@]}" --emit staticlib --target macos-arm64 -o "$PWD/$code"; fi
common=(-target "$target" -Wall -Wextra -Werror "${c[@]}" -include "$made/app.h" -I"$made" -I"$desk" -I"$gpu")
# The system's SQLite, only for an app with a database.
files=("$desk/desk.c" "$made/files.c" "$gpu/batch.c"); sqlite=
if grep -q DATABASE "$made/app.h"; then sqlite=-lsqlite3; files+=(platform/database/database.c platform/database/worker.c); fi
if [ -n "${RELOAD:-}" ]; then files+=("$desk/dev.c" platform/dev/core.c); fi
for file in "${files[@]}"; do clang -std=c17 "${common[@]}" -c "$file" -o "$made/$(basename "$file" .c).o"; done
clang -fobjc-arc "${common[@]}" "$here"/window.m "$here"/work.m "$here"/reader.m ${more[@]+"${more[@]}"} "$gpu/metal.m" "$made"/*.o ${code:+"$code"} \
  -framework Cocoa -framework Metal -framework QuartzCore -framework CoreText -framework ImageIO ${sqlite:+"$sqlite"} -Wl,-dead_strip -o "$inside/MacOS/$name"
if [ -z "${DEV:-}${RELOAD:-}" ]; then strip -x "$inside/MacOS/$name"; fi

if [ -f "$made/icon.png" ]; then
  clang -fobjc-arc -framework Cocoa "$here/icon.m" -o "$made/icon"
  "$made/icon" "$made/icon.png" "$made/icon.iconset"
  iconutil -c icns "$made/icon.iconset" -o "$inside/Resources/icon.icns"
fi
# The system ends a program that opens the camera without saying why.
case " $uses " in *" all "*|*" photo "*) camera='<key>NSCameraUsageDescription</key><string>To take a photo when you ask for one.</string>' ;; *) camera= ;; esac
shown=$(printf %s "$title" | sed 's/&/\&amp;/g; s/</\&lt;/g')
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
  <key>NSPrincipalClass</key><string>NSApplication</string>
</dict></plist>
XML
if [ -n "${SIGN:-}" ]; then
  rights=()
  if [ -n "$camera" ]; then
    printf '<plist version="1.0"><dict><key>com.apple.security.device.camera</key><true/></dict></plist>' > "$made/rights.plist"
    rights=(--entitlements "$made/rights.plist")
  fi
  codesign --force --options runtime --timestamp ${rights[@]+"${rights[@]}"} --sign "$SIGN" "$app"
else codesign --force --sign - "$app"; fi
if [ -n "${RELOAD:-}" ]; then exit; fi
ditto -c -k --keepParent "$app" "$out/$name.zip"
du -sk "$app"; ls -l "$inside/MacOS/$name" "$out/$name.zip"
