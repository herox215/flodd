// Plays Rivet with two made-up gamepads: each presses for itself, they tremble, and a picture shows what was pressed just before it.
//   platform/web/build.sh rivet && NODE_PATH=$(npm root -g) node platform/web/tests/pads_test.mjs
import assert from "node:assert/strict"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } }), said = []
  page.on("pageerror", err => said.push(err.message))
  await page.addInitScript(() => {
    window.shakes = []
    window.order = ""
    const made = index => ({
      index, mapping: "standard", connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
      vibrationActuator: { playEffect: (kind, how) => { shakes.push([index, kind, how]); return Promise.reject(new Error("taken away")) } },
    })
    window.pads = []
    // A browser only says so once somebody presses a button, when the app has long been drawing.
    window.plug = () => { pads = [made(0), null, made(2)]; dispatchEvent(new Event("gamepadconnected")) }
    navigator.getGamepads = () => { order += "looks "; return pads }
    window.press = (pad, button, down) => { pads[pad].buttons[button] = { pressed: down, value: +down } }
    // A picture is drawn when its clock moves on. Each turn of the browser begins with its own word.
    const ask = requestAnimationFrame.bind(window)
    const turn = () => { order += "\n"; ask(turn) }
    turn()
    for (const kind of [window.WebGL2RenderingContext, window.CanvasRenderingContext2D]) for (const name of ["drawArraysInstanced", "putImageData"]) {
      const old = kind?.prototype[name]
      if (old) kind.prototype[name] = function (...all) { if (this.canvas.isConnected) order += "draws "; return old.apply(this, all) }
    }
  })
  await page.goto(new URL("../../../out/rivet.html", import.meta.url).href)
  const sees = text => page.getByText(text).first().waitFor({ state: "attached", timeout: 10000 })
  await sees("Wind it up")
  await page.waitForTimeout(200)
  await page.evaluate(() => plug())
  await page.waitForTimeout(200)

  // Looked up first, then drawn, in nearly every turn.
  await page.evaluate(() => { order = "" })
  await page.waitForTimeout(700)
  const turns = (await page.evaluate(() => order)).split("\n").filter(t => t.includes("draws"))
  const late = turns.filter(t => t.indexOf("looks") < 0 || t.indexOf("looks") > t.indexOf("draws"))
  assert(turns.length > 10 && late.length <= 2, `${late.length} of ${turns.length} pictures came before the look at the gamepads`)

  const tap = async (pad, button) => {
    await page.evaluate(([p, b]) => press(p, b, true), [pad, button])
    await page.waitForTimeout(80)
    await page.evaluate(([p, b]) => press(p, b, false), [pad, button])
    await page.waitForTimeout(80)
  }
  await tap(0, 0)
  await sees(/^Level 1, 0 cogs/)
  // While the first one holds a button the second can press the same one.
  await page.evaluate(() => press(0, 9, true))
  await sees("A short rest")
  await tap(2, 9)
  await sees(/^Level 1, 0 cogs/)
  await page.evaluate(() => press(0, 9, false))

  // Behind another window nothing is held, and back in front it is seen at once.
  await page.evaluate(() => { document.hasFocus = () => false })
  await tap(0, 9)
  assert.equal(await page.getByText("A short rest").count(), 0)
  await page.evaluate(() => { document.hasFocus = () => true })
  await tap(0, 9)
  await sees("A short rest")
  await tap(0, 9)
  await sees(/^Level 1, 0 cogs/)

  // Into the first mite. Both tremble, and a browser that refuses does no harm.
  await page.evaluate(() => { pads[2].axes[0] = 0.97 })
  await page.waitForFunction(() => shakes.length >= 2, null, { timeout: 10000 })
  assert.deepEqual((await page.evaluate(() => shakes)).slice(0, 2), [0, 2].map(i => [i, "dual-rumble", { duration: 220, strongMagnitude: 1, weakMagnitude: 0.4 }]))
  assert.deepEqual(said, [])
  console.log("ok: two gamepads, and they tremble")
} finally { await browser.close() }
