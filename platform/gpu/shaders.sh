#!/bin/sh
# Writes shaders.h into the folder $1: the shaders as C strings. Lines between `#ifdef` and `#endif` are only there for an app with that part.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
{
  for file in box.vert box.frag box.metal space.vert swarm.vert space.frag space.metal effect.vert effect.frag effect.metal look.vert look.frag look.metal behind.vert behind.frag behind.metal; do
    # A platform uses only its own.
    echo "__attribute__((unused)) static const char $(echo $file | tr a-z. A-Z_)[] ="
    sed 's://.*::; s/^ *//; s/ *$//; /^$/d' "$here/$file" | sed -e 's/["\\]/\\&/g' -e '/^#ifdef/b' -e '/^#endif/b' -e 's/.*/    "&\\n"/'
    echo "    ;"
  done
} > "$1/shaders.h"
