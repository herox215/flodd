// Tests the ready-made first picture with an app that is only a list of commands: node platform/first/picture_test.mjs
import assert from "node:assert"
import { AROUND } from "../web/numbers.js"
import { firstPicture } from "./picture.mjs"
import { ground } from "./still.mjs"

const font = [1000, 930, 243, 1000, 930, 243] // of Work Sans: an em, and how far it reaches up and down
const made = (draw, colors) => {
  let size, under = 0
  const app = { resize(w, h) { size = [w, h]; under = 0 }, system(look = 0) { under = look }, commands: () => draw(...size, under), key: name => `${name.length}`, still: (from, to, box, across, down) => new Float32Array(across * down * 4).map((_, i) => from ? colors(i >> 2, across, down)[i & 3] : 0) }
  return firstPicture((_, w, h) => { size = [w, h]; return app }, font, "", false, ["a&b.jpg"])
}
const page = (w, h) => `F 0 0 ${w} ${h} 255 255 255 255 0 0 0 0 0 0`

const wide = (w, corner) => `I 16 70 ${w - 32} 9 9 9 255 ${(w - 32) * 64} M 0 0L ${(w - 32) * 64} 0L ${corner} 64Z`
const rest = ["T 16 40 20 0 0 0 255 2 0 Sales", "I 16 20 24 9 9 9 255 24 M1 1L2 2Z", "I 0 90 100 9 9 9 255 6400 M 3 3L 4 4Z"]

const chart = made((w, h) => [page(w, h), ...rest, wide(w, 0)])
assert.ok(chart.includes("clip-path:polygon(16px 70px,calc(-16px + 100cqw) 70px,16px 71px,16px 70px)"))
assert.ok(chart.includes("Sales") && chart.includes("M1 1L2 2Z") && chart.includes("M 3 3L 4 4Z"))
console.log("ok   a drawing as wide as the window follows it, and what is always the same stays a shape")

const dressed = made((w, h) => [page(w, h), ...rest, `L 16 90 ${w - 32} 80 border-radius:4px 0px;background:linear-gradient(90deg,<1,2,3,255> 0%,<255,0,0,128> 100%)`])
assert.ok(dressed.includes(`width:calc(-32px + 100cqw);height:80px;border-radius:4px 0px;background:linear-gradient(90deg,#010203 0%,#ff000080 100%)"></i>`))
console.log("ok   a look is CSS")

const odd = made((w, h) => [page(w, h), ...rest, wide(w, `${Math.round(Math.sin(w * w) * 5000)} 0L 0 `.repeat(60))])
assert.ok(odd.includes("Sales") && odd.includes("M1 1L2 2Z") && !odd.includes("polygon"))
console.log("ok   a drawing that would need a picture for each width leaves the rest")

// An ornament with thousands of corners, all of which follow the width of the window.
const began = performance.now(), ornate = made((w, h) => [page(w, h), ...rest, wide(w, Array.from({ length: 4000 }, (_, i) => `${(w - 32) * 64 * (i % 50) / 50} ${i}L`).join(" ") + " 0")])
assert.ok(ornate.includes("Sales") && ornate.includes("M1 1L2 2Z") && !ornate.includes("polygon"))
assert.ok(performance.now() - began < 10000, "it takes far too long")
console.log("ok   a drawing with thousands of corners is left out soon")

assert.equal(made((w, h) => [page(w, h), `T 16 40 20 0 0 0 255 2 0 ${w} wide`]), "")
console.log("ok   a page that differs in every window has none")

// A photo in the first window, one far below it, and a shader that reads it.
const photo = made((w, h) => [page(w, h), ...rest, `P 16 90 ${w - 32} 200 7 12 255 0`, `P 16 900 ${w - 32} 200 7 12 255 0`])
assert.ok(photo.includes(`<img data-for="a&amp;b.jpg" src="picture:a&amp;b.jpg" alt="" style="left:16px;top:90px;width:calc(-32px + 100cqw);height:200px;border-radius:12px;object-fit:cover">`))
assert.ok(photo.match(/<img/g).length === photo.match(/@container/g).length && photo.includes("#first img:not(.in)") && !chart.includes("img"))
console.log("ok   a photo is there as a file that fades in, unless it begins below most windows")

