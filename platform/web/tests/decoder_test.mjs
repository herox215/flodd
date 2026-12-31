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
  const text = svg => new TextEncoder().encode(svg), OF = 'xmlns="http://www.w3.org/2000/svg"'
  // Half see-through red over all of a box, and one with sizes instead of a box, whose left half is blue.
  const veil = text(`<svg ${OF} viewBox="0 0 2 1"><path fill="#f00" fill-opacity=".5" d="M0 0h2v1H0z"/></svg>`)
  const plain = text(`<svg ${OF} width="4" height="4"><rect width="2" height="4" fill="#00f"/></svg>`)
  const answers = await Promise.all([decode(turned, 8, 16), decode(stripes, 2, 1), decode(new Uint8Array([1, 2, 3]), 4, 4), decode(veil, 6, 3), decode(plain, 10, 10), decode(text("<svg"), 4, 4)])
  return answers.map(a => a && [...a])
}, code)
await browser.close()

const [photo, stripes, damaged, veil, plain, cut] = seen
assert.equal(photo.length, 8 * 16 * 4)
assert.ok(photo[0] > 200 && photo[7 * 4] > 200, "red is at the top")
assert.ok(photo[15 * 8 * 4] < 50, "and black at the bottom")
// White and clear pixels in turn, so half of the strength in every channel.
for (const v of stripes) assert.ok(Math.abs(v - 128) <= 2, `${v} is an average`)
assert.equal(damaged, null)
// Multiplied with its alpha, in every pixel.
assert.equal(veil.length, 6 * 3 * 4)
for (let i = 0; i < veil.length; i += 4) assert.ok(Math.abs(veil[i] - 128) <= 1 && veil[i + 1] === 0 && veil[i + 2] === 0 && Math.abs(veil[i + 3] - 128) <= 1, `${veil.slice(i, i + 4)}`)
// It grows with the size, and its edge falls between two pixels.
for (let x = 0; x < 10; x++) assert.deepEqual(plain.slice((50 + x) * 4, (51 + x) * 4), x < 5 ? [0, 0, 255, 255] : [0, 0, 0, 0])
assert.equal(cut, null)
console.log("ok: decoder.js")
