// Compares hundreds of lamps and figures as the graphics chip draws them with those of the core.
//   platform/web/build.sh lanterns && NODE_PATH=$(npm root -g) node platform/web/tests/lanterns_test.mjs [PICTURE.png]
import assert from "node:assert/strict"
import { pagesOf } from "./chip_pages.mjs"

const { open, go, press, apart, close } = await pagesOf("lanterns")

try {
  const [core, chip] = await Promise.all([open("#cpu"), open("")])
  for (const page of [core, chip]) { await press(page, "Measure"); await page.mouse.move(1, 1); await go(page, 400) }
  const [a, b] = [await core.screenshot(), await chip.screenshot(process.argv[2] ? { path: process.argv[2] } : {})]
  assert.equal(await chip.evaluate(() => window.chip.getError()), 0)
  const off = await apart(core, a, b, 5)
  // The edges of the trees are not as smooth in the core.
  assert.ok(off < 700 * 560 / 60, `${off} pixels differ between the chip and the core`)
  // With the key H first come the depths of all solids, and then nothing is lit that another one hides. Nobody sees that. At Android it is left out.
  const passes = page => page.evaluate(() => new Promise(done => {
    const gl = WebGL2RenderingContext.prototype, { drawElementsInstanced: draw } = gl, all = []
    gl.drawElementsInstanced = function (...how) { if (!this.getParameter(this.COLOR_WRITEMASK)[0]) all.push(how[1]); return draw.apply(this, how) }
    window.clock += 16
    requestAnimationFrame(() => requestAnimationFrame(() => { gl.drawElementsInstanced = draw; done(all.length) }))
  }))
  const [skips, phone] = await Promise.all([open(""), open("#android")])
  for (const page of [skips, phone]) { await page.keyboard.press("h"); await press(page, "Measure"); await page.mouse.move(1, 1); await go(page, 400) }
  for (const page of [skips, phone]) assert.equal(await apart(core, await page.screenshot(), b, 0), 0)
  const counts = [await passes(chip), await passes(skips), await passes(phone)]
  assert.ok(counts[1] > counts[0] && counts[2] === counts[0], `${counts}`)
  assert.equal(await skips.evaluate(() => window.chip.getError()), 0)
  console.log(`ok, ${off} of ${700 * 560} pixels differ between the chip and the core`)
} finally {
  await close()
}
