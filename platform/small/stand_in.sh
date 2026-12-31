#!/bin/sh
# Writes the program that Blood calls in place of clang or wasm-ld: stand_in.sh link|wasm PROGRAM, in the folder of the workspace.
# Blood links again only when the app or this program changed, so the program names all else that counts: Flodd's tools and the heap,
# and what the caller hands in.
set -eu
tool=$(sh tools/flodd self)
# A folder can have any sign in its name.
quoted() { printf %s "$1" | sed "s/'/'\\\\''/g; 1s/^/'/; \$s/\$/'/"; }
printf '#!/bin/sh\n# %s\nexec %s tool %s %s "$@"\n' "$(cat - "$tool" platform/small/*.* | cksum)" "$(quoted "$tool")" "$1" "$(quoted "$PWD/platform/small")" > "$2"
chmod +x "$2"
