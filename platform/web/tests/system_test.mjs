// What a page knows of the system around it: a dark look, more contrast, the size of texts, less movement and the language.
//   platform/web/build.sh native && NODE_PATH=$(npm root -g) node platform/web/tests/system_test.mjs [FOLDER for pictures]
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname } from "node:path"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const KINDS = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".fonts": "application/octet-stream" }
const OUT = new URL("../../../out/native/", import.meta.url), pictures = process.argv[2]
let slow = 0
const server = createServer(async (req, res) => {
  const name = req.url.slice(1) || "index.html"
  if (name.endsWith(".wasm")) await new Promise(done => setTimeout(done, slow))
  const file = await readFile(new URL(name, OUT)).catch(() => null)
  file ? res.writeHead(200, { "Content-Type": KINDS[extname(name)] }).end(file) : res.writeHead(404).end()
})
await new Promise(done => server.listen(0, "127.0.0.1", done))
const site = `http://127.0.0.1:${server.address().port}/`
const browser = await chromium.launch({ channel: "chromium" })

// The colour of a pixel of the page, as three numbers.
async function pixel(page, x, y) {
  const shot = await page.screenshot({ clip: { x, y, width: 1, height: 1 } })
  return page.evaluate(async bytes => {
    const at = new OffscreenCanvas(1, 1).getContext("2d")
    at.drawImage(await createImageBitmap(new Blob([new Uint8Array(bytes)])), 0, 0)
    return [...at.getImageData(0, 0, 1, 1).data].slice(0, 3)
  }, [...shot])
}
const light = ([r, g, b]) => (r + g + b) / 3
const ready = page => page.waitForSelector(".flodd-reader button", { state: "attached" })
const context = options => browser.newContext({ viewport: { width: 900, height: 600 }, ...options })

const tests = {
  async "the look follows the system, also while the app runs"() {
    const page = await (await context({ colorScheme: "dark" })).newPage()
    await page.goto(site)
    await ready(page)
    await page.waitForTimeout(300)
    if (pictures) await page.screenshot({ path: `${pictures}/dark.png` })
    assert.ok(light(await pixel(page, 890, 590)) < 60)
    await page.emulateMedia({ colorScheme: "light" })
    await page.waitForTimeout(300)
    if (pictures) await page.screenshot({ path: `${pictures}/light.png` })
    assert.ok(light(await pixel(page, 890, 590)) > 200)
  },
  async "whoever asks for more contrast gets it, also while the app runs"() {
    const page = await (await context({ colorScheme: "dark" })).newPage()
    await page.goto(site)
    await ready(page)
    await page.waitForTimeout(300)
    assert.ok(light(await pixel(page, 890, 590)) > 5)
    for (const wish of [{ contrast: "more" }, { contrast: "no-preference", forcedColors: "active" }]) {
      await page.emulateMedia({ colorScheme: "dark", ...wish })
      await page.waitForTimeout(300)
      if (pictures) await page.screenshot({ path: `${pictures}/contrast.png` })
      assert.ok(light(await pixel(page, 890, 590)) < 5, JSON.stringify(wish))
      await page.emulateMedia({ colorScheme: "dark", contrast: "no-preference", forcedColors: "none" })
      await page.waitForTimeout(300)
      assert.ok(light(await pixel(page, 890, 590)) > 5)
    }
  },
  async "the ready-made first picture is dark in a dark system"() {
    slow = 1500
    for (const [colorScheme, fits] of [["dark", v => v < 60], ["light", v => v > 200]]) {
      const page = await (await context({ colorScheme })).newPage()
      await page.goto(site, { waitUntil: "commit" })
      await page.waitForSelector("#first p", { state: "attached" })
      await page.waitForTimeout(200)
      assert.equal(await page.evaluate(() => typeof window.flodd), "undefined")
      assert.ok(fits(light(await pixel(page, 890, 590))), colorScheme)
    }
    slow = 0
  },
  async "texts are as large as the browser wants them"() {
    const heights = []
    for (const size of [16, 24]) {
      const page = await (await context()).newPage()
      await page.addInitScript(size => document.addEventListener("readystatechange", () => { document.documentElement.style.fontSize = `${size}px` }), size)
      await page.goto(site)
      await ready(page)
      heights.push(await page.locator(".flodd-reader button", { hasText: "Ada" }).first().evaluate(b => b.getBoundingClientRect().height))
    }
    assert.ok(heights[1] > heights[0] * 1.15, `${heights}`)
  },
  async "without movement a screen is there at once"() {
    const page = await (await context({ reducedMotion: "reduce" })).newPage()
    await page.goto(site)
    await ready(page)
    await page.locator(".flodd-reader button", { hasText: "Grace" }).first().click()
    const frames = await page.evaluate(() => new Promise(done => { let n = 0; const next = () => ++n === 3 ? done(document.querySelector(".flodd-reader").textContent) : requestAnimationFrame(next); next() }))
    assert.match(frames, /From Grace/)
  },
}
let failed = 0
for (const [name, test] of Object.entries(tests)) {
  try { await test(); console.log("ok  ", name) } catch (err) { failed++; console.log("FAIL", name, "\n", err.message) }
}
await browser.close()
server.close()
process.exit(failed ? 1 : 0)
