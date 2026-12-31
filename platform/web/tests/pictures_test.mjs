// Compares a picture with half see-through pixels as a release has it with its file, in full size and halved. They must be the same in each pixel.
// Then the website gets each of its pictures only when it asks for the second time, and must show the same as one that gets them at once.
//   platform/web/build.sh && NODE_PATH=$(npm root -g) node platform/web/tests/pictures_test.mjs
import assert from "node:assert/strict"
import { readdir, readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { pagesOf } from "./chip_pages.mjs"
const { chromium } = createRequire(import.meta.url)("playwright")

const top = new URL("../../../", import.meta.url)
const packed = (await readdir(new URL("out/tasks/", top))).find(name => /^drop\..*\.webp$/.test(name))
assert(packed, "the release has drop.png as a WebP")
const files = { "/old": "assets/drop.png", "/new": `out/tasks/${packed}`, "/decoder.js": "platform/web/decoder.js" }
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

const { open, close } = await pagesOf("tasks")
try {
  const shown = async bad => {
    const page = await open("#cpu", 0), asked = {}
    await page.route(/\/(drop|valley)\.[^/]+$/, route => {
      const name = route.request().url().split("/").at(-1)
      asked[name] = (asked[name] ?? 0) + 1
      return !bad || asked[name] > 1 ? route.continue() : bad === "404" ? route.fulfill({ status: 404 }) : route.abort()
    })
    await page.goto(new URL("#pictures", page.url()).href)
    await page.waitForTimeout(bad ? 3000 : 1500) // it asks again after a second
    return { asked: Object.values(asked), image: (await page.screenshot({ clip: { x: 0, y: 125, width: 700, height: 210 } })).toString("base64") }
  }
  const [good, ...bad] = await Promise.all([shown(), shown("404"), shown("no line")])
  assert.deepEqual(good.asked, [1, 1], "each picture is asked for once")
  for (const { asked, image } of bad) {
    assert.deepEqual(asked, [2, 2], "a picture that did not come is asked for again, and only once if it comes then")
    assert(image === good.image, "a picture that came later is shown")
  }
  console.log("pictures: one that does not come is asked for again")
} finally {
  await close()
}
