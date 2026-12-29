#!/bin/sh
# Writes shaders.h into the folder $1: the shaders as C strings.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
{
  for file in box.vert box.frag box.metal space.vert space.frag space.metal; do
    # A platform uses only its own.
    echo "__attribute__((unused)) static const char $(echo $file | tr a-z. A-Z_)[] ="
    sed 's://.*::; s/^ *//; s/ *$//; /^$/d' "$here/$file" | sed 's/["\\]/\\&/g; s/.*/    "&\\n"/'
    echo "    ;"
  done
} > "$1/shaders.h"
