// Compares a picture with half see-through pixels as a release has it with its file, in full size and halved. They must be the same in each pixel.
//   examples/tasks/web/build.sh && NODE_PATH=$(npm root -g) node examples/tasks/web/pictures_test.mjs
import assert from "node:assert/strict"
import { readdir, readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const top = new URL("../../../", import.meta.url)
const packed = (await readdir(new URL("out/tasks/", top))).find(name => /^drop\..*\.webp$/.test(name))
assert(packed, "the release has drop.png as a WebP")
const files = { "/old": "assets/drop.png", "/new": `out/tasks/${packed}`, "/decoder.js": "examples/tasks/web/decoder.js" }
const server = createServer(async (req, res) => {
  const path = files[req.url]
  res.writeHead(200, { "Content-Type": req.url.endsWith(".js") ? "text/javascript" : "text/html" }).end(path ? await readFile(new URL(path, top)) : "")
})
await new Promise(done => server.listen(0, "127.0.0.1", done))
const browser = await chromium.launch({ channel: "chromium" })
try {
  const page = await browser.newPage()
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  for (const side of [256, 128, 64]) {
    const off = await page.evaluate(async side => {
      const decode = (await import("/decoder.js")).decoder()
      const [a, b] = await Promise.all(["/old", "/new"].map(async at => decode(new Uint8Array(await (await fetch(at)).arrayBuffer()), side, side)))
      return a.length === side * side * 4 && b.length === a.length ? a.reduce((sum, v, i) => sum + (v !== b[i]), 0) : -1
    }, side)
    assert.equal(off, 0, `${side} pixels wide`)
  }
  console.log("pictures: a release shows the same pixels")
} finally {
  await browser.close()
  server.close()
}
