// What counts as held in a browser, with made-up gamepads and keyboards, and without an app: whatever happens, nobody runs on for ever.
//   NODE_PATH=$(npm root -g) node platform/web/tests/held_test.mjs
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const browser = await chromium.launch()
try {
  const page = await browser.newPage(), wrong = []
  page.on("pageerror", err => wrong.push(err.message))
  await page.route("http://held.test/**", async route => {
    const name = new URL(route.request().url()).pathname
    if (name === "/") return route.fulfill({ contentType: "text/html", body: `<input id="field"><iframe srcdoc="<input id='other'>"></iframe><canvas></canvas>` })
    return route.fulfill({ contentType: "text/javascript", body: await readFile(new URL(`..${name}`, import.meta.url), "utf8") })
  })
  await page.goto("http://held.test/")
  await page.evaluate(async () => {
    window.pads = []
    navigator.getGamepads = () => pads
    const { DEVICE } = await import("/jobs.js"), { ORDER } = await import("/numbers.js")
    await import("/held.js")
    DEVICE.after = () => {}
    DEVICE[ORDER.controls]({}, (code, bytes) => { window.said = new TextDecoder().decode(bytes) })
    window.made = (index, mapping, axes) => ({ index, mapping, connected: true, axes, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) })
    window.plug = (...all) => { pads = all; dispatchEvent(new Event("gamepadconnected")) }
  })
  const keys = page.keyboard, game = () => page.click("canvas")
  const is = async (want, why) => { await page.waitForTimeout(50); assert.equal(await page.evaluate(() => said), want, why) }

  await game()
  await keys.down("w")
  await keys.down("w")
  await is("W", "a key that repeats")
  await page.focus("#field")
  await keys.up("w")
  await is("", "a field took the cursor before the key went up")
  await keys.press("w")
  await is("", "a field keeps its keys")
  await game()
  await keys.down("w")
  await page.frameLocator("iframe").locator("#other").focus()
  await is("", "another window has the keys")
  await keys.up("w")
  await game()
  await keys.down("ShiftLeft")
  await keys.down("W")
  await keys.down("ShiftRight")
  await keys.up("ShiftLeft")
  await is("W Shift", "one Shift of two went up")
  await keys.up("ShiftRight")
  await keys.down("Meta")
  await keys.up("Meta")
  await is("", "a Mac does not say what went up beside Command")
  await keys.up("W")
  // Z and W of a French keyboard lie on W and Z of an American one, here with Caps Lock.
  await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Z", code: "KeyW", bubbles: true })))
  await is("W", "the place of a key and not its letter")
  await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent("keyup", { key: "z", code: "KeyW", bubbles: true })))
  await is("")

  await page.evaluate(() => { const one = made(0, "standard", [0, -1, 0, 0]); one.buttons[0] = { pressed: true, value: 1 }; plug(one, made(1, "standard", [0.1, 0.1, 0, 0.5])) })
  await is("\n0 0 100 0 0 0 0 A\n1 0 0 0 -50 0 0", "two gamepads, and a stick beside its middle")
  await page.evaluate(() => { pads[0] = null })
  await is("\n1 0 0 0 -50 0 0", "the first one is pulled out with a button and a stick held")
  await page.evaluate(() => { pads[1].connected = false })
  await is("", "both are gone")
  await page.evaluate(() => plug(made(0, "", [0.5, 0, -1, 0, 0, -1])))
  await is("\n0 50 0 0 0 0 0", "one without the standard layout, with what is pulled where others have the right stick")
  assert.deepEqual(wrong, [])
  console.log("ok: what is held ends, whatever happens")
} finally { await browser.close() }
