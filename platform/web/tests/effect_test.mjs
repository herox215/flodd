// Compares the effect of the built example as the graphics chip draws it with that of the core, and the animation in front of it.
//   platform/web/build.sh effects && NODE_PATH=$(npm root -g) node platform/web/tests/effect_test.mjs [PICTURE.png]
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { pagesOf } from "./chip_pages.mjs"

const { open, stall, go, press, apart, close } = await pagesOf("effects")

try {
  const [core, chip] = await Promise.all([open("#cpu"), open("")])
  assert.ok(!await core.evaluate(() => window.chip) && await chip.evaluate(() => window.chip.getError() === 0))
  // It moves from its first frame on, which the core draws only for a driver that is not ready then. The chip draws those after it.
  const slow = async driver => (await open("", driver)).evaluate(() => window.slow.size)
  assert.equal(await slow(0), 0)
  const some = await slow(400)
  assert.ok(some === 1 || some === 2, `the core drew ${some} frames`)
  // A browser that plays WebGL on the processor gets the pixels of the core.
  const soft = await open("#soft")
  assert.ok(await soft.evaluate(() => window.chip.isContextLost()) && await apart(soft, await soft.screenshot(), await core.screenshot()) === 0)
  // Until the program is there, the ready-made first picture shows, and the canvas that the chip has made black does not cover it.
  const waiting = await core.context().browser().newPage({ viewport: { width: 700, height: 560 } })
  await waiting.route("**/*.wasm", () => {})
  await waiting.goto(core.url().split("#")[0], { waitUntil: "commit" })
  await waiting.waitForFunction(() => document.getElementById("first")?.childElementCount && document.getElementById("app").style.opacity === "0")
  const first = await waiting.screenshot()
  await waiting.evaluate(() => document.getElementById("app").remove())
  assert.equal(await apart(core, first, await waiting.screenshot()), 0)
  await waiting.close()
  // It has the glow already, in a few colours, and fades out once the chip can draw it.
  const handed = await core.context().browser().newPage({ viewport: { width: 700, height: 560 } })
  await handed.addInitScript(() => {
    window.seen = []
    const look = () => {
      const first = document.getElementById("first")
      if (first?.childElementCount) window.seen.push(+getComputedStyle(first).opacity)
      requestAnimationFrame(look)
    }
    look()
  })
  await handed.goto(core.url().split("#")[0])
  assert.ok(await handed.evaluate(() => getComputedStyle(document.querySelector("#first .s0")).backgroundImage.startsWith("url(\"data:image/webp")))
  await handed.waitForFunction(() => window.flodd && !document.getElementById("first"))
  const seen = await handed.evaluate(() => window.seen)
  assert.ok(seen[0] === 1 && seen.every((v, i) => !i || v <= seen[i - 1]) && seen.some(v => v > 0.2 && v < 0.8), `the first picture went at once: ${seen}`)
  await handed.close()
  // The glow moves on its own.
  const early = await chip.screenshot()
  await go(chip, 3000)
  assert.ok(await apart(chip, early, await chip.screenshot()) > 700 * 560 / 20, "the glow stands still")
  await go(core, 3000)
  for (const page of [core, chip]) { await press(page, "Warm"); await press(page, "Pause"); await page.mouse.move(1, 1); await go(page, 6000) }
  const [a, b] = [await core.screenshot(), await chip.screenshot(process.argv[2] ? { path: process.argv[2] } : {})]
  const off = await apart(core, a, b)
  assert.ok(off < 700 * 560 / 500, `${off} pixels differ between the chip and the core`)
  // While nothing moves, no effect is drawn.
  const drawn = () => chip.evaluate(() => new Promise(done => {
    let drawn = 0
    const draw = window.chip.drawArrays
    window.chip.drawArrays = function (...all) { drawn++; return draw.apply(this, all) }
    setTimeout(() => done(drawn), 300)
  }))
  assert.equal(await drawn(), 0)

  // An effect that reads a photo, which has to be decoded first.
  for (const page of [core, chip]) {
    await press(page, "Water")
    await page.waitForTimeout(700)
    await go(page, 8000)
  }
  const [c, d] = [await core.screenshot(), await chip.screenshot(process.argv[3] ? { path: process.argv[3] } : {})]
  assert.ok(await apart(chip, b, d) > 700 * 560 / 2, "the photo is not there")
  const wet = await apart(core, c, d, 4)
  assert.ok(wet < 700 * 560 / 200, `${wet} pixels of the photo differ between the chip and the core`)

  // A chip that the system took away and gave back draws the same again.
  const before = await chip.screenshot()
  await chip.evaluate(async () => {
    const all = window.chip.getExtension("WEBGL_lose_context")
    all.loseContext()
    await new Promise(done => setTimeout(done, 100))
    all.restoreContext()
    await new Promise(done => setTimeout(done, 300))
  })
  // The photo is decoded anew, and the shaders fade in again.
  let left
  for (let i = 0; i < 20 && (left = await apart(chip, before, await chip.screenshot())); i++) {
    await chip.waitForTimeout(100)
    await go(chip, 8100 + i * 100)
  }
  assert.equal(left, 0)

  // An effect that shows a space, which the chip draws into a texture first. When the space turns, the effect does too. It comes when the driver has
  // built the programs for the space, and the page does not wait for them.
  await stall(chip, true)
  for (const page of [core, chip]) {
    for (const name of ["Back", "Pen"]) await press(page, name)
    if (page === chip) {
      await go(chip, 9000)
      assert.equal(await chip.evaluate(() => window.asked), 0)
      assert.ok(await apart(core, await core.screenshot(), await chip.screenshot()) > 700 * 560 / 50, "the drawing did not wait for its space")
      await stall(chip, false)
      await chip.waitForTimeout(100)
    }
    await page.mouse.move(1, 1)
    await go(page, 16000)
  }
  const [k, l] = [await core.screenshot(), await chip.screenshot(process.argv[4] ? { path: process.argv[4] } : {})]
  assert.ok(await apart(chip, d, l) > 700 * 560 / 2, "the drawing is not there")
  const drawing = await apart(core, k, l)
  assert.ok(drawing < 700 * 560 / 100, `${drawing} pixels of the drawing differ between the chip and the core`)
  for (const name of ["Back", "Go on", "Pen"]) await press(chip, name)
  await go(chip, 20000)
  const still = await chip.screenshot()
  await go(chip, 20500)
  assert.ok(await apart(chip, still, await chip.screenshot()) > 700 * 560 / 200, "the drawing stands still")

  // A space that moves comes before the effects and marks its step as done. A photo that arrives with the same picture of the page is still in its
  // texture before the effect that reads it is drawn.
  const code = (await readFile(new URL("../effect.js", import.meta.url), "utf8")).replace(/^import .*/m, "const DEVICE = {}") + "\nexport default DEVICE.effect"
  const order = await core.evaluate(async code => {
    const { default: effect } = await import(URL.createObjectURL(new Blob([code], { type: "text/javascript" })))
    const seen = [], gl = new Proxy({}, { get: (_, name) => /^[A-Z]/.test(name) ? 1 : () => { if (name === "drawArrays") seen.push("effect"); return 1 } })
    const e = { memory: new WebAssembly.Memory({ initial: 1 }), blood_alloc: () => 16, blood_free: () => {}, fl_load: (_app, _slot, at) => new Uint32Array(e.memory.buffer, at, 11).set([1 << 16, 7, 0, 1, 1, 0, 0, 0, 4, 32, 1]) }
    const steps = new Uint32Array([[3, 0, 9, 0], [0, 3, 0, 0], [1, 1, 1, 1], [1, 2, 0x8000000b, 0], [2, 2, 0, 1]].flat())
    effect(gl, { e, app: 0 }, () => ({}), () => true, () => {})(steps, [], slot => seen.push("photo " + slot))
    return seen
  }, code)
  assert.deepEqual(order, ["photo 1", "effect"])
  console.log(`ok, ${off} with a photo ${wet} and with a space ${drawing} of ${700 * 560} pixels differ between the chip and the core`)
} finally {
  await close()
}
