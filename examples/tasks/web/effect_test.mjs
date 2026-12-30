// Compares the effect of the built example as the graphics chip draws it with that of the core, and the animation in front of it.
//   examples/tasks/web/build.sh effects && NODE_PATH=$(npm root -g) node examples/tasks/web/effect_test.mjs [PICTURE.png]
import assert from "node:assert/strict"
import { pagesOf } from "./chip_pages.mjs"

const { open, go, press, apart, close } = await pagesOf("effects")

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
  // The photo is decoded anew.
  let left
  for (let i = 0; i < 20 && (left = await apart(chip, before, await chip.screenshot())); i++) await chip.waitForTimeout(100)
  assert.equal(left, 0)
  console.log(`ok, ${off} and with a photo ${wet} of ${700 * 560} pixels differ between the chip and the core`)
} finally {
  await close()
}
