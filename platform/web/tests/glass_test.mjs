// Compares glass, a mixed layer and one with an effect in it over solids with pictures as the graphics chip draws them with those of the core.
//   platform/gpu/tests/glass.sh && out/glass/platform/web/build.sh fox && NODE_PATH=$(npm root -g) node platform/web/tests/glass_test.mjs [PICTURE.png]
import assert from "node:assert/strict"
import { pagesOf } from "./chip_pages.mjs"

const { open, go, press, apart, close } = await pagesOf("glass/out/fox")

try {
  const [core, chip] = await Promise.all([open("#cpu"), open("")])
  // The pictures come after the first frame.
  await new Promise(done => setTimeout(done, 500))
  for (const page of [core, chip]) { await press(page, "Pause"); await page.mouse.move(1, 1); await go(page, 2600) }
  const [a, b] = [await core.screenshot(), await chip.screenshot(process.argv[2] ? { path: process.argv[2] } : {})]
  assert.equal(await chip.evaluate(() => window.chip.getError()), 0)
  const off = await apart(core, a, b, 5)
  assert.ok(off < 700 * 560 / 300, `${off} pixels differ between the chip and the core`)
  console.log(`ok, ${off} of ${700 * 560} pixels differ between the chip and the core`)
} finally {
  await close()
}
