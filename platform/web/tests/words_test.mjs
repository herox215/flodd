// Writes and selects text in scripts that the system draws, with both renderers side by side. Needs playwright and its Chromium:
//   platform/web/build.sh scripts && NODE_PATH=$(npm root -g) node platform/web/tests/words_test.mjs
import assert from "node:assert/strict"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")
const page_url = new URL("../../../out/scripts.html", import.meta.url).href
const browser = await chromium.launch()
const shots = process.env.SHOTS

const NOTE = { x: 300, y: 860 }, FIELD = { x: 200, y: 924 }

async function open(scale = 2) {
  const context = await browser.newContext({ viewport: { width: 420, height: 1000 }, deviceScaleFactor: scale })
  const pages = []
  for (const hash of ["", "#cpu"]) {
    const page = await context.newPage()
    page.on("pageerror", err => { throw err })
    await page.goto(page_url + hash)
    await page.waitForSelector(".flodd-reader button", { state: "attached" })
    pages.push(page)
  }
  const both = async use => { for (const page of pages) await use(page) }
  return {
    context, both,
    click: at => both(page => page.mouse.click(at.x, at.y)),
    type: text => both(page => page.keyboard.type(text)),
    press: async (...keys) => { for (const k of keys) await both(page => page.keyboard.press(k)) },
    // The text of the focused field with a bar at each end of its selection.
    text: () => pages[0].evaluate(() => {
      const { value, selectionStart: a, selectionEnd: b } = document.getElementById("input")
      return value.slice(0, a) + "|" + (a === b ? "" : value.slice(a, b) + "|") + value.slice(b)
    }),
    caret: () => pages[0].evaluate(() => document.getElementById("input").getBoundingClientRect().x),
    // The CPU draws only what changed and the GPU everything, so a trace of an old frame shows up here.
    same: async name => {
      const pictures = []
      for (const page of pages) {
        await page.bringToFront()
        await page.waitForTimeout(120)
        pictures.push((await page.screenshot({ clip: { x: 0, y: 0, width: 420, height: 955 } })).toString("base64"))
        if (shots) await page.screenshot({ path: `${shots}/${name}${pictures.length}.png` })
      }
      const most = await pages[0].evaluate(async pictures => {
        const [a, b] = await Promise.all(pictures.map(async p => {
          const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${p}`)).blob())
          const paint = new OffscreenCanvas(image.width, image.height).getContext("2d")
          paint.drawImage(image, 0, 0)
          return paint.getImageData(0, 0, image.width, image.height).data
        }))
        let most = 0
        for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i] - b[i]))
        return most
      }, pictures)
      assert.ok(most <= 2, `${name}: the renderers differ by ${most}`)
    },
  }
}

const tests = {
  async "typing, arrows and Backspace treat a letter as one, in reading direction"() {
    const { click, type, press, text, caret, same, context } = await open()
    await same("start")
    await click(FIELD)
    await type("سلام 👋🏽 abc")
    assert.equal(await text(), "سلام 👋🏽 abc|")
    await same("typed")
    // The paragraph reads from right to left, so the right arrow goes back.
    await press("ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight")
    assert.equal(await text(), "سلام 👋🏽| abc")
    await press("Backspace")
    assert.equal(await text(), "سلام | abc")
    await press("Shift+ArrowRight", "Shift+ArrowRight")
    assert.equal(await text(), "سلا|م | abc")
    await same("selected")
    const places = []
    await press("Home")
    for (let i = 0; i < 5; i++) { places.push(await caret()); await press("ArrowLeft") }
    for (let i = 1; i < 5; i++) assert.ok(places[i] < places[i - 1], `caret at ${places}`)
    await context.close()
  },
  async "an area moves and selects across lines of both directions"() {
    const { click, type, press, text, same, context } = await open()
    await click(NOTE)
    await press("Control+Home", "Shift+End")
    assert.equal(await text(), "|مرحبا بالعالم 👋 Flodd 2026|\nशब्द, the caret and 选择文字 😀")
    await same("line")
    await press("Control+End")
    await type(" हिन्दी")
    // Backspace takes the last sign only; the arrow passes the joined letters at once.
    await press("Backspace")
    assert.ok((await text()).endsWith(" हिन्द|"))
    await press("ArrowLeft")
    assert.ok((await text()).endsWith(" हि|न्द"))
    await press("Control+a")
    await same("all")
    await type("A")
    assert.equal(await text(), "A|")
    await same("replaced")
    await context.close()
  },
  async "an arrow right after a new word stops at its letters, although no frame has measured it"() {
    const { click, type, press, text, both, context } = await open()
    await click(NOTE)
    await press("Control+a")
    await type("a")
    await both(page => page.evaluate(() => {
      const input = document.activeElement
      input.setRangeText("हिन्द", 1, 1, "end")
      input.dispatchEvent(new InputEvent("input", { bubbles: true }))
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }))
    }))
    assert.equal(await text(), "aहि|न्द")
    await context.close()
  },
  async "emoji look the same wherever they stand"() {
    // Each has its own place on the screen and in the atlas, and other places with every density.
    const many = Array.from({ length: 64 }, (_, i) => String.fromCodePoint(0x1f600 + i)).join("")
    for (const scale of [1.5, 2.125, 2.625, 3]) {
      const { click, type, press, same, context } = await open(scale)
      await click(NOTE)
      await press("Control+a")
      await type(many)
      await same(`density${scale}`)
      await context.close()
    }
  },
  async "a list scrolls and changes its colours without traces"() {
    const { click, both, same, context } = await open()
    for (const dy of [90, 260, -130]) {
      await both(async page => { await page.mouse.move(200, 400); await page.mouse.wheel(0, dy); await page.waitForTimeout(500) })
      await same(`scrolled${dy}`)
    }
    await click({ x: 385, y: 36 })
    await both(page => page.waitForTimeout(400))
    await same("dark")
    // Two clicks select a word of a message, and a third its paragraph.
    await both(page => page.mouse.dblclick(300, 300))
    await same("word")
    await context.close()
  },
}

for (const [name, run] of Object.entries(tests)) {
  await run()
  console.log(`ok   ${name}`)
}
await browser.close()
