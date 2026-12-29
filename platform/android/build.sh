#!/usr/bin/env bash
# Builds out/android/flodd.apk (arm64, signed with a debug key).
#   platform/android/build.sh [PACKAGE]    an app of this workspace, default tasks
#   STATE=1                                 the app goes on where it was after Android ended it (platform/android/state)
#   DEV=1                                   a development build for hot reload; platform/dev/dev.py --android starts it
# Needs blood, zip, a JDK, and ANDROID_HOME with an NDK, build-tools and one platform.
set -euo pipefail
cd "$(dirname "$0")/../.."
name=${1:-tasks}; here=platform/android; gpu=platform/gpu
latest() { find "$1" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1; }
export ANDROID_NDK_HOME=${ANDROID_NDK_HOME:-$(latest "$ANDROID_HOME/ndk")}
tools=$(latest "$ANDROID_HOME/build-tools"); platform=$(latest "$ANDROID_HOME/platforms")/android.jar
bin=$(echo "$ANDROID_NDK_HOME"/toolchains/llvm/prebuilt/*/bin)
out=out/android; apk=$out/apk; lib=$apk/lib/arm64-v8a
rm -rf "$apk" "$out/classes" "$out/assets"; mkdir -p "$lib" "$out/classes" "$out/assets"
blood_lib() { (cd "$1" && blood build "$name" "${@:3}" --emit cdylib --target android-arm64 -o "$2"); }
native() { "$bin/clang" --target=aarch64-linux-android28 -std=c17 -fPIC -shared -Wall -Wextra -Werror -Wl,-z,max-page-size=16384 -Wl,--no-undefined "$@"; }
# Bash 3 on macOS calls an empty array unset, hence ${host[@]+..} below.
small=(--opt z --lto full --strip-blame)
sources=("$here"/java/dev/flodd/*.java); host=(); link=(); rules=(--pg-conf "$here/shrink.pro"); manifest=$out/AndroidManifest.xml
start_with() { # CLASS: makes it the app's Application
  sed -i.bak "s/<application /&android:name=\"dev.flodd.$1\" /" "$manifest"
}
scanner() { case " $uses " in *" scan "*) echo platform/scan/embed_scan.blood ;; esac; } # what an app that scans has more of
# What the app uses of packages/flodd/device.blood and database.blood. A development build has all, because the next change may use it.
uses="share file photo note reminder place exact scan now database"

cp "$here/AndroidManifest.xml" "$manifest"
own=$(python3 tools/about.py "$name" "$manifest") # the app's own id, if it has one
id=${own:-dev.flodd.tasks}
blood pkg fetch
if [ -n "${DEV:-}" ]; then
  # The app's core is loaded by core.c, which can replace it.
  python3 platform/overlay.py "$name" "out/dev/$name-android/app" platform/dev/embed_dev.blood
  blood_lib "out/dev/$name-android/app" "$PWD/$lib/libflodd_app.so" --dev
  native -D_GNU_SOURCE -g platform/dev/core.c -ldl -llog -Wl,-soname,libflodd_core.so -o "$lib/libflodd_core.so"
  sources+=("$here"/dev/java/dev/flodd/*.java)
  start_with DevApp
  id=${own:-dev.flodd.$name}.dev
  link=(--debug-mode)
elif [ -n "${STATE:-}" ]; then
  uses=$(python3 tools/parts.py "$name" android-arm64)
  python3 platform/overlay.py "$name" "$out/state" platform/state/embed_state.blood $(scanner)
  blood_lib "$out/state" "$PWD/$lib/libflodd_core.so" "${small[@]}"
  host=($here/state/state.c)
  sources+=("$here"/state/java/dev/flodd/*.java)
  rules+=(--pg-conf "$here/state/shrink.pro")
  start_with StateApp
else
  uses=$(python3 tools/parts.py "$name" android-arm64)
  from=.
  if [ -n "$(scanner)" ]; then from=$out/scan; python3 platform/overlay.py "$name" "$from" $(scanner); fi
  blood_lib "$from" "$PWD/$lib/libflodd_core.so" "${small[@]}"
fi
[ "$id" = dev.flodd.tasks ] || link+=(--rename-manifest-package "$id")
case " $uses " in *" scan "*) host+=($here/scan.c) ;; esac
# Only then the system tells the app of its Back gesture while it lasts.
if [ -n "${DEV:-}" ] || grep -qF 'swipe_back(' examples/"$name"/*.blood; then
  uses="$uses swipe"
  sed -i.bak 's/<application /&android:enableOnBackInvokedCallback="true" /' "$manifest"
fi
sh "$here/has.sh" $uses > "$out/Has.java"
sources+=("$out/Has.java")
# Each line of device.txt names the uses that need it.
awk -v uses=" $uses " -v id="$id" 'NR == FNR {
    if (split($0, part, " \\| ") == 2) { n = split(part[1], any, " "); for (i = 1; i <= n; i++) if (index(uses, " " any[i] " ")) {
      gsub("APP", id, part[2]); if (part[2] ~ /^<uses/) before = before part[2]; else inside = inside part[2]; break } }
    next }
  /<application/ { printf "%s", before } /<\/application>/ { printf "%s", inside } { print }' "$here/device.txt" "$manifest" > "$manifest.new"
mv "$manifest.new" "$manifest"
case " $uses " in *" file "*|*" photo "*) rules+=(--pg-conf "$here/files.pro") ;; esac
case " $uses " in *" reminder "*) rules+=(--pg-conf "$here/reminder.pro") ;; esac
sh $gpu/shaders.sh "$out"
native -Oz -flto -fvisibility=hidden -I$gpu -I"$out" $here/host.c $here/jobs.c $here/reader.c ${host[@]+"${host[@]}"} $gpu/android.c $gpu/gl.c $gpu/loader.c $gpu/batch.c \
  -L"$lib" -lflodd_core -landroid -ljnigraphics -llog -lEGL -lGLESv3 -lm -Wl,-s -Wl,-soname,libflodd_host.so -o "$lib/libflodd_host.so"

javac -g:source,lines -Xlint:all,-options -Werror --release 11 -cp "$platform" -d "$out/classes" "${sources[@]}"
if [ -n "${DEV:-}" ]; then
  java -cp "$tools/lib/d8.jar" com.android.tools.r8.D8 --debug --min-api 28 --lib "$platform" --output "$apk" "$out"/classes/dev/flodd/*.class
else
  # R8 comes with d8 and also leaves out what nothing calls.
  java -cp "$tools/lib/d8.jar" com.android.tools.r8.R8 --release --min-api 28 --lib "$platform" "${rules[@]}" \
    --pg-map-output "$out/mapping.txt" --output "$apk" "$out"/classes/dev/flodd/*.class
fi
cp assets/WorkSans-Regular.ttf "$out/assets/regular.ttf"; cp assets/WorkSans-Bold.ttf "$out/assets/bold.ttf"
mkdir "$out/assets/pictures"
for file in assets/*.png assets/*.jpg; do # their names are what the app calls them
  if grep -qF "${file#assets/}" examples/"$name"/*.blood; then cp "$file" "$out/assets/pictures/"; fi
done
if [ -z "$(ls "$out/assets/pictures")" ] && grep -qF 'ui.image(' examples/"$name"/*.blood; then
  echo "$name calls ui.image, but no picture was packed: no file name from assets/ stands in full in examples/$name/*.blood. An app that only fetches its pictures needs none." >&2
fi

"$tools/aapt2" compile --dir $here/res -o "$out/res.zip"
"$tools/aapt2" link -I "$platform" --manifest "$manifest" ${link[@]+"${link[@]}"} -A "$out/assets" "$out/res.zip" -o "$out/raw.apk"
(cd "$apk" && zip -qr ../raw.apk classes.dex && zip -q0r ../raw.apk lib)
"$tools/zipalign" -f -P 16 4 "$out/raw.apk" "$out/flodd.apk"
key=$out/debug.keystore
[ -f "$key" ] || keytool -genkeypair -keystore "$key" -storepass android -keypass android -alias debug \
  -dname CN=debug -keyalg RSA -validity 10000 2>/dev/null
"$tools/apksigner" sign --ks "$key" --ks-pass pass:android --v1-signing-enabled false --v4-signing-enabled false "$out/flodd.apk"
rm "$out/raw.apk"
ls -l "$out/flodd.apk" "$lib"
