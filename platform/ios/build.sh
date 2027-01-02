#!/usr/bin/env bash
# Builds an app of this workspace for iPhone and iPad with iOS 17.4 or newer:
#   platform/ios/build.sh [PACKAGE]    default tasks; writes out/ios/PACKAGE/TITLE.app, and PACKAGE.ipa there for a phone
#   DEV=1                               a build that says where a trap happened, for the simulator unless FOR says otherwise
#   FOR=phone | simulator | mac         `mac` runs the same code on this Mac with Mac Catalyst, which needs no Xcode
#   SIGN="Apple Development: .." PROFILE=FILE.mobileprovision    what a phone wants before it takes the app
# Needs a Mac with blood, and Xcode with its iOS platform for a phone and the simulator.
set -euo pipefail
cd "$(dirname "$0")/../.."
if [ "$(uname)" != Darwin ]; then echo "Apps for iOS are built on a Mac." >&2; exit 1; fi
name=${1:-tasks}; here=platform/ios; desk=platform/desktop; gpu=platform/gpu
where=${FOR:-$([ -n "${DEV:-}" ] && echo simulator || echo phone)}
case $where in
  phone) sdk=iphoneos; target=arm64-apple-ios17.4; blood_target=ios-arm64 ;;
  simulator) sdk=iphonesimulator; target=arm64-apple-ios17.4-simulator; blood_target=ios-sim-arm64 ;;
  mac) sdk=macosx; target=arm64-apple-ios17.4-macabi; blood_target=maccatalyst-arm64 ;;
  *) echo "FOR is phone, simulator or mac, not $where." >&2; exit 1 ;;
esac
if [ $where != mac ]; then . $here/xcode.sh; fi
if ! root=$(xcrun --sdk $sdk --show-sdk-path 2>/dev/null); then
  echo "The $sdk SDK is missing. It comes with Xcode: install it from the App Store, open it once and let it add iOS. FOR=mac needs only the command line tools." >&2; exit 1
fi
out=out/ios/$name; made=$out-parts
rm -rf "out/ios/${name:?}-parts" "out/ios/${name:?}"
mkdir -p "$made"
{ read -r title; read -r id; } < <(sh tools/flodd desktop "$name" "$made")
sh $gpu/shaders.sh "$made"
app=$out/${title//\//-}.app
# A Mac wants its folders in an app, a phone everything side by side.
if [ $where = mac ]; then inside=$app/Contents; program=$inside/MacOS/$name; plist=$inside/Info.plist; files_to=$inside/Resources
else inside=$app; program=$app/$name; plist=$app/Info.plist; files_to=$app; fi
mkdir -p "$(dirname "$program")" "$files_to"
blood pkg fetch
if [ -n "${DEV:-}" ]; then blood=(--dev); c=(-g -O1); uses=all
else blood=(--opt z --lto off --strip-blame); c=(-Oz -flto -fvisibility=hidden); uses=$(sh tools/flodd parts "$name" macos-arm64); fi
more=(); own=(); added=(); calls=
# Code of the app and of the packages that it names for w.call: files in their folders ios/, see native.h. A framework that they import is linked.
case " $uses " in *" all "*|*" call "*)
  for folder in "examples/$name/ios" $(for one in $(sh tools/flodd about "$name" packages); do echo "packages/$one/ios"; done); do
    if [ -f "$folder/Info.plist" ]; then added+=("$folder/Info.plist"); fi
    for file in "$folder"/*.m; do
      if [ ! -f "$file" ]; then continue; fi
      own+=("$file"); one=$(basename "$file" .m)
      if grep -qE "^void $one\(FloddCall" "$file"; then calls="$calls X($one)"; fi
      for framework in $(sed -nE 's/^ *[#@](import|include) +<([A-Z][A-Za-z0-9]*)\/.*/\2/p' "$file"); do more+=(-framework "$framework"); done
    done
  done ;;
esac
. platform/apple/parts.sh
from=.; if [ -n "$extra" ]; then from=$made/more; sh tools/flodd overlay "$name" "$from" $extra; fi
if [ -z "${DEV:-}" ]; then
  # As in platform/macos/build.sh: the last link sees the app and the host's code as one program.
  mkdir "$made/cc"; printf '#!/bin/sh\nexec "%s" -flto "$@"\n' "$(command -v clang)" > "$made/cc/clang"; chmod +x "$made/cc/clang"
  export BLOOD_CC=$PWD/$made/cc/clang
