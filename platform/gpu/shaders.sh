#!/bin/sh
# Writes shaders.h into the folder $1: the shaders as C strings. Lines between `#ifdef` and `#endif` are only there for an app with that part.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
{
  printf '#if defined SKY || defined MIRRORS || defined LAMPS || defined BLOOM\n#define LIT\n#endif\n'
  for file in box.vert box.frag box.metal solid.vert space.vert swarm.vert crowd.vert space.frag space.metal blur.vert blur.frag show.vert show.frag spray.vert spray.frag effect.vert effect.frag effect.metal look.vert look.frag look.metal behind.vert behind.frag behind.metal grains.glsl grains.comp grains.vert grains.frag; do
    # A platform uses only its own.
    echo "__attribute__((unused)) static const char $(echo $file | tr a-z. A-Z_)[] ="
    sed 's://.*::; s/^ *//; s/ *$//; /^$/d' "$here/$file" | sed -e 's/["\\]/\\&/g' -e '/^#ifdef/b' -e '/^#endif/b' -e 's/.*/    "&\\n"/'
    echo "    ;"
  done
} > "$1/shaders.h"
