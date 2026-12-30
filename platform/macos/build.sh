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
case " $uses " in *" space "*) blood=("${blood[@]/#z/s}") ;; esac # a space is a lot to compute, see "Size" in docs/guide.md
# What only some apps use of packages/flodd/device.blood.
more=()
case " $uses " in *" all "*|*" share "*|*" file "*|*" photo "*|*" note "*|*" reminder "*) uses="$uses device" ;; esac
case " $uses " in *" all "*|*" pick "*|*" clip "*|*" buzz "*|*" awake "*|*" full "*|*" sound "*|*" socket "*|*" keys "*|*" back "*|*" online "*) uses="$uses gear" ;; esac
if [ "${uses/ device/}" != "$uses" ]; then c+=(-DDEVICE); more=("$here/device.m" "$here/camera.m" -framework AVFoundation -framework UniformTypeIdentifiers -framework UserNotifications); fi
if [ "${uses/ gear/}" != "$uses" ]; then c+=(-DGEAR); more+=("$here/gear.m" -framework AVFoundation -framework CoreMedia -framework UniformTypeIdentifiers -framework Network); fi
case " $uses " in *" all "*|*" held "*) c+=(-DHOLDS); more+=("$desk/held.c" "$here/held.m" -framework GameController) ;; esac
case " $uses " in *" all "*|*" view "*) c+=(-DVIEW); more+=("$here/views.m" -framework AVKit -framework AVFoundation -framework CoreMedia -framework WebKit) ;; esac
case " $uses " in *" all "*|*" place "*|*" exact "*) c+=(-DPLACES); more+=("$here/where.m" -framework CoreLocation) ;; esac
case " $uses " in *" all "*|*" scan "*) c+=(-DSCANS); more+=("$here/scan.m" -framework AVFoundation) ;; esac
case " $uses " in *" all "*|*" secret "*) c+=(-DSECRETS); more+=("$here/secrets.m" -framework Security) ;; esac
case " $uses " in *" all "*|*" prove "*) c+=(-DPROVES); more+=("$here/prove.m" -framework LocalAuthentication) ;; esac
case " $uses " in *" all "*|*" enter "*) c+=(-DENTERS); more+=("$here/enter.m" -framework AuthenticationServices -framework Security) ;; esac
case " $uses " in *" all "*|*" stream "*) c+=(-DSTREAMS) ;; esac
case " $uses " in *" all "*|*" space "*) c+=(-DSPACE) ;; esac
for part in surfaces shade figures crowds sky mirrors lamps bloom sprays samples; do case " $uses " in *" all "*|*" $part "*) c+=("-D$(echo $part | tr a-z A-Z)") ;; esac; done
case " $uses " in *" all "*|*" effect "*) c+=(-DEFFECT) ;; esac
case " $uses " in *" all "*|*" looks "*) c+=(-DLOOKS) ;; esac
case " $uses " in *" all "*|*" behind "*) c+=(-DBEHIND) ;; esac
case " $uses " in *" all "*|*" talk "*) case " $uses " in *" all "*|*" view "*) c+=(-DTALKS) ;; esac ;; esac
case " $uses " in *" all "*|*" record "*) c+=(-DRECORDS); more+=("$here/record.m" -framework AVFoundation) ;; esac
code=$made/app.a
if [ -n "${RELOAD:-}" ]; then c+=(-DRELOAD -DMATTER); code=
else
  from=.; case " $uses " in *" matter "*) c+=(-DMATTER); from=$made/more; sh tools/flodd overlay "$name" "$from" platform/matter/embed_matter.blood platform/matter/embed_crew.blood ;; esac
  if [ -z "${DEV:-}" ]; then
    # Blood gets a clang that gives bitcode, so that the last link sees the app and the host's code as one program and drops what this app never
    # uses. Blood's own --lto would make a finished object of the app first, in which every function stays.
    mkdir "$made/cc"; printf '#!/bin/sh\nexec "%s" -flto "$@"\n' "$(command -v clang)" > "$made/cc/clang"; chmod +x "$made/cc/clang"
    export BLOOD_CC=$PWD/$made/cc/clang
  fi
  to=$PWD/$code; (cd "$from" && blood build "$name" "${blood[@]}" --emit staticlib --target macos-arm64 -o "$to")
fi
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