fi
code=$PWD/$made/app.a
(cd "$from" && blood build "$name" "${blood[@]}" --emit staticlib --target $blood_target -o "$code")
if [ $where != mac ]; then
  sh $gpu/library.sh $sdk "${target/arm64/air64}" "$made" "${c[@]}"
  if [ -f "$made/shaders.metallib" ]; then c+=(-DLIBRARY); cp "$made/shaders.metallib" "$files_to/"; fi
fi
if [ -n "$calls" ]; then c+=("-DCALLS=$calls"); more+=("$here/call.m"); fi # not for the shaders above
common=(-target "$target" -isysroot "$root" -Wall -Wextra -Werror "${c[@]}" -include "$made/app.h" -I"$made" -I"$here" -I"$desk" -I"$gpu")
if [ $where = mac ]; then common+=(-iframework "$root/System/iOSSupport/System/Library/Frameworks"); fi
if [ -n "${TEST:-}" ]; then more+=("$TEST"); fi # see tests/run.sh
files=("$desk/desk.c" "$made/files.c" "$gpu/batch.c"); sqlite=
if grep -q DATABASE "$made/app.h"; then sqlite=-lsqlite3; files+=(platform/database/database.c platform/database/worker.c); fi
for file in "${files[@]}"; do clang -std=c17 "${common[@]}" -c "$file" -o "$made/$(basename "$file" .c).o"; done
# What an app writes is its own affair, so its warnings stop nothing.
for file in ${own[@]+"${own[@]}"}; do clang -fobjc-arc "${common[@]}" -Wno-error -c "$file" -o "$made/own-$(basename "$file" .m).o"; done
# The simulator reads who an app is from the program itself, and keeps secrets for no app that does not say it. Xcode does the same.
if [ $where = simulator ]; then
  echo "<plist version=\"1.0\"><dict><key>application-identifier</key><string>$id</string></dict></plist>" > "$made/rights.plist"
  derq query -f xml -i "$made/rights.plist" -o "$made/rights.der" --raw
  more+=(-Wl,-sectcreate,__TEXT,__entitlements,"$made/rights.plist" -Wl,-sectcreate,__TEXT,__ents_der,"$made/rights.der")
