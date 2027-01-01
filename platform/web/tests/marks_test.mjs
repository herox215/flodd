// What the browser marks by itself, with its search, a mouse or a finger that rests, lies on the letters of the picture:
//   platform/web/build.sh walks && NODE_PATH=$(npm root -g) node platform/web/tests/marks_test.mjs
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const root = new URL("../../../", import.meta.url)
const server = spawn("./flodd", ["serve", "out/walks", "0"], { cwd: root, stdio: ["ignore", "pipe", "inherit"] })
const site = await new Promise((done, fail) => {
  let said = ""
  server.stdout.on("data", part => { const at = /http:\S+\//.exec(said += part); if (at) done(at[0]) })
  server.on("exit", () => fail(new Error("flodd serve ended: " + said)))
})
const browser = await chromium.launch()

async function open(options) {
  const context = await browser.newContext({ viewport: { width: 420, height: 500 }, permissions: ["clipboard-read", "clipboard-write"], ...options }), page = await context.newPage()
  page.on("pageerror", err => { throw err })
  // A test tool gets the texts in one piece.
  await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { value: false }))
  await page.goto(site)
  const lead = page.locator(".flodd-reader .words", { hasText: "Two short walks for an afternoon." })
  await page.waitForFunction(() => [...document.fonts].some(f => /^flodd/.test(f.family) && f.status === "loaded"))
  await page.waitForTimeout(300)
  return { page, lead, selected: () => page.evaluate(() => getSelection().toString()), scrolled: () => page.evaluate(() => document.querySelector(".flodd-reader .scrolls").scrollTop) }
}

