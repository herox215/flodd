#!/usr/bin/env bash
# Builds out/android/flodd.apk (arm64, signed with a debug key).
#   platform/android/build.sh [PACKAGE]    an app of this workspace, default tasks
#   STATE=1                                 the app goes on where it was after Android ended it (platform/android/state)
#   FLODD_SMALL=0                           keeps the heap and the traps of Blood's runtime, see packages/command/small
#   DEV=1                                   a development build for hot reload; `flodd dev android` starts it,
#                                           with the path of the app that it compiled itself in place of 1
# Needs blood, zip, a JDK, and ANDROID_HOME with an NDK, build-tools and one platform.
set -euo pipefail
cd "$(dirname "$0")/../.."
# Since Bash 5.2 an & in the name of a folder would stand for what is replaced below.
shopt -u patsub_replacement 2>/dev/null || :
name=${1:-tasks}; here=platform/android; gpu=platform/gpu
latest() { find "$1" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1; }
export ANDROID_NDK_HOME=${ANDROID_NDK_HOME:-$(latest "$ANDROID_HOME/ndk")}
tools=$(latest "$ANDROID_HOME/build-tools"); platform=$(latest "$ANDROID_HOME/platforms")/android.jar
bin=$(echo "$ANDROID_NDK_HOME"/toolchains/llvm/prebuilt/*/bin)
out=out/android; apk=$out/apk; lib=$apk/lib/arm64-v8a
rm -rf "$apk" "$out/classes" "$out/assets"; mkdir -p "$lib" "$out/classes" "$out/assets"
blood_lib() { (cd "$1" && blood build "$name" "${@:3}" --emit cdylib --target android-arm64 -o "$2"); }
c=(-std=c17 -fPIC -shared -Wall -Wextra -Werror -Wl,-z,max-page-size=16384 -Wl,--no-undefined)
native() { "$bin/clang" --target=aarch64-linux-android28 "${c[@]}" "$@"; }
# Bash 3 on macOS calls an empty array unset, hence ${link[@]+..} below.
sources=("$here"/java/dev/flodd/*.java); link=(); from=
# Scan.java has a native half as well, which only apps with a scanner get: reads_codes below.
host=($here/host.c $here/jobs.c $here/reader.c $gpu/android.c $gpu/gl.c $gpu/loader.c $gpu/batch.c)
native_host=(-Oz -flto -mno-outline-atomics -fvisibility=hidden -I"$PWD/$gpu" -I"$PWD/$out" -landroid -ljnigraphics -llog -lEGL -lGLESv3 -lm -Wl,-soname,libflodd_host.so)
# A released app is one library, with the C code of the host in it. It has only the functions that its Java code still calls, see below. The one in $out has the names for a crash report.
released() { # FOLDER
  printf '%s\n' "${c[@]}" "${host[@]/#/$PWD/}" "${native_host[@]}" -Wl,--exclude-libs,ALL -Wl,--gc-sections "-Wl,--version-script=$PWD/$out/exports.txt" > "$out/link.txt"
  mkdir -p "$out/cc"; ln -sf "$bin/ld.lld" "$out/cc/"
  case " $uses " in *" matter "*) fast=2 ;; *" space "*) fast=1 ;; *) fast= ;; esac # a space is a lot to compute, see "Size" in docs/guide.md
  # Blood links again only when the app or this script changed, so it hears of all else that goes into the library.
  { echo "${FLODD_SMALL:-} $fast" "$(more)"; cat "$gpu"/*.* "$here"/*.* "$out"/*.txt "$out"/*.h; } | sh platform/small/stand_in.sh link "$out/cc/clang"
  FLODD_CLANG="$bin/clang" FLODD_LINK="$PWD/$out/link.txt" FLODD_THREADS=$(more) FLODD_FAST=$fast BLOOD_CC="$PWD/$out/cc/clang" \
    blood_lib "$1" "$PWD/$out/libflodd_host.so" --opt z --lto full --strip-blame
  "$bin/llvm-strip" -s "$out/libflodd_host.so" -o "$lib/libflodd_host.so"
}
rules=(--pg-conf "$here/shrink.pro"); manifest=$out/AndroidManifest.xml
start_with() { # CLASS: makes it the app's Application
  sed -i.bak "s/<application /&android:name=\"dev.flodd.$1\" /" "$manifest"
}
reads_codes() { case " $uses " in *" scan "*) host+=("$here/scan.c") ;; esac; case " $uses " in *" compute "*) host+=("$here/compute.c") ;; esac; draws_spaces; }
draws_spaces() { case " $uses " in *" space "*) native_host+=(-DSPACE) ;; esac; for part in surfaces shade figures crowds built grains matter sky mirrors lamps bloom sprays samples turn sprites; do case " $uses " in *" $part "*) native_host+=("-D$(echo $part | tr a-z A-Z)") ;; esac; done; case " $uses " in *" effect "*) native_host+=(-DEFFECT) ;; esac; case " $uses " in *" call "*) native_host+=(-DCALL) ;; esac; case " $uses " in *" looks "*) native_host+=(-DLOOKS) ;; esac; case " $uses " in *" behind "*) native_host+=(-DBEHIND) ;; esac; }
# What an app that scans or computes, or in which solids fall, has more of. All use the core from another thread.
more() { case " $uses " in *" scan "*) echo platform/scan/embed_scan.blood ;; esac; case " $uses " in *" compute "*) echo platform/compute/embed_compute.blood ;; esac; case " $uses " in *" matter "*) echo platform/matter/embed_matter.blood platform/matter/embed_crew.blood ;; esac; }
# What the app uses of packages/flodd/extras/device/device.blood and database.blood. A development build has all, because the next change may use it.
uses="share file photo note reminder place exact scan now database pick clip buzz awake sound socket keys back online held rumble asset compute view film own secret prove enter record stream talk full call push bluetooth fetch timer keep open texts pictures svg space surfaces shade figures crowds built grains sky mirrors lamps bloom sprays effect samples turn sprites looks behind matter fill sets tables states actions contrast"

cp "$here/AndroidManifest.xml" "$manifest"
own=$(sh tools/flodd about "$name" "$manifest") # the app's own id, if it has one
id=${own:-dev.flodd.tasks}
blood pkg fetch
sh $gpu/shaders.sh "$out"
if [ -n "${DEV:-}" ]; then
  # The app's core is loaded by core.c, which can replace it.
  if [ "$DEV" = 1 ]; then
    sh tools/flodd overlay "$name" "out/dev/$name-android/app" platform/dev/embed_dev.blood
    blood_lib "out/dev/$name-android/app" "$PWD/$lib/libflodd_app.so" --dev
  else
    cp "$DEV" "$lib/libflodd_app.so"
  fi
  native -D_GNU_SOURCE -g platform/dev/core.c -ldl -llog -Wl,-soname,libflodd_core.so -o "$lib/libflodd_core.so"
  sources+=("$here"/dev/java/dev/flodd/*.java)
  start_with DevApp
  id=${own:-dev.flodd.$name}.dev
  link=(--debug-mode)
  reads_codes
  native "${host[@]}" "${native_host[@]}" -L"$lib" -lflodd_core -Wl,-s -o "$lib/libflodd_host.so"
elif [ -n "${STATE:-}" ]; then
  uses=$(sh tools/flodd parts "$name" android-arm64)
  sh tools/flodd overlay "$name" "$out/state" platform/state/embed_state.blood $(more)
  host+=($here/state/state.c)
  reads_codes
  from=$out/state
  sources+=("$here"/state/java/dev/flodd/*.java)
  rules+=(--pg-conf "$here/state/shrink.pro")
  start_with StateApp
else
  uses=$(sh tools/flodd parts "$name" android-arm64)
  from=.
  if [ -n "$(more)" ]; then from=$out/more; sh tools/flodd overlay "$name" "$from" $(more); fi
  reads_codes
fi
# The resources get the name of the app as well, which --rename-manifest-package would not do. Android then finds none of them by name.
sed -i.bak "s/ package=\"[^\"]*\"/ package=\"$id\"/" "$manifest"
# Another level of contrast brings other colours of the system, which would start the app from the beginning. Platforms before 36 lack the word.
if grep -qF '"assetsPaths"' "${platform%/*}/data/res/values/attrs_manifest.xml"; then sed -i.bak 's/|layoutDirection"/|layoutDirection|assetsPaths"/' "$manifest"; fi
# Only then the system tells the app of its Back gesture while it lasts.
if [ -n "${DEV:-}" ] || grep -qF 'swipe_back(' examples/"$name"/*.blood; then
  uses="$uses swipe"
  sed -i.bak 's/<application /&android:enableOnBackInvokedCallback="true" /' "$manifest"
fi
# The app draws into the window itself. Android would still start its own renderer for the views in it, which takes memory. Only videos, web pages and
# what an app brings itself need that.
case " $uses " in *" view "*|*" film "*|*" own "*|*" call "*|*" purchases "*) ;; *) sed -i.bak 's/android:name="dev.flodd.FloddActivity"/& android:hardwareAccelerated="false"/' "$manifest" ;; esac
# A slider at the side of the screen keeps the finger from the Back gesture, see Reader.java.
if [ -n "${DEV:-}" ] || grep -qE 'slider\(' examples/"$name"/*.blood $(ls packages/*/*.blood | grep -v ^packages/flodd/); then uses="$uses edges"; fi
# A password manager, or the message with a code, has something only for fields that say so, see Filling.java.
if [ -z "${DEV:-}" ] && cat examples/"$name"/*.blood $(ls packages/*/*.blood | grep -v ^packages/flodd/) | grep -F "ui.entry(" | grep -qvE "entry\(\.(Plain|Address|Number|Search)\)"; then uses="$uses fill"; fi
LINKS=$(sh tools/flodd about "$name" links); if [ -n "$LINKS" ]; then uses="$uses link"; fi
own_code=; CODE=; jars=; res=(); classes=(); shrink=()
# A development build would load the library of the store for every app.
if [ -n "${DEV:-}" ] && grep -qE '\.(products|buy|purchases|finish_purchase)\(' examples/"$name"/*.blood $(ls packages/*/*.blood | grep -v ^packages/flodd/); then uses="$uses purchases"; fi
case " $uses " in *" call "*|*" own "*|*" purchases "*) . "$here/code.sh"; find_code ;; esac
# Blocks of Flodd that are made like code of an app, see Native.java.
case " $uses " in *" bluetooth "*) CODE="$CODE dev.flodd.Bluetooth" ;; esac
# A push is shown as a notification.
case " $uses " in *" push "*) CODE="$CODE dev.flodd.Push"; uses="$uses note" ;; esac
if [ -n "$CODE" ]; then uses="$uses call"; fi
CODE=$CODE LINKS=$LINKS sh "$here/has.sh" $uses > "$out/Has.java"
sources+=("$out/Has.java")
# Each line of device.txt names the uses that need it.
awk -v uses=" $uses " -v id="$id" 'NR == FNR {
    if (split($0, part, " \\| ") == 2) { n = split(part[1], any, " "); for (i = 1; i <= n; i++) if (index(uses, " " any[i] " ")) {
      scheme = tolower(id); gsub("_", "-", scheme); gsub("SCHEME", scheme, part[2]); gsub("APP", id, part[2]); if (part[2] ~ /^<(uses|queries)/) before = before part[2]; else inside = inside part[2]; break } }
    next }
  /<application/ { printf "%s", before } /<\/application>/ { printf "%s", inside } { print }' "$here/device.txt" "$manifest" > "$manifest.new"
