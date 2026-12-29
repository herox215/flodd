#!/bin/sh
# Compares the OpenGL renderer with the software renderer on Linux.
# Needs blood, clang and Mesa: apt install libegl-dev libgles-dev libegl-mesa0 libgl1-mesa-dri
set -eu
cd "$(dirname "$0")/../../.."
out=out/gpu
mkdir -p $out
blood build tasks --release --emit staticlib -o $out/libtasks.a
# The prefix keeps the runtimes of the two libraries apart.
blood build decoder --release --emit staticlib --rt-prefix decoder -o $out/libdecoder.a
blood build space --release --emit staticlib -o $out/libspace.a
blood build effects --release --emit staticlib -o $out/libeffects.a
blood build design --release --emit staticlib -o $out/libdesign.a
platform/gpu/shaders.sh $out
strict="-std=c17 -O2 -Wall -Wextra -Werror"
clang $strict -I$out platform/gpu/tests/compare.c platform/gpu/gl.c platform/gpu/loader.c platform/gpu/batch.c $out/libtasks.a $out/libdecoder.a \
  -lEGL -lGLESv2 -lm -lpthread -ldl -o $out/compare
clang $strict -DSPACE -Wno-unused-function -I$out platform/gpu/tests/space.c platform/gpu/gl.c platform/gpu/loader.c platform/gpu/batch.c $out/libspace.a $out/libdecoder.a \
  -lEGL -lGLESv2 -lm -lpthread -ldl -o $out/space
clang $strict -DEFFECT -DPAUSE=85 -Wno-unused-function -I$out platform/gpu/tests/space.c platform/gpu/gl.c platform/gpu/loader.c platform/gpu/batch.c $out/libeffects.a $out/libdecoder.a \
  -lEGL -lGLESv2 -lm -lpthread -ldl -o $out/effects
clang $strict -DLOOKS -DBEHIND -Wno-unused-function -I$out platform/gpu/tests/look.c platform/gpu/gl.c platform/gpu/loader.c platform/gpu/batch.c $out/libdesign.a $out/libdecoder.a \
  -lEGL -lGLESv2 -lm -lpthread -ldl -o $out/look
clang $strict -I$out platform/gpu/tests/parts.c -o $out/parts
$out/parts
$out/compare assets/WorkSans.fonts assets/valley.jpg assets/drop.png ${1:-}
$out/space assets/WorkSans.fonts
$out/effects assets/WorkSans.fonts
$out/look "$(tools/flodd letters design)"
