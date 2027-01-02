// Opens the built website of an example twice, once with pixels of the core and once with a graphics chip that the processor plays, and
// compares what they show. space_test.mjs, fox_test.mjs and effect_test.mjs use it.
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname } from "node:path"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const KINDS = { ".html": "text/html", ".wasm": "application/wasm", ".fonts": "application/octet-stream", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml" }

// `app` is the name of the example.
export const pagesOf = async app => {
  const root = new URL(`../../../out/${app}/`, import.meta.url)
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
  // With `real`, the clock runs, the core takes long for each frame, and the driver needs so many ms for the shaders.
  const open = async (how, real) => {
    const page = await browser.newPage({ viewport: { width: 700, height: 560 } })
    page.on("pageerror", err => { throw err })
    await page.addInitScript(real => {
      // A page that moves from its first frame on may never be idle.
      window.requestIdleCallback = (run, { timeout } = {}) => { if (timeout) setTimeout(run, timeout) }
      const context = HTMLCanvasElement.prototype.getContext
      if (location.hash === "#lost") { // a browser that has no chip left and hands out a lost one
        HTMLCanvasElement.prototype.getContext = function (...all) {
          const got = context.apply(this, all)
          if (all[0] === "webgl2") got.getExtension("WEBGL_lose_context").loseContext()
          return got
        }
      }
      if (location.hash === "#texture") { // a canvas without samples, so that a space needs a texture
        HTMLCanvasElement.prototype.getContext = function (kind, how) { return context.call(this, kind, { ...how, antialias: false }) }
      }
      if (location.hash === "#android") Object.defineProperty(Navigator.prototype, "userAgent", { get: () => "Mozilla/5.0 (Linux; Android 16)" })
      // A chip that says that each picture takes it 30 ms, and one that does not say how long it takes, as in Safari on a phone.
      const slow = location.hash === "#slow"
      if (slow || location.hash === "#untold") {
        const gl = WebGL2RenderingContext.prototype, { getExtension, getQueryParameter, texStorage2D } = gl
        gl.getExtension = function (name) { return name === "EXT_disjoint_timer_query_webgl2" ? slow ? {} : null : getExtension.call(this, name) }
        gl.getQueryParameter = function (query, name) { return name === this.QUERY_RESULT ? 30e6 : true }
        gl.beginQuery = gl.endQuery = () => {}
        window.sizes = []
        gl.texStorage2D = function (...all) { window.sizes.push(all[3]); return texStorage2D.apply(this, all) }
      }
      const get = WebGL2RenderingContext.prototype.getParameter
      WebGL2RenderingContext.prototype.getParameter = function (name) {
        window.chip = this
        if (location.hash === "#soft") return get.call(this, name)
        return name === 0x9246 || name === this.RENDERER ? "a chip" : get.call(this, name)
      }
      if (real !== undefined) {
        let since
        const busy = () => performance.now() - (since ??= performance.now()) < real, { getProgramParameter, getSyncParameter } = WebGL2RenderingContext.prototype
        WebGL2RenderingContext.prototype.getProgramParameter = function (program, name) { return !(name === 0x91b1 && busy()) && getProgramParameter.call(this, program, name) }
        WebGL2RenderingContext.prototype.getSyncParameter = function (...all) { return !busy() && getSyncParameter.apply(this, all) }
        const put = CanvasRenderingContext2D.prototype.putImageData
        window.slow = new Set()
        CanvasRenderingContext2D.prototype.putImageData = function (...all) {
          put.apply(this, all)
          window.slow.add(document.timeline.currentTime)
          for (const from = performance.now(); performance.now() - from < 10;);
        }
        return
      }
      window.clock = 1 // the page takes 0 for a picture that was never there
      const ask = requestAnimationFrame.bind(window)
      performance.now = () => window.clock
      Object.defineProperty(AnimationTimeline.prototype, "currentTime", { get: () => window.clock })
      window.requestAnimationFrame = next => ask(() => next(window.clock += window.pace ?? 0))
    }, real)
    await page.goto(`http://127.0.0.1:${server.address().port}/${how}`)
    // The pixels of the core have a canvas of their own until the chip takes over.
    await page.waitForFunction(count => window.flodd && document.querySelectorAll("canvas").length === count && !document.getElementById("first"), how === "#soft" || how === "#lost" ? 2 : 1)
    if (real === undefined) await go(page, 1500)
    return page
  }
  // From now on the driver is not done with a program, or is again. `window.asked` counts who waits for one all the same.
  const stall = (page, on) => page.evaluate(on => {
    const gl = WebGL2RenderingContext.prototype, { getProgramParameter, getSyncParameter } = window.answers ??= { getProgramParameter: gl.getProgramParameter, getSyncParameter: gl.getSyncParameter }
    window.asked = 0
    gl.getSyncParameter = on ? () => false : getSyncParameter
    gl.getProgramParameter = on ? function (program, name) {
      if (name === this.LINK_STATUS) window.asked++
      return name !== 0x91b1 && getProgramParameter.call(this, program, name)
    } : getProgramParameter
  }, on)
  const go = async (page, to) => {
    for (let at = await page.evaluate(() => window.clock); at < to; at += 100) {
      await page.evaluate(at => new Promise(done => { window.clock = at; requestAnimationFrame(() => requestAnimationFrame(done)) }), at + 100)
    }
  }
  const button = (page, name) => page.locator(".flodd-reader").getByRole("button", { name, exact: true })
  const press = async (page, name) => { const b = await button(page, name).boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await go(page, await page.evaluate(() => window.clock) + 600) }
  // How many pixels differ by more than `slack` in a colour.
  const apart = (page, a, b, slack = 2) => page.evaluate(async ([slack, ...files]) => {
    const [a, b] = await Promise.all(files.map(async file => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${file}`)).blob()), paint = new OffscreenCanvas(image.width, image.height).getContext("2d")
      paint.drawImage(image, 0, 0)
      return paint.getImageData(0, 0, image.width, image.height).data
    }))
    let off = 0
    for (let i = 0; i < a.length; i += 4) off += Math.max(...[0, 1, 2].map(c => Math.abs(a[i + c] - b[i + c]))) > slack
    return off
  }, [slack, a.toString("base64"), b.toString("base64")])
  return { open, stall, go, button, press, apart, close: async () => { await browser.close(); server.close() } }
}
