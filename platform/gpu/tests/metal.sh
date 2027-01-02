#!/bin/sh
# Compares the Metal renderer with the software renderer on a Mac, as run.sh does for OpenGL. Needs blood and Xcode's tools.
#   platform/gpu/tests/metal.sh [space|effects|pen|fox|lake|lanterns|look]...    default all; `pen` is a space that an effect shows
set -eu
cd "$(dirname "$0")/../../.."
out=out/metal
mkdir -p $out
platform/gpu/shaders.sh $out
compare() { # NAME APP FLAGS
  name=$1; app=$2; shift 2
  blood build "$app" --release --emit staticlib -o $out/lib$app.a
  clang -fobjc-arc -O2 -Wall -Wextra -Werror -DRELOAD "$@" -I$out -Iplatform/gpu platform/gpu/tests/metal.m platform/gpu/metal.m platform/gpu/batch.c $out/lib$app.a \
    -framework Foundation -framework Metal -framework QuartzCore -framework ImageIO -framework CoreGraphics -o $out/$name
  fonts=assets/WorkSans.fonts
  [ "$app" != design ] || fonts=$(tools/flodd letters design)
  $out/$name "$fonts"
}
for one in ${*:-space effects pen fox lake lanterns look}; do
  case $one in
    space) compare space space -DSPACE ;;
    effects) compare effects effects -DEFFECT -DSAMPLES=92 -DPAUSE=40 ;;
    pen) compare pen effects -DEFFECT -DSPACE -DSAMPLES=-50 -DROW=45 -DPAUSE=40 ;;
    fox) compare fox fox -DSPACE -DSURFACES -DSHADE -DFIGURES -DCROWDS -DBUILT -DPAUSE=0 ;;
    lake) compare lake lake -DSPACE -DSHADE -DSKY -DMIRRORS -DLAMPS -DBLOOM -DSPRAYS -DPAUSE=66 ;;
    lanterns) compare lanterns lanterns -DSPACE -DSURFACES -DSHADE -DFIGURES -DCROWDS -DSKY -DLAMPS -DBLOOM -DPAUSE=135 -DPAUSE_ROW=94 ;;
    look) compare look design -DLOOKS -DBEHIND ;;
    *) echo "no test $one" >&2; exit 2 ;;
  esac
done
