#!/bin/sh
# Writes shaders.h into the folder $1: the shaders as C strings.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
{
  for part in vert frag metal; do
    # A platform uses only its own.
    echo "__attribute__((unused)) static const char BOX_$(echo $part | tr a-z A-Z)[] ="
    sed 's/["\\]/\\&/g; s/.*/    "&\\n"/' "$here/box.$part"
    echo "    ;"
  done
} > "$1/shaders.h"
