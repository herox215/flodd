#!/usr/bin/env bash
# Changes the code of a running app in a terminal. Needs blood and tmux: platform/dev/program_test.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
screen=flodd-program-test
# A copy, so that a test that fails leaves no change behind.
app=examples/reloaded; file=$app/hello.blood
cp -r examples/hello $app
trap 'tmux kill-session -t $screen 2>/dev/null || true; rm -r $app' EXIT
sed -i.old 's/namespace hello/namespace reloaded/; s/name: "hello"/name: "reloaded"/' $app/*.blood; rm $app/*.old
source=$(cat $file)

shows() { # every text, within a minute
  for _ in $(seq 600); do
    seen=$(tmux capture-pane -p -t $screen); missing=
    for text in "$@"; do case $seen in *"$text"*) ;; *) missing=$text ;; esac; done
    if [ -z "$missing" ]; then return; fi
    sleep 0.1
  done
  printf 'never saw "%s", but:\n%s\n' "$missing" "$seen" >&2; exit 1
}

# The first build fails, and `flodd use` says why. The command itself must be there before: nothing in a broken workspace is built.
./flodd --help > /dev/null
printf '%s\nfn broken( {' "$source" > $file
tmux new-session -d -s $screen -x 90 -y 24 "tools/flodd dev reloaded --terminal; sleep 60"
until [ -f out/dev/reloaded-terminal/session.json ]; do sleep 0.1; done
says=$(timeout 30 ./flodd use reloaded --on terminal 2>&1) || true
case $says in *"does not run yet"*"hello.blood:"*) ;; *) printf 'flodd use did not say why nothing runs, but:\n%s\n' "$says" >&2; exit 1 ;; esac
echo "$source" > $file
# Blood runs while there is no app to see.
shows "Building"
shows "Count: 0" "Add one"
tmux send-keys -t $screen Tab Enter
shows "Count: 1"
echo "${source//Add one/Add more}" > $file
shows "Count: 1" "Add more"
printf '%s\nfn broken( {' "$source" > $file
shows "Count: 1" "hello.blood:" "fn broken( {"
echo "$source" > $file
shows "Count: 1" "Add one"
case $(tmux capture-pane -p -t $screen) in *broken*) echo "the error stayed" >&2; exit 1 ;; esac
echo ok
