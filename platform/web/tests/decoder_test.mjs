// Decodes pictures in a real browser. Needs playwright and its Chromium:
//   NODE_PATH=$(npm root -g) node platform/web/tests/decoder_test.mjs
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")
const browser = await chromium.launch()
const page = await browser.newPage()
const code = await readFile(new URL("../decoder.js", import.meta.url), "utf8")

const seen = await page.evaluate(async code => {
  const { decoder } = await import(URL.createObjectURL(new Blob([code], { type: "text/javascript" })))
  const decode = decoder()
  const file = async (w, h, type, draw) => {
    const canvas = new OffscreenCanvas(w, h)
    draw(canvas.getContext("2d"))
    return new Uint8Array(await (await canvas.convertToBlob({ type, quality: 1 })).arrayBuffer())
  }
  // Red on the left, and an EXIF block that says to turn it by a quarter to the right.
  const photo = await file(32, 16, "image/jpeg", pen => { pen.fillStyle = "#f00"; pen.fillRect(0, 0, 16, 16) })
  const turn = [0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]
  const turned = new Uint8Array([...photo.slice(0, 2), ...turn, ...photo.slice(2)])
  const stripes = await file(8, 1, "image/png", pen => { pen.fillStyle = "#fff"; for (let x = 0; x < 8; x += 2) pen.fillRect(x, 0, 1, 1) })
  const answers = await Promise.all([decode(turned, 8, 16), decode(stripes, 2, 1), decode(new Uint8Array([1, 2, 3]), 4, 4)])
  return answers.map(a => a && [...a])
}, code)
await browser.close()

const [photo, stripes, damaged] = seen
assert.equal(photo.length, 8 * 16 * 4)
assert.ok(photo[0] > 200 && photo[7 * 4] > 200, "red is at the top")
assert.ok(photo[15 * 8 * 4] < 50, "and black at the bottom")
// White and clear pixels in turn, so half of the strength in every channel.
for (const v of stripes) assert.ok(Math.abs(v - 128) <= 2, `${v} is an average`)
assert.equal(damaged, null)
console.log("ok: decoder.js")
