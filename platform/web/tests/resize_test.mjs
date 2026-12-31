// Changes the size of a website in each frame, as somebody does who pulls at the window, and looks at the canvas right before the browser
// shows it: it must have been drawn, and at its new size.
//   platform/web/build.sh tasks && NODE_PATH=$(npm root -g) node platform/web/tests/resize_test.mjs [APP]
import assert from "node:assert/strict"
import { pagesOf } from "./chip_pages.mjs"

const { open, close } = await pagesOf(process.argv[2] ?? "tasks")
let failed = 0
{
  // On another screen the same window has more pixels.
  const page = await open("#cpu", 0)
  await page.addInitScript(() => {
    const { matchMedia } = window
    window.asked = []
    window.matchMedia = text => { const list = matchMedia.call(window, text); window.asked.push(list); return list }
  })
  await page.reload()
  await page.waitForTimeout(500)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 700, height: 560, deviceScaleFactor: 2, mobile: false })
  // The browser tells it of a real screen, but not of one that is only played.
  await page.evaluate(() => { for (const list of window.asked) if (list.media.includes("resolution") && !list.matches) list.dispatchEvent(new Event("change")) })
  await page.waitForTimeout(500)
  const width = await page.evaluate(() => document.getElementById("app").width)
  console.log(`a denser screen: ${width} pixels for 700`)
  if (width !== 1400) failed++
}
{
  // The pixels of the core lie exactly over the canvas, also at a fraction of a pixel, or the browser would stretch them.
  const page = await open("#cpu", 0)
  await page.addInitScript(() => { window.requestIdleCallback = () => {} }) // nobody asks the chip
  await page.goto(page.url())
  await page.waitForTimeout(1000)
  await page.evaluate(() => { document.getElementById("app").style.cssText += ";position:absolute;width:400.4px;height:300.6px;left:10.3px" })
  await page.waitForTimeout(300)
  const off = await page.evaluate(() => {
    const [own, front] = [...document.querySelectorAll("canvas")].map(c => c.getBoundingClientRect())
    return Math.max(...["x", "y", "width", "height"].map(k => Math.abs(own[k] - front[k])))
  })
  console.log(`a fraction of a pixel: ${off} apart`)
  if (off > 0.02) failed++
}
{
  // Each pixel is one of the screen, also where 100 pixels of the page are 125 or 150 of those.
  const page = await open("#cpu", 0), cdp = await page.context().newCDPSession(page), wrong = []
  for (const dense of [1.1, 1.25, 1.5, 1.75, 2.625]) for (const wide of [611, 613, 700]) {
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: wide, height: 562, deviceScaleFactor: dense, mobile: false })
    await page.waitForTimeout(100)
    const own = await page.evaluate(() => { const { width, height } = document.getElementById("app"); return `${width} ${height}` }), shown = `${Math.round(wide * dense)} ${Math.round(562 * dense)}`
    if (own !== shown) wrong.push(`${own} for ${shown} at ${dense}`)
  }
  console.log(`15 sizes at other densities, ${wrong.length} wrong`, ...wrong)
  if (wrong.length) failed++
}
for (const how of ["cpu", "chip"]) {
  const page = await open(how === "cpu" ? "#cpu" : "", 0)
  await page.waitForTimeout(1500)
  const seen = await page.evaluate(async () => {
    const seen = [], pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
    const canvas = document.getElementById("app")
    const look = () => {
      const all = [...document.querySelectorAll("canvas")].filter(c => c.width), front = all.at(-1), { width, height } = front
      pen.canvas.width = width
      pen.canvas.height = height
      pen.drawImage(front, 0, 0)
      const colors = new Set(new Uint32Array(pen.getImageData(0, 0, width, height).data.buffer))
      seen.push({ colors: colors.size, off: Math.abs(width - canvas.getBoundingClientRect().width * devicePixelRatio) })
    }
    // Comes after the observer of the app, in the same frame.
    const watch = new ResizeObserver(look)
    watch.observe(canvas)
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    seen.length = 0
    for (let n = 1; n <= 40; n++) {
      canvas.style.width = `${700 - n * 5}px`
      await new Promise(requestAnimationFrame)
    }
    await new Promise(requestAnimationFrame)
    return seen
  })
  const empty = seen.filter(s => s.colors < 2).length, off = seen.filter(s => s.off > 1).length
  console.log(`${how}: ${seen.length} sizes, ${empty} empty, ${off} at an old size`)
  if (seen.length < 30 || empty || off) failed++
}
await close()
assert.equal(failed, 0, "the canvas has the wrong size or flickers")
