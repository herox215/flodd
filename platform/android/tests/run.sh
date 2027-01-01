#!/bin/sh
# Tests the whole view, Reader.java, reader.c, Words.java and the blocks for the device against the example apps. Needs blood, clang, a JDK and maven; no Android SDK.
set -eu
cd "$(dirname "$0")/../../.."
out="$PWD/out/android-tests"
jdk="$(dirname "$(dirname "$(readlink -f "$(command -v javac)")")")"
mkdir -p "$out/reader/dev/flodd" "$out/window"
cp platform/android/java/dev/flodd/*.java platform/android/dev/java/dev/flodd/*.java platform/android/state/java/dev/flodd/*.java "$out/reader/dev/flodd/"
CODE="dev.flodd.Push dev.flodd.Echo dev.flodd.sensors.Sensors" LINKS="greenhouse:// https://example.org/app/" sh platform/android/has.sh share file photo note reminder place exact scan now database swipe edges pick clip buzz awake sound socket keys back online compute view film own secret prove enter record stream link talk full call push fetch timer keep open texts pictures fill sets tables states actions contrast linger > "$out/reader/dev/flodd/Has.java"
cp platform/android/purchases/dev/flodd/Purchases.java "$out/reader/dev/flodd/"
mkdir -p "$out/reader/dev/flodd/sensors"; cp packages/sensors/android/Sensors.java "$out/reader/dev/flodd/sensors/"
if [ ! -f "$out/store/billing.jar" ]; then
  java platform/android/Libraries.java get "$out/store" platform/android/purchases/libraries.txt
  cp "$out"/store/jars/billing-[0-9]*.jar "$out/store/billing.jar"
fi
blood build tasks --emit cdylib -o "$out/libtasks.so"
blood build scripts --emit cdylib -o "$out/libscripts.so"
blood build gallery --emit cdylib -o "$out/libgallery.so"
clang -std=c17 -Wall -Wextra -Werror -shared -fPIC -I"$jdk/include" -I"$jdk/include/linux" \
  platform/android/reader.c platform/android/tests/host.c -L"$out" -ltasks -Wl,-rpath,"$out" -o "$out/libreader_test.so"
clang -std=c17 -Wall -Wextra -Werror -shared -fPIC -I"$jdk/include" -I"$jdk/include/linux" \
  platform/android/reader.c platform/android/tests/host.c -L"$out" -lgallery -Wl,-rpath,"$out" -o "$out/libroles_test.so"
clang -std=c17 -Wall -Wextra -Werror -shared -fPIC -I"$jdk/include" -I"$jdk/include/linux" \
  platform/android/tests/words.c -L"$out" -lscripts -Wl,-rpath,"$out" -o "$out/libwords_test.so"
clang -std=c17 -Wall -Wextra -Werror -shared -fPIC -I"$jdk/include" -I"$jdk/include/linux" -DCALL -Iplatform/android/tests -Iplatform/gpu \
  platform/android/host.c platform/android/jobs.c platform/android/reader.c platform/android/tests/window.c -L"$out" -ltasks -Wl,-rpath,"$out" -o "$out/window/libflodd_host.so"
rm -rf "$out/more"; sh tools/flodd overlay primes "$out/more" platform/compute/embed_compute.blood
(cd "$out/more" && blood build primes --emit cdylib -o "$out/libprimes.so")
clang -std=c17 -Wall -Wextra -Werror -shared -fPIC -I"$jdk/include" -I"$jdk/include/linux" \
  platform/android/compute.c -L"$out" -lprimes -Wl,-rpath,"$out" -o "$out/libcompute_test.so"
if [ ! -f "$out/monitor/classes.jar" ]; then
  mkdir -p "$out/monitor"
  curl -fsSL -o "$out/monitor/monitor.aar" https://maven.google.com/androidx/test/monitor/1.7.2/monitor-1.7.2.aar
  unzip -q -o "$out/monitor/monitor.aar" classes.jar -d "$out/monitor"
fi
# Robolectric's own download is often refused, so Maven fetches Android's classes first.
for version in 11-robolectric-6757853-i7 14-robolectric-10818077-i7 15-robolectric-12650502-i7; do
  [ -d "$HOME/.m2/repository/org/robolectric/android-all-instrumented/$version" ] ||
    mvn -q dependency:get -Dartifact=org.robolectric:android-all-instrumented:$version -Dtransitive=false
done
mvn -q -f platform/android/tests/pom.xml -Dout="$out" -Dfonts="$PWD/assets" test "$@"
echo "ok: Reader.java, Words.java and the blocks for the device"
