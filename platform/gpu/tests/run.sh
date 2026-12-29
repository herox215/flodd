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
platform/gpu/shaders.sh $out
strict="-std=c17 -O2 -Wall -Wextra -Werror"
clang $strict -I$out platform/gpu/tests/compare.c platform/gpu/gl.c platform/gpu/loader.c platform/gpu/batch.c $out/libtasks.a $out/libdecoder.a \
  -lEGL -lGLESv2 -lm -lpthread -ldl -o $out/compare
clang $strict -fsyntax-only -I$out platform/gpu/android.c
$out/compare assets/WorkSans-Regular.ttf assets/WorkSans-Bold.ttf assets/valley.jpg assets/drop.png ${1:-}