mv "$manifest.new" "$manifest"
case " $uses " in *" file "*|*" photo "*) rules+=(--pg-conf "$here/files.pro") ;; esac
case " $uses " in *" enter "*) rules+=(--pg-conf "$here/enter.pro") ;; esac
case " $uses " in *" push "*) rules+=(--pg-conf "$here/push.pro") ;; esac
case " $uses " in *" reminder "*) rules+=(--pg-conf "$here/reminder.pro") ;; esac

if [ -n "${DEV:-}" ]; then cp "$(sh tools/flodd letters "$name")" "$out/assets/fonts"; else
  # Plain fonts make the app a little larger and its start shorter.
  sh tools/flodd plain "$(sh tools/flodd letters "$name")" "$out/assets/fonts"; native_host+=(-DPLAIN_FONTS)
fi
mkdir "$out/assets/pictures"
shopt -s nocaseglob
for file in assets/*.png assets/*.jpg assets/*.jpeg assets/*.webp assets/*.gif assets/*.svg; do # their names are what the app calls them
  if grep -qF "${file#assets/}" examples/"$name"/*.blood; then cp "$file" "$out/assets/pictures/"; fi
done
shopt -u nocaseglob
[ -n "${DEV:-}" ] || sh tools/flodd pictures "$out/assets/pictures"
sh tools/flodd assets "$name" | while read -r file; do mkdir -p "$out/assets/files"; cp "$file" "$out/assets/files/"; done # for `w.asset`
"$tools/aapt2" compile --dir $here/res -o "$out/res.zip"
[ -z "$own_code" ] || own_parts
"$tools/aapt2" link -I "$platform" --manifest "$manifest" ${link[@]+"${link[@]}"} -A "$out/assets" "$out/res.zip" ${res[@]+"${res[@]}"} -o "$out/raw.apk"
[ -z "$own_code" ] || own_classes

# What a newer platform calls deprecated is no error, because the app also runs on older ones. What an app writes is its own affair.
lint=(-Xlint:all,-options,-deprecation,-removal -Werror); if [ -n "$own_code" ]; then lint=(-Xlint:none); fi
javac -g:source,lines "${lint[@]}" --release 11 -cp "$platform$jars" -d "$out/classes" "${sources[@]}"
if [ -n "$own_code" ]; then while IFS= read -r file; do classes+=("$file"); done < <(find "$out/classes" -name "*.class" ! -path "$out/classes/dev/flodd/[!/]*.class" -o -path "$out/classes/dev/flodd/*/*.class"); fi
if [ -n "${DEV:-}" ]; then
  java -cp "$tools/lib/d8.jar" com.android.tools.r8.D8 --debug --min-api 28 --lib "$platform" --output "$apk" "$out"/classes/dev/flodd/*.class ${classes[@]+"${classes[@]}"}
else
  # R8 comes with d8 and also leaves out what nothing calls.
  java -cp "$tools/lib/d8.jar" com.android.tools.r8.R8 --release --min-api 28 --lib "$platform" "${rules[@]}" \
    --pg-map-output "$out/mapping.txt" ${shrink[@]+"${shrink[@]}"} --output "$apk" "$out"/classes/dev/flodd/*.class ${classes[@]+"${classes[@]}"}
fi
# What libraries carry along for compilers and for people.
if [ -n "$own_code" ]; then leave_out; fi
# The library follows the Java code, as it exports what R8 left of the native methods. Those of an app's own code belong to a library of its own.
if [ -n "$from" ]; then
  calls=$("$tools/dexdump" "$apk"/classes*.dex | awk -F"'" '
    /Class descriptor/ { type = $2 ~ /^Ldev\/flodd\/[^\/]+;$/ ? substr($2, 2, length($2) - 2) : ""; gsub("_", "_1", type); gsub("/", "_", type) }
    /^ +name +:/ { name = $2; gsub("_", "_1", name) }
    type != "" && /^ +access +:.*NATIVE/ { printf " Java_%s_%s;", type, name }')
  if [ -z "$calls" ]; then echo "dexdump found no native method in $apk/classes.dex" >&2; exit 1; fi
  printf '{\n    global:%s JNI_*;\n    local: *;\n};\n' "$calls" > "$out/exports.txt"
  released "$from"
fi
# Everything is compressed but resources.arsc, which Android maps. Android unpacks the library when it installs the app.
rm -rf "$out/all"; mkdir "$out/all"; (cd "$out/all" && unzip -q ../raw.apk && mv ../apk/* . && rm -f ../raw.apk && zip -qrDX ../raw.apk . -x resources.arsc && zip -q0X ../raw.apk resources.arsc)
"$tools/zipalign" -f $([ -n "${DEV:-}" ] || echo -z) 4 "$out/raw.apk" "$out/aligned.apk" # -z looks for the smallest form, for some seconds
key=$(sh "$here/key.sh" "$out/debug.keystore")
java -cp "$tools/lib/apksigner.jar" $here/Sign.java "$out/aligned.apk" "$out/flodd.apk" "$key" android
rm "$out/raw.apk" "$out/aligned.apk"
ls -l "$out/flodd.apk"
