// Compares the space of the built example as the graphics chip draws it with that of the core, and catches blocks in it.
//   platform/web/build.sh space && NODE_PATH=$(npm root -g) node platform/web/tests/space_test.mjs [PICTURE.png]
import assert from "node:assert/strict"
import { pagesOf } from "./chip_pages.mjs"

const { open, stall, go, button, press, apart, close } = await pagesOf("space")

try {
  const [core, chip] = await Promise.all([open("#cpu"), open("")])
  assert.ok(!await core.evaluate(() => window.chip) && await chip.evaluate(() => window.chip.getError() === 0))
  // While it moves it goes right into the canvas, and a texture is only made once it rests. The samples lie the other way round there, which counts at edges.
  const copies = await chip.evaluate(() => {
    window.copies = 0
    const copy = window.chip.blitFramebuffer
    window.chip.blitFramebuffer = function (...all) { window.copies++; return copy.apply(this, all) }
    return new Promise(done => requestAnimationFrame(() => done(window.copies)))
  })
  const texture = await open("#texture")
  for (const page of [core, chip, texture]) await go(page, 1700)
  const moving = await apart(core, await texture.screenshot(), await chip.screenshot(process.argv[3] ? { path: process.argv[3] } : {}), 16)
  assert.ok(moving < 700 * 560 / 200, `${moving} pixels differ with and without a texture`)
  await texture.close()
  assert.equal(copies + await chip.evaluate(() => window.copies), 0)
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

  // A chip that the system took away and gave back draws the same again. While the driver builds the programs for the space, which takes long, the
  // page is there without it, and nobody waits for them.
  const before = await chip.screenshot()
  await stall(chip, true)
  await chip.evaluate(async () => {
    const all = window.chip.getExtension("WEBGL_lose_context")
    all.loseContext()
    await new Promise(done => setTimeout(done, 100))
    all.restoreContext()
    await new Promise(done => setTimeout(done, 300))
  })
  const without = await apart(chip, before, await chip.screenshot())
  assert.ok(without > 700 * 560 / 50 && without < 700 * 560 / 2, `${without} pixels differ without the space`)
  assert.equal(await chip.evaluate(() => window.asked), 1) // for the page itself
  await stall(chip, false)
  await chip.waitForTimeout(200)
  assert.equal(await apart(chip, before, await chip.screenshot()), 0)

  // Where the chip is lost from the start, the core draws.
  const lost = await open("#lost"), same = await open("#cpu")
  assert.equal(await apart(lost, await same.screenshot(), await lost.screenshot()), 0)
  console.log(`ok, ${off} of ${700 * 560} pixels differ between the chip and the core`)
} finally {
  await close()
}
