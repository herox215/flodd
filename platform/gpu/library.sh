#!/bin/sh
# Compiles the shaders of an app while it is built. Otherwise Metal does it when the app starts for the first time, which takes most of a second.
#   platform/gpu/library.sh SDK TARGET FOLDER WORD...    writes shaders.metallib into FOLDER; -DSPACE and so on among the words name the parts of the app
# This needs Metal's own toolchain, which Xcode has only when somebody loads it. Without it this writes nothing and says so, and the app compiles
# its shaders itself, as on a Mac without Xcode.
set -eu
here=$(cd "$(dirname "$0")" && pwd); sdk=$1; target=$2; made=$3; shift 3
if ! xcrun --sdk "$sdk" metal --version >/dev/null 2>&1; then
  # The path is only there when xcode.sh had to find it.
  echo "Shaders: the app compiles them when it first starts. The build does it, for a faster first start, after: ${DEVELOPER_DIR:+DEVELOPER_DIR=$DEVELOPER_DIR }xcodebuild -downloadComponent MetalToolchain"
  exit
fi
parts=; files=box
for word in "$@"; do case $word in
  -DSPACE) parts="$parts $word"; files="$files space" ;;
  -DLOOKS) parts="$parts $word"; files="$files look" ;;
  -DBEHIND) parts="$parts $word"; files="$files behind" ;;
  -DSKY|-DMIRRORS|-DLAMPS|-DBLOOM) parts="$parts $word -DLIT" ;; # as in shaders.sh
  -D[A-Z]*) parts="$parts $word" ;;
esac; done
ready=
for file in $files; do
  # shellcheck disable=SC2086 # several words
  xcrun --sdk "$sdk" metal -target "$target" $parts -c "$here/$file.metal" -o "$made/$file.air"; ready="$ready $made/$file.air"
done
# shellcheck disable=SC2086
xcrun --sdk "$sdk" metallib $ready -o "$made/shaders.metallib"
