// Compares the looks of the built example as the graphics chip draws them with those of the core, before and after a tap turns their colours.
//   examples/tasks/web/build.sh design && NODE_PATH=$(npm root -g) node examples/tasks/web/look_test.mjs [PICTURE.png [END.png]]
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname } from "node:path"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const KINDS = { ".html": "text/html", ".wasm": "application/wasm", ".fonts": "application/octet-stream" }
const root = new URL("../../../out/design/", import.meta.url)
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
const turn = async page => { await page.mouse.click(350, 110); await go(page, await page.evaluate(() => window.clock) + 600) }
// How many pixels differ by more than 3.
const apart = (page, a, b) => page.evaluate(async files => {
  const [a, b] = await Promise.all(files.map(async file => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${file}`)).blob()), paint = new OffscreenCanvas(image.width, image.height).getContext("2d")
    paint.drawImage(image, 0, 0)
    return paint.getImageData(0, 0, image.width, image.height).data
  }))
  let off = 0
  for (let i = 0; i < a.length; i += 4) off += Math.max(...[0, 1, 2].map(c => Math.abs(a[i + c] - b[i + c]))) > 3
  return off
}, [a.toString("base64"), b.toString("base64")])

try {
  const [core, chip] = await Promise.all([open("#cpu"), open("")])
  assert.ok(!await core.evaluate(() => window.chip) && await chip.evaluate(() => window.chip.getError() === 0))
  const compare = async name => {
    const [a, b] = [await core.screenshot(), await chip.screenshot(name ? { path: name } : {})], off = await apart(core, a, b)
    assert.ok(off < 700 * 560 / 4000, `${off} pixels differ between the chip and the core`)
    return off
  }
  const off = await compare(process.argv[2])
  for (const page of [core, chip]) { await turn(page); await page.mouse.move(1, 1); await go(page, 3000) }
  await compare()
  // Glass and mixed layers are at the end of the page.
  for (const page of [core, chip]) { await page.mouse.move(350, 300); await page.mouse.wheel(0, 2000); await go(page, 4000); await page.mouse.click(100, 330); await page.mouse.move(1, 1); await go(page, 5000) }
  await compare(process.argv[3])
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
