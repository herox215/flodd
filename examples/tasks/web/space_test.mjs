// Compares the space of the built example as the graphics chip draws it with that of the core, and catches blocks in it.
//   examples/tasks/web/build.sh space && NODE_PATH=$(npm root -g) node examples/tasks/web/space_test.mjs [PICTURE.png]
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname } from "node:path"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const KINDS = { ".html": "text/html", ".wasm": "application/wasm", ".fonts": "application/octet-stream" }
const root = new URL("../../../out/space/", import.meta.url)
const server = createServer(async (req, res) => {
  const path = req.url === "/" ? "index.html" : req.url.slice(1)
  try {
    const file = await readFile(new URL(path, root))
    res.writeHead(200, { "Content-Type": KINDS[extname(path)] }).end(file)
  } catch { res.writeHead(404).end() }
})
await new Promise(done => server.listen(0, "127.0.0.1", done))
const browser = await chromium.launch({ channel: "chromium", args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] })

// The clock of the page stands still until the test moves it, and the chip played by the processor counts as a real one.
const open = async how => {
  const page = await browser.newPage({ viewport: { width: 700, height: 560 } })
  page.on("pageerror", err => { throw err })
  await page.addInitScript(() => {
    window.clock = 0
    const ask = requestAnimationFrame.bind(window), get = WebGL2RenderingContext.prototype.getParameter
    performance.now = () => window.clock
    Object.defineProperty(AnimationTimeline.prototype, "currentTime", { get: () => window.clock })
    window.requestAnimationFrame = next => ask(() => next(window.clock))
    WebGL2RenderingContext.prototype.getParameter = function (name) {
      window.chip = this
      return name === 0x9246 || name === this.RENDERER ? "a chip" : get.call(this, name)
    }
  })
  await page.goto(`http://127.0.0.1:${server.address().port}/${how}`)
  await page.waitForFunction(() => window.flodd && document.querySelectorAll("canvas").length === 1 && !document.getElementById("first"))
  await go(page, 1500)
  return page
}
const go = async (page, to) => {
  for (let at = await page.evaluate(() => window.clock); at < to; at += 100) {
    await page.evaluate(at => new Promise(done => { window.clock = at; requestAnimationFrame(() => requestAnimationFrame(done)) }), at + 100)
  }
}
const button = (page, name) => page.locator(".flodd-reader").getByRole("button", { name, exact: true })
const press = async (page, name) => { const b = await button(page, name).boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await go(page, await page.evaluate(() => window.clock) + 600) }
// How many pixels differ by more than 2.
const apart = (page, a, b) => page.evaluate(async files => {
  const [a, b] = await Promise.all(files.map(async file => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${file}`)).blob()), paint = new OffscreenCanvas(image.width, image.height).getContext("2d")
    paint.drawImage(image, 0, 0)
    return paint.getImageData(0, 0, image.width, image.height).data
  }))
  let off = 0
  for (let i = 0; i < a.length; i += 4) off += Math.max(...[0, 1, 2].map(c => Math.abs(a[i + c] - b[i + c]))) > 2
  return off
}, [a.toString("base64"), b.toString("base64")])

try {
  const [core, chip] = await Promise.all([open("#cpu"), open("")])
  assert.ok(!await core.evaluate(() => window.chip) && await chip.evaluate(() => window.chip.getError() === 0))
  for (const page of [core, chip]) { await press(page, "Pause"); await page.mouse.move(1, 1); await go(page, 2600) }
  const [a, b] = [await core.screenshot(), await chip.screenshot(process.argv[2] ? { path: process.argv[2] } : {})]
  const off = await apart(core, a, b)
  assert.ok(off < 700 * 560 / 500, `${off} pixels differ between the chip and the core`)
  // While nothing moves, nothing is drawn.
  assert.equal(await chip.evaluate(() => new Promise(done => {
    let drawn = 0
    const draw = window.chip.drawElementsInstanced
    window.chip.drawElementsInstanced = function (...all) { drawn++; return draw.apply(this, all) }
    setTimeout(() => done(drawn), 300)
  })), 0)

  // The parts have names, and a tap and a screen reader reach them.
  const blocks = chip.locator(".flodd-reader").getByRole("button", { name: /^(Block|Ball) \d+$/ })
  assert.ok(await blocks.count() > 20)
  await button(chip, "Block 21").evaluate(el => el.click())
  await go(chip, 3400)
  await chip.locator(".flodd-reader").getByText("1 of 36").waitFor({ state: "attached" })
  assert.equal(await button(chip, "Block 21").count(), 0)

  // A chip that the system took away and gave back draws the same again.
  const before = await chip.screenshot()
  await chip.evaluate(async () => {
    const all = window.chip.getExtension("WEBGL_lose_context")
    all.loseContext()
    await new Promise(done => setTimeout(done, 100))
    all.restoreContext()
    await new Promise(done => setTimeout(done, 300))
  })
  assert.equal(await apart(chip, before, await chip.screenshot()), 0)
  console.log(`ok, ${off} of ${700 * 560} pixels differ between the chip and the core`)
} finally {
  await browser.close()
  server.close()
}