const effect = colors => made((w, h) => [page(w, h), ...rest, `S 16 90 ${w - 32} 200 5 77 12 7`], colors)
const flat = effect(() => [0.2, 0.4, 0.6, 1])
assert.ok(flat.includes(`<i data-for="a&amp;b.jpg" style="left:16px;top:90px;width:calc(-32px + 100cqw);height:200px;border-radius:12px;background:#336699"></i>`) && !flat.includes("still:"))
const halves = effect((i, across) => i % across < across / 2 ? [1, 0, 0, 1] : [0, 0, 1, 1]), [, still] = halves.match(/#first \.s0 { background: url\((still:\d+x\d+:[0-9a-f]+)\) 0 0 \/ 100% 100% }/)
assert.ok(halves.includes(`<i data-for="a&amp;b.jpg" class=s0 style=`) && still.length < 600 && still.includes(":f00f") && still.endsWith("00ff"))
assert.ok(!effect(() => [0, 0, 0, 0]).includes("data-for"))
console.log("ok   a shader stands there as one colour or a few, and not at all when nobody would see it")

// A page as high as the window up to 1000 pixels, with a line that hangs from its lower edge, and one of a size that follows the width far below.
const tower = made((w, h) => { const low = Math.min(h, 1000); return [page(w, h), ...rest, `F 0 0 ${w} ${low} 1 2 3 255 0 0 0 0 0 0`, `T 16 ${low - 20} 20 0 0 0 255 0 0 Start`, ...h > 1240 && w > 820 && w < 1080 ? [`T 16 1300 ${w / 10} 0 0 0 255 0 0 Far`] : []] })
const windows = [...tower.matchAll(/width >= (\d+)px\) and \(width (<=?) (\d+)px\) and \(height >= (\d+)px\) and \(height < (\d+)px/g)].map(([, a, until, b, low, high]) => ({ a: +a, b: until === "<" ? b - 1 : +b, low: +low, high: +high }))
const at = (w, h) => windows.filter(p => w >= p.a && w <= p.b && h >= p.low && h < p.high).length
for (const [w, h] of [[390, 700], [820, 1106], [900, 800], [1024, 700], [1280, 580], [1280, 800], [1280, 999], [1280, 1000], [1920, 1080], [2560, 1300]]) assert.equal(at(w, h), 1, `${w}x${h}: ${at(w, h)} pictures`)
assert.equal(at(1000, 1300), 0)
assert.ok(windows.length === 5 && tower.match(/top:calc\(-37px \+ 100cqh\)/g).length === 1 && tower.includes("top:963px"))
console.log("ok   where one rule ends, a lower window has a picture of its own")

// Bits as in app.mjs: 4 for a dark system, 8 for one without movement, 16 for one with more contrast.
const other = look => made((w, h, under) => [page(w, h), ...rest, ...under === look ? ["T 16 80 20 0 0 0 255 2 0 Else"] : []])
for (const [look, query] of [[4, "prefers-color-scheme: dark"], [8, "prefers-reduced-motion: reduce"], [16, "prefers-contrast: more"]]) assert.match(other(look), new RegExp(`matchMedia\\("\\(${query}`))
assert.ok(!chart.includes("matchMedia") && !made((w, h, under) => [page(w, h), ...rest, `F 0 0 9 9 ${under} 2 3 255 0 0 0 0 0 0`]).includes("matchMedia"))
console.log("ok   it stays away from a system in which the app shows something else, and not for other colours")

// Pages of one app with colours of their own. `paint` answers red, green and blue at a height of the window from 0 to 1.
const colored = paint => {
  let under = 0
  return ground({ system(look = 0) { under = look }, still: (from, to, [x, , w], across, down) => new Float32Array(across * down * 4).map((_, i) => [...x === 0 || x + w === 390 ? paint(under === AROUND.dark, (i >> 2) / (down - 1)) : [1, 0, 0], 1][i & 3]) }, 390, 800)
}
const start = (dark, y) => y < 0.1 ? [0, 0, 1] : dark ? [0.0667, 0.0667, 0.0667] : [1, 1, 1], about = () => [0, 0.2, 0.4]
assert.deepEqual([start, about].map(colored), ["light-dark(#ffffff,#111111)", "#003366"])
// Every spot of a gradient has another colour.
assert.equal(colored((_, y) => [y * 0.4, 0, 0]), "#330000")
console.log("ok   each page has the colour of its own at the sides, by day and in the dark, and of a gradient the mean")
