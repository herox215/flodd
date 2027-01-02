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
blood build fox --release --emit staticlib -o $out/libfox.a
platform/gpu/tests/glass.sh # fox with glass over it
(cd out/glass && blood build fox --release --emit staticlib -o "$OLDPWD/$out/libglass.a")
blood build lake --release --emit staticlib -o $out/liblake.a
blood build lanterns --release --emit staticlib -o $out/liblanterns.a
blood build effects --release --emit staticlib -o $out/libeffects.a
blood build dust --release --emit staticlib -o $out/libdust.a
blood build design --release --emit staticlib -o $out/libdesign.a
platform/gpu/shaders.sh $out
strict="-std=c17 -O2 -Wall -Wextra -Werror"
clang $strict -DTURN -I$out platform/gpu/tests/compare.c platform/gpu/gl.c platform/gpu/loader.c platform/gpu/batch.c $out/libtasks.a $out/libdecoder.a \
  -lEGL -lGLESv2 -lm -lpthread -ldl -o $out/compare
clang $strict -DSPACE -Wno-unused-function -I$out platform/gpu/tests/space.c platform/gpu/gl.c platform/gpu/loader.c platform/gpu/batch.c $out/libspace.a $out/libdecoder.a \
  -lEGL -lGLESv2 -lm -lpthread -ldl -o $out/space
clang $strict -DSPACE -DSURFACES -DSHADE -DFIGURES -DCROWDS -DBUILT -DPAUSE=0 -DSLACK=4 -Wno-unused-function -I$out platform/gpu/tests/space.c platform/gpu/gl.c platform/gpu/loader.c platform/gpu/batch.c $out/libfox.a $out/libdecoder.a \
  -lEGL -lGLESv2 -lm -lpthread -ldl -o $out/fox
clang $strict -DSPACE -DEFFECT -DLOOKS -DTURN -DBEHIND -DSURFACES -DSHADE -DFIGURES -DCROWDS -DBUILT -DPAUSE=0 -DSLACK=4 -Wno-unused-function -I$out platform/gpu/tests/space.c platform/gpu/gl.c platform/gpu/loader.c platform/gpu/batch.c $out/libglass.a $out/libdecoder.a \
  -lEGL -lGLESv2 -lm -lpthread -ldl -o $out/glass-over
clang $strict -DSPACE -DSHADE -DSKY -DMIRRORS -DLAMPS -DBLOOM -DSPRAYS -DCOARSE=true -DPAUSE=66 -DSLACK=4 -Wno-unused-function -I$out platform/gpu/tests/space.c platform/gpu/gl.c platform/gpu/loader.c platform/gpu/batch.c $out/liblake.a $out/libdecoder.a \
  -lEGL -lGLESv2 -lm -lpthread -ldl -o $out/lake
clang $strict -DSPACE -DSURFACES -DSHADE -DFIGURES -DCROWDS -DDEPTHS -Wl,--wrap=fl_load -DSKY -DLAMPS -DBLOOM -DPAUSE=135 -DPAUSE_ROW=94 -DSLACK=4 -Wno-unused-function -I$out platform/gpu/tests/space.c platform/gpu/gl.c platform/gpu/loader.c platform/gpu/batch.c $out/liblanterns.a $out/libdecoder.a \
  -lEGL -lGLESv2 -lm -lpthread -ldl -o $out/lanterns
clang $strict -D_GNU_SOURCE -DSPACE -DGRAINS -ffunction-sections -Wl,--gc-sections -Wno-unused-function -I$out platform/gpu/tests/grains.c -lEGL -lGLESv2 -lm -o $out/grains
clang $strict -DSPACE -DGRAINS -Wno-unused-function -I$out platform/gpu/tests/dust.c platform/gpu/gl.c platform/gpu/loader.c platform/gpu/batch.c $out/libdust.a $out/libdecoder.a \
  -lEGL -lGLESv2 -lm -lpthread -ldl -o $out/dust
# Most apps with grains have other things in a space as well.
clang $strict -DSPACE -DGRAINS -DSURFACES -DSHADE -DFIGURES -DCROWDS -DBUILT -DSKY -DMIRRORS -DLAMPS -DBLOOM -DSPRAYS -Wno-unused-function -I$out platform/gpu/tests/dust.c platform/gpu/gl.c platform/gpu/loader.c platform/gpu/batch.c $out/libdust.a $out/libdecoder.a \
  -lEGL -lGLESv2 -lm -lpthread -ldl -o $out/dust-all
clang $strict -DEFFECT -DSAMPLES=92 -DPAUSE=40 -Wno-unused-function -I$out platform/gpu/tests/space.c platform/gpu/gl.c platform/gpu/loader.c platform/gpu/batch.c $out/libeffects.a $out/libdecoder.a \
  -lEGL -lGLESv2 -lm -lpthread -ldl -o $out/effects
clang $strict -DSPACE -DEFFECT -DSAMPLES=-50 -DROW=45 -DPAUSE=40 -DSLACK=4 -Wno-unused-function -I$out platform/gpu/tests/space.c platform/gpu/gl.c platform/gpu/loader.c platform/gpu/batch.c $out/libeffects.a $out/libdecoder.a \
  -lEGL -lGLESv2 -lm -lpthread -ldl -o $out/pen
clang $strict -DLOOKS -DTURN -DBEHIND -Wno-unused-function -I$out platform/gpu/tests/look.c platform/gpu/gl.c platform/gpu/loader.c platform/gpu/batch.c $out/libdesign.a $out/libdecoder.a \
  -lEGL -lGLESv2 -lm -lpthread -ldl -o $out/look
clang $strict -I$out platform/gpu/tests/parts.c -o $out/parts
$out/parts
$out/compare assets/WorkSans.fonts assets/valley.jpg assets/drop.png ${1:-}
$out/space assets/WorkSans.fonts
$out/fox assets/WorkSans.fonts
$out/glass-over assets/WorkSans.fonts
$out/lake assets/WorkSans.fonts
$out/lanterns assets/WorkSans.fonts
$out/grains
$out/dust assets/WorkSans.fonts
$out/dust-all assets/WorkSans.fonts
$out/effects assets/WorkSans.fonts
$out/pen assets/WorkSans.fonts # a space that an effect shows
$out/look "$(tools/flodd letters design)"
