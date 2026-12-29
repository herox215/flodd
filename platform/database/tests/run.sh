#!/bin/sh
# Tests the SQLite host in C. Needs clang, or CC=gcc, and SQLite's header (on Linux libsqlite3-dev), or SQLITE=folder with sqlite3.c.
set -eu
cd "$(dirname "$0")/../../.."
out=out/database
mkdir -p $out
rm -f $out/test.db*
here=platform/database
${CC:-clang} -std=gnu17 -Wall -Wextra -Werror -g -fsanitize=address,undefined -pthread ${SQLITE:+-I"$SQLITE"} \
  $here/tests/database.c $here/database.c $here/worker.c -lsqlite3 -o $out/test
$out/test $out/test.db
