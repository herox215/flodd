#!/bin/sh
# Puts the state of main on GitHub as one new commit: sh tools/github.sh "What changed".
# GitHub has a history of its own, so never push main there. The remote is called github, and nothing is forced.
set -eu
[ $# = 1 ] || { echo 'usage: sh tools/github.sh "What changed"' >&2; exit 2; }
name=herox215 mail=13039128+herox215@users.noreply.github.com
export GIT_AUTHOR_NAME=$name GIT_AUTHOR_EMAIL=$mail GIT_COMMITTER_NAME=$name GIT_COMMITTER_EMAIL=$mail
parent=
if [ -n "$(git ls-remote github refs/heads/main)" ]; then
    git fetch -q github main
    parent=$(git rev-parse FETCH_HEAD)
    [ "$(git rev-parse "$parent^{tree}")" != "$(git rev-parse 'main^{tree}')" ] || { echo "GitHub already has this state."; exit 0; }
fi
commit=$(git commit-tree --no-gpg-sign 'main^{tree}' ${parent:+-p "$parent"} -m "$1")
git push github "$commit:refs/heads/main"
