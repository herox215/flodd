// Tests the ready-made first picture with an app that is only a list of commands: node platform/first/picture_test.mjs
import assert from "node:assert"
import { firstPicture } from "./picture.mjs"

const font = [1000, 930, 243, 1000, 930, 243] // of Work Sans: an em, and how far it reaches up and down
const made = draw => {
  let size
  return firstPicture((_, w, h) => { size = [w, h]; return { resize(w, h) { size = [w, h] }, shade() {}, commands: () => draw(...size) } }, font, "", false)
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

assert.equal(made((w, h) => [page(w, h), `T 16 40 20 0 0 0 255 2 0 ${w} wide`]), "")
console.log("ok   a page that differs in every window has none")