const tests = {
  async "the letters of the browser lie on those of the picture"() {
    const { page } = await open({ deviceScaleFactor: 2, viewport: { width: 420, height: 900 } })
    const picture = await page.screenshot()
    await page.addStyleTag({ content: "canvas { visibility: hidden } html, body { background: #fff !important } .flodd-reader .lines, .flodd-reader .lines * { color: #000 !important }" })
    const texts = await page.screenshot()
    const off = await page.evaluate(async shots => {
      const [a, b] = await Promise.all(shots.map(async shot => {
        const image = await createImageBitmap(await (await fetch("data:image/png;base64," + shot)).blob())
        const pen = new OffscreenCanvas(image.width, image.height).getContext("2d")
        pen.drawImage(image, 0, 0)
        return pen
      }))
      // The edges of what is written in a box.
      const ink = (pen, { x, y, width, height }) => {
        const w = Math.ceil(width * 2) + 8, { data } = pen.getImageData(x * 2 - 4, y * 2, w, height * 2)
        const edges = [Infinity, Infinity, 0, 0]
        for (let i = 0; i < data.length; i += 4) {
          if ([0, 1, 2].every(c => Math.abs(data[i + c] - data[c]) < 90)) continue
          const px = i / 4 % w, py = Math.floor(i / 4 / w)
          edges.splice(0, 4, Math.min(edges[0], px), Math.min(edges[1], py), Math.max(edges[2], px), Math.max(edges[3], py))
        }
        return edges
      }
      return [...document.querySelectorAll(".flodd-reader .lines > span:not(.gap)")].flatMap(span => {
        const box = span.getBoundingClientRect()
        if (!box.width || box.bottom > innerHeight) return []
        const [one, two] = [ink(a, box), ink(b, box)]
        return [{ text: span.textContent, off: Math.max(...one.map((v, i) => Math.abs(v - two[i]))) }]
      })
    }, [picture, texts].map(png => png.toString("base64")))
    assert.ok(off.length > 5, JSON.stringify(off))
    assert.deepEqual(off.filter(o => !(o.off <= 2)), [])
  },
  async "a mouse selects texts, Ctrl and C copies them, and a click takes that away"() {
    const { page, lead, selected, scrolled } = await open()
    // A control takes the mouse for itself.
    const link = await page.locator(".flodd-reader a").first().boundingBox()
    await page.mouse.move(link.x + 20, link.y + 20)
    await page.mouse.down()
    await page.mouse.move(link.x + 300, link.y + 20, { steps: 4 })
    await page.mouse.up()
    assert.equal(await selected(), "")
    const from = await lead.boundingBox(), way = page.locator(".flodd-reader .words", { hasText: "The train stops" })
    await page.mouse.move(from.x + 1, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(from.x + 380, from.y + from.height / 2, { steps: 4 })
    await page.mouse.up()
    assert.equal(await selected(), "Two short walks for an afternoon.")
    // It stays on its letters when the page moves.
    const place = () => page.evaluate(() => getSelection().getRangeAt(0).getBoundingClientRect().top)
    const before = await place()
    await page.mouse.wheel(0, 200)
    await page.waitForTimeout(600)
    assert.ok(await scrolled() > 100)
    assert.ok(Math.abs(before - await place() - await scrolled()) < 1)
    const to = await way.boundingBox()
    await page.keyboard.down("Shift")
    await page.mouse.click(to.x + 1, to.y + 10)
    await page.keyboard.up("Shift")
    await page.keyboard.press("Control+c")
    const text = await page.evaluate(() => navigator.clipboard.readText())
    assert.match(text, /^Two short walks for an afternoon\.\n[^]*\nHow to get there$/)
    await page.mouse.click(to.x + 1, to.y + 10)
    assert.equal(await selected(), "")
  },
  async "a browser sees where each text ends, and so does a phone that looks for addresses around a word"() {
    const { page, selected } = await open()
    await page.keyboard.press("Control+a")
    assert.match(await selected(), /^\s*Two walks\nTwo short walks for an afternoon\.\nHow to get there\n/)
  },
  async "a press beside a text that lies outside the window selects nothing and breaks nothing"() {
    const { page, lead, selected } = await open(), box = await lead.boundingBox(), broken = []
    await page.addStyleTag({ content: ".flodd-reader .words { translate: 2000px }" })
    page.removeAllListeners("pageerror")
    page.on("pageerror", err => broken.push(err.message))
    await page.mouse.move(box.x + 20, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + 60, box.y + box.height / 2, { steps: 2 })
    await page.mouse.up()
    assert.deepEqual([broken, await selected()], [[], ""])
  },
  async "a slow phone lays the words a few at a time, and all of them come, also while the page moves"() {
    const all = page => page.evaluate(() => [...document.querySelectorAll(".flodd-reader .lines")].map(el => el.textContent))
    const { page } = await open(), cdp = await page.context().newCDPSession(page)
    await page.addInitScript(() => {
      window.steps = 0
      const real = setTimeout
      window.setTimeout = (run, wait, ...rest) => real((...what) => { if (run.name === "align") steps++; run(...what) }, wait, ...rest)
    })
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 20 })
    await page.reload()
    await page.waitForFunction(() => steps > 0)
    await page.mouse.move(200, 250)
    await page.mouse.wheel(0, 100)
    await page.waitForTimeout(2500)
    const whole = await all((await open()).page)
    assert.ok(whole.length > 5)
    assert.deepEqual(await all(page), whole)
  },
  async "what the search of the browser marks goes along while the page moves"() {
    const { page } = await open()
    await page.waitForTimeout(1200) // all of the page, see GROWS in reader.js
    const steps = () => page.evaluate(async () => {
      const el = document.querySelector(".flodd-reader h1, .flodd-reader [role=heading]"), tops = new Set()
      for (const from = performance.now(); performance.now() - from < 300;) { await new Promise(requestAnimationFrame); tops.add(el.getBoundingClientRect().top) }
      return tops.size
    })
    await page.mouse.move(200, 250)
    // The field of the search has the focus.
    await page.evaluate(() => { document.hasFocus = () => false })
    const [count] = await Promise.all([steps(), page.mouse.wheel(0, 200)])
    assert.ok(count > 5, `${count}`)
  },
  async "a finger that rests selects a word, swipes keep it, and a tap takes it away"() {
    const { page, lead, selected, scrolled } = await open({ hasTouch: true, isMobile: true })
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Emulation.setEmitTouchEventsForMouse", { enabled: true, configuration: "mobile" })
    // The answer comes only when the page has taken it, which a finger does not wait for.
    const finger = async (type, x, y, wait = 16) => {
      cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 }).catch(() => {})
      await page.waitForTimeout(wait)
    }
    const box = await lead.boundingBox(), y = box.y + box.height / 2
    await finger("mousePressed", box.x + 50, y, 900)
    assert.equal(await selected(), "short")
    for (let i = 1; i < 6; i++) await finger("mouseMoved", box.x + 50, y - i * 20)
    await finger("mouseReleased", box.x + 50, y - 100, 300)
    assert.equal(await scrolled(), 0)
    await finger("mousePressed", 200, 400)
    for (let i = 1; i < 6; i++) await finger("mouseMoved", 200, 400 - i * 25)
    await finger("mouseReleased", 200, 275, 600)
    assert.ok(await scrolled() > 50)
    assert.equal(await selected(), "short")
    await finger("mousePressed", 30, 250, 40)
    await finger("mouseReleased", 30, 250, 300)
    assert.equal(await selected(), "")
  },
}

const wanted = process.argv[2] ?? ""
for (const [name, run] of Object.entries(tests).filter(([name]) => name.includes(wanted))) {
  try { await run(); console.log(`ok      ${name}`) } catch (err) { process.exitCode = 1; console.log(`FAILED  ${name}\n${err.stack}`) }
}
await browser.close()
server.kill()
