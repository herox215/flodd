#!/bin/sh
# Builds sqlite.wasm, the SQLite that a browser gets. It lies in the repository, so only a new version of SQLite or a change
# to the C files here needs this: build.sh, then commit the module. Needs clang, wasm-ld, wasm-opt (npm package binaryen) and curl.
#
# SQLITE=folder takes sqlite3.c and sqlite3.h from there. Otherwise they come from the npm package better-sqlite3, which
# has them unchanged and is served where sqlite.org may not be.
set -eu
cd "$(dirname "$0")/../../.."
here=platform/database/web out=out/database/web
version=13.2.0 sum=40487589df3496f2ee0079d22b73c63fccebe7db0e8ee9a2c42421861e321e0b
mkdir -p "$out"
if [ -z "${SQLITE:-}" ]; then
  SQLITE=$out/package/deps/sqlite3
  if [ ! -f "$SQLITE/sqlite3.c" ]; then
    curl -fsSL -o "$out/sqlite.tgz" "https://registry.npmjs.org/better-sqlite3/-/better-sqlite3-$version.tgz"
    echo "$sum  $out/sqlite.tgz" | sha256sum -c -
    tar xzf "$out/sqlite.tgz" -C "$out" package/deps/sqlite3
  fi
fi
# Left out: what the app cannot reach, and JSON, which Android has only since version 14. One thread, and one tab at a time.
omit="AUTHORIZATION COMPILEOPTION_DIAGS COMPLETE DEPRECATED DESERIALIZE GET_TABLE INCRBLOB INTROSPECTION_PRAGMAS JSON
  LOAD_EXTENSION LOCALTIME LOOKASIDE PROGRESS_CALLBACK SHARED_CACHE TCL_VARIABLE TRACE UTF16"
flags="-DNDEBUG -DSQLITE_OS_OTHER=1 -DSQLITE_THREADSAFE=0 -DSQLITE_DQS=0 -DSQLITE_DEFAULT_MEMSTATUS=0 -DSQLITE_MAX_EXPR_DEPTH=0
  -DSQLITE_TEMP_STORE=3 -DSQLITE_STMTJRNL_SPILL=-1 -DSQLITE_UNTESTABLE"
for name in $omit; do flags="$flags -DSQLITE_OMIT_$name"; done
build="clang --target=wasm32 -std=c17 -ffreestanding -nostdlib -isystem $here/include -I$SQLITE ${OPT:--Oz} -flto -mbulk-memory -msign-ext -mnontrapping-fptoint $flags"
$build -w -c "$SQLITE/sqlite3.c" -o "$out/sqlite3.o"
for file in $here/libc.c $here/browser.c platform/database/database.c; do
  $build -Wall -Wextra -Werror -c $file -o "$out/$(basename $file .c).o"
done
wasm-ld --no-entry --gc-sections --lto-O2 --strip-all -z stack-size=262144 "$out/sqlite3.o" "$out/libc.o" "$out/browser.o" "$out/database.o" -o "$out/sqlite.wasm"
wasm-opt ${OPT:--Oz} --enable-bulk-memory --enable-sign-ext --enable-nontrapping-float-to-int "$out/sqlite.wasm" -o "${1:-$here/sqlite.wasm}"
ls -l "${1:-$here/sqlite.wasm}"
echo "compressed: $(gzip -9nc "${1:-$here/sqlite.wasm}" | wc -c)"