fi
clang -fobjc-arc "${common[@]}" "$here"/window.m "$here"/text.m "$here"/reader.m "$apple"/work.m ${more[@]+"${more[@]}"} "$gpu/metal.m" "$made"/*.o "$code" \
  -framework UIKit -framework Accessibility -framework Foundation -framework Metal -framework QuartzCore -framework CoreText -framework CoreGraphics -framework ImageIO -framework NaturalLanguage -framework PhotosUI ${sqlite:+"$sqlite"} \
  -Wl,-dead_strip -Wl,-dead_strip_dylibs -o "$program"
if [ -z "${DEV:-}" ]; then strip -x "$program"; fi

# The system ends an app that asks for one of these without saying why.
says() { printf '<key>%s</key><string>%s</string>' "$1" "$2"; }
why=
case " $uses " in *" all "*|*" photo "*|*" scan "*) why=$why$(says NSCameraUsageDescription "To take a photo or read a code when you ask for it.") ;; esac
case " $uses " in *" all "*|*" place "*|*" exact "*) why=$why$(says NSLocationWhenInUseUsageDescription "To find out where you are when you ask for it.") ;; esac
case " $uses " in *" all "*|*" record "*) why=$why$(says NSMicrophoneUsageDescription "To record what you say when you ask for it.") ;; esac
case " $uses " in *" all "*|*" prove "*) why=$why$(says NSFaceIDUsageDescription "To make sure that it is you.") ;; esac
shown=$(printf %s "$title" | sed 's/&/\&amp;/g; s/</\&lt;/g')
# A web address stays with the browser, unless the owner of the website lets the app have it.
links=; for one in $(sh tools/flodd about "$name" links); do
  case $one in https:*) ;; *) links="$links<dict><key>CFBundleURLName</key><string>$id</string><key>CFBundleURLSchemes</key><array><string>${one%://}</string></array></dict>" ;; esac
done
if [ -n "$links" ]; then links="<key>CFBundleURLTypes</key><array>$links</array>"; fi
case $where in phone) made_for=iPhoneOS ;; simulator) made_for=iPhoneSimulator ;; mac) made_for=MacOSX ;; esac
sides='<string>UIInterfaceOrientationPortrait</string><string>UIInterfaceOrientationLandscapeLeft</string><string>UIInterfaceOrientationLandscapeRight</string>'
cat > "$plist" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>$name</string>
  <key>CFBundleIdentifier</key><string>$id</string>
  <key>CFBundleName</key><string>$shown</string>
  <key>CFBundleDisplayName</key><string>$shown</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${VERSION:-0.1}</string>
  <key>CFBundleVersion</key><string>${VERSION:-0.1}</string>
  <key>CFBundleSupportedPlatforms</key><array><string>$made_for</string></array>
  $(if [ $where = mac ]; then echo '<key>LSMinimumSystemVersion</key><string>15.0</string>'; else echo '<key>MinimumOSVersion</key><string>17.4</string><key>LSRequiresIPhoneOS</key><true/>'; fi)
  <key>UIDeviceFamily</key><array><integer>1</integer><integer>2</integer></array>
  <key>UILaunchScreen</key><dict><key>UIColorName</key><string>Launch</string></dict>
  <key>UIApplicationSceneManifest</key><dict><key>UIApplicationSupportsMultipleScenes</key><false/></dict>
  <key>UIApplicationSupportsIndirectInputEvents</key><true/>
  <key>CADisableMinimumFrameDurationOnPhone</key><true/>
  <key>UISupportedInterfaceOrientations</key><array>$sides</array>
  <key>UISupportedInterfaceOrientations~ipad</key><array>$sides<string>UIInterfaceOrientationPortraitUpsideDown</string></array>
  $why
  $links
</dict></plist>
XML
for file in ${added[@]+"${added[@]}"}; do /usr/libexec/PlistBuddy -c "Merge $file" "$plist"; done
# The colour of the launch screen, and the icon. Apple's own tool makes all sizes of that from one, and tells in a plist what it is called.
if [ $where != mac ]; then
  things=$made/things.xcassets; by='"info": {"author": "flodd", "version": 1}'; icon=()
  mkdir -p "$things/Launch.colorset"; echo "{$by}" > "$things/Contents.json"
  read -r light dark < <(sh tools/flodd about "$name" launch)
  # An opacity of `1` would be one of 255.
  color() { echo "\"idiom\": \"universal\", \"color\": {\"color-space\": \"srgb\", \"components\": {\"red\": \"0x${1:0:2}\", \"green\": \"0x${1:2:2}\", \"blue\": \"0x${1:4:2}\", \"alpha\": \"1.000\"}}"; }
  echo "{\"colors\": [{$(color $light)}, {$(color $dark), \"appearances\": [{\"appearance\": \"luminosity\", \"value\": \"dark\"}]}], $by}" > "$things/Launch.colorset/Contents.json"
  if [ -f "$made/icon.png" ]; then
    set_of=$things/AppIcon.appiconset; mkdir "$set_of"; icon=(--app-icon AppIcon)
    picture=$made/icon.png
    # Apple takes no icon with holes in it. A JPEG has none, but its noise makes an app 70 KB larger.
    case $(sips -g hasAlpha "$picture") in *yes*) sips -s format jpeg -s formatOptions best "$picture" --out "$made/icon.jpg" >/dev/null; picture=$made/icon.jpg ;; esac
    sips -s format png -z 1024 1024 "$picture" --out "$set_of/icon.png" >/dev/null
    echo "{\"images\": [{\"filename\": \"icon.png\", \"idiom\": \"universal\", \"platform\": \"ios\", \"size\": \"1024x1024\"}], $by}" > "$set_of/Contents.json"
  fi
  xcrun actool "$things" --compile "$app" --platform $sdk --minimum-deployment-target 17.4 --target-device iphone --target-device ipad \
    ${icon[@]+"${icon[@]}"} --output-partial-info-plist "$made/things.plist" > "$made/things.log"
  /usr/libexec/PlistBuddy -c "Merge $made/things.plist" "$plist"
fi
if [ $where = phone ] && [ -n "${SIGN:-}" ]; then
  if [ -z "${PROFILE:-}" ]; then echo "SIGN needs PROFILE too, the .mobileprovision file that Apple gives for this app and these phones." >&2; exit 1; fi
  cp "$PROFILE" "$app/embedded.mobileprovision"
  security cms -D -i "$PROFILE" > "$made/profile.plist"
  plutil -extract Entitlements xml1 -o "$made/rights.plist" "$made/profile.plist"
  codesign --force --sign "$SIGN" --entitlements "$made/rights.plist" "$app"
elif [ $where != phone ]; then codesign --force --sign - "$app"; fi
if [ $where = phone ]; then
  mkdir "$made/Payload"; ditto "$app" "$made/Payload/$(basename "$app")"
  # Without what macOS notes about each file, which would lie beside it as `._NAME`, in no signature.
  ditto -c -k --norsrc --noextattr --keepParent "$made/Payload" "$out/$name.ipa"
  if [ -z "${SIGN:-}" ]; then echo "Not signed, so no phone takes it yet: see SIGN and PROFILE in platform/ios/build.sh." >&2; fi
fi
du -sk "$app"; ls -l "$program"
