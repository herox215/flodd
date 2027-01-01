#!/bin/sh
# Uses `hello` and `basket` in windows without a toolkit: clicks, keys, letters with accents, the clipboard between two programs, a dialog and another size.
#   platform/linux/tests/bare_test.sh      needs what platform/linux/bare.sh needs, and xvfb, xdotool, setxkbmap and ImageMagick
set -eu; export LC_ALL=C.UTF-8
cd "$(dirname "$0")/../../.."
if [ -z "${IN_XVFB:-}" ]; then
  for app in hello basket; do BARE=1 bash platform/linux/build.sh $app > /dev/null; done
  IN_XVFB=1 exec xvfb-run -a -s "-screen 0 1000x760x24" sh "$0"
fi
out=out/linux/bare-test; mkdir -p "$out"; apps=
trap 'kill $apps 2> /dev/null || :' EXIT
start() { "out/linux/$1/$1" 2>> "$out/log" & apps="$apps $!"; id=$(xdotool search --sync --onlyvisible --pid $! | tail -1); sleep 0.3; }
shot() { sleep 0.3; import -window root "$out/$1.png"; }
# How many pixels of a part, such as 300x40+20+100, are not the same.
differ() { convert "$out/$1.png" -crop "$3" +repage "$out/one.png"; convert "$out/$2.png" -crop "${4:-$3}" +repage "$out/two.png"; compare -metric AE "$out/one.png" "$out/two.png" null: 2>&1 | cut -d' ' -f1 || :; }
same() { [ "$(differ "$1" "$2" "$3" "${5:-}")" = 0 ] || { echo "$4" >&2; exit 1; }; }
other() { [ "$(differ "$1" "$2" "$3")" != 0 ] || { echo "$4" >&2; exit 1; }; }
: > "$out/log"
setxkbmap us

start hello
shot start
xdotool mousemove 500 400 click 1 mousemove 900 700; shot beside
xdotool mousemove 76 86 click 1 mousemove 900 700; shot click
xdotool key Tab space; shot key
all=960x720+0+0
same start beside $all "A click beside the button changed the window."
other beside click $all "A click on the button changed nothing."
other click key $all "The space bar on the button changed nothing."
xdotool key ctrl+q; sleep 0.2
if kill -0 $apps 2> /dev/null; then echo "Ctrl and Q did not close the window." >&2; exit 1; fi

start basket; upper=$id
start basket; lower=$id
xdotool windowsize "$upper" 900 370 windowsize "$lower" 900 370 windowmove "$lower" 0 380; sleep 0.3
field=600x36+24+108
type_in() { xdotool mousemove 200 126 click 1; sleep 0.1; xdotool "$@"; sleep 0.1; xdotool mousemove 700 126; }
shot empty
type_in type "Zoë, 5 €"; shot typed
other empty typed $field "Typing changed nothing."
xdotool mousemove 200 126 key ctrl+a ctrl+c; sleep 0.1
xdotool mousemove 200 506 click 1 key ctrl+v mousemove 700 506; shot pasted
xdotool mousemove 200 126 click 1 key End mousemove 700 126; shot typed
same typed pasted 500x24+30+114 "What one program copied is not what the other pasted." 500x24+30+494
# A key for an accent waits for its letter. A word that was typed without one differs only there.
xdotool mousemove 200 126 click 1 key ctrl+a key BackSpace key dead_acute key e mousemove 700 126; shot accent
xdotool mousemove 200 126 click 1 key ctrl+a; xdotool type "é"; xdotool mousemove 700 126; shot letter
same accent letter 300x24+30+114 "An accent and a letter did not become one."
xdotool mousemove 200 126 click 1 key ctrl+a; xdotool type "Cheese"; xdotool key Return; shot added
other letter added 300x40+20+160 "Enter added nothing."
xdotool mousemove 700 506 key ctrl+w; xdotool windowsize "$upper" 600 700; shot tall
xdotool mousemove 90 660 click 1; shot dialog
other tall dialog 500x200+50+20 "The dialog did not come."
xdotool key Escape; shot after
same tall after 500x200+50+20 "The dialog did not go."
if [ -s "$out/log" ]; then cat "$out/log" >&2; exit 1; fi
echo "windows without a toolkit work"
