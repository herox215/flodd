// Compares pictures on solids, shadows and figures as the graphics chip draws them with those of the core.
//   platform/web/build.sh fox && NODE_PATH=$(npm root -g) node platform/web/tests/fox_test.mjs [PICTURE.png]
import assert from "node:assert/strict"
import { pagesOf } from "./chip_pages.mjs"

const { open, go, press, apart, close } = await pagesOf("fox")

try {
  const [core, chip] = await Promise.all([open("#cpu"), open("")])
  assert.ok(!await core.evaluate(() => window.chip) && await chip.evaluate(() => window.chip.getError() === 0))
  // The pictures come after the first frame.
  await new Promise(done => setTimeout(done, 500))
  for (const page of [core, chip]) { await press(page, "Pause"); await page.mouse.move(1, 1); await go(page, 2600) }
  const [a, b] = [await core.screenshot(process.argv[2] ? { path: process.argv[2] + ".core.png" } : {}), await chip.screenshot(process.argv[2] ? { path: process.argv[2] } : {})]
  assert.equal(await chip.evaluate(() => window.chip.getError()), 0)
  const off = await apart(core, a, b, 5)
  // Each question to a texture would stop the page in Safari until the chip has drawn.
  await chip.evaluate(() => { const gl = WebGL2RenderingContext.prototype, ask = gl.getTexParameter; window.asked = 0; gl.getTexParameter = function (...all) { window.asked++; return ask.apply(this, all) } })
  await press(chip, "Go on")
  assert.equal(await chip.evaluate(() => window.asked), 0)
  assert.ok(off < 700 * 560 / 300, `${off} pixels differ between the chip and the core`)
  // Without its pictures the meadow would be white.
  const [red, green, blue] = await chip.evaluate(async file => {
    const picture = await createImageBitmap(await (await fetch("data:image/png;base64," + file)).blob()), to = new OffscreenCanvas(1, 1).getContext("2d")
    to.drawImage(picture, -280, -300)
    return to.getImageData(0, 0, 1, 1).data
  }, b.toString("base64"))
  assert.ok(green > red && green > blue + 30, `the meadow is ${red}, ${green}, ${blue}`)
  // On a first visit the driver has no shaders yet, and the pictures come while the page waits for it. An error in the page ends the test.
  const first = await open("", 400)
  await first.getByRole("button", { name: "Pause", exact: true }).waitFor({ state: "attached" })
  assert.ok(await first.evaluate(() => window.chip.getError() === 0))
  console.log(`ok, ${off} of ${700 * 560} pixels differ between the chip and the core`)
} finally {
  await close()
}
