#!/bin/sh
# Makes a workspace in out/glass in which examples/fox has glass, a mixed layer and one with an effect in it over its meadow, for run.sh and
# glass_test.mjs: no example has pictures on solids below glass, and both use the same textures of the chip. A browser is not done with the shader of
# the effect when it draws that layer for the first time, which is with the button "Pause".
set -eu
cd "$(dirname "$0")/../../.."
to=out/glass
rm -rf $to/packages $to/examples
mkdir -p $to/examples
cp -R packages platform tools assets flodd workspace.blood package.lock $to/
cp -R examples/fox examples/tasks $to/examples/
app=$to/examples/fox/app.blood
awk '{ print } /^        meadow\(s, mut ui\)$/ {
  print "        ui.stack(flodd.Style { w: .Fill, h: .Fill, main: .Center, cross: .Center }) { mut ui =>"
  print "            ui.row(flodd.Style { gap: 20.0 }) { mut ui =>"
  print "                ui.box(flodd.Style { w: .Px(120.0), h: .Px(120.0), bg: flodd.Color.hex(0xffffff).alpha(70) })"
  print "                ui.look(flodd.Look { }.frosted(8.0))"
  print "                ui.blend(.Multiply, flodd.Style { w: .Px(120.0), h: .Px(120.0) }) { mut ui => ui.box(flodd.Style { w: .Fill, h: .Fill, bg: flodd.Color.hex(0xf2b32f) }) }"
  print "                if s.paused { ui.blend(.ColorBurn, flodd.Style { w: .Px(120.0), h: .Px(120.0) }) { mut ui => ui.effect(GLOW, [0.0, 0.5, 0.5, 0.42], flodd.Style { w: .Fill, h: .Fill }) { mut _ui => () } } }"
  print "            }"
  print "        }"
}' examples/fox/app.blood > $app
sed 's/^namespace effects/namespace fox/' examples/effects/glow.blood > $to/examples/fox/glow.blood
sed 's/flodd.Parts { space: true,/flodd.Parts { space: true, effects: true, looks: true, groups: true, behind: true, turn: true,/' examples/fox/embed.blood > $to/examples/fox/embed.blood
grep -q frosted $app && grep -q GLOW $app && grep -q "behind: true" $to/examples/fox/embed.blood
