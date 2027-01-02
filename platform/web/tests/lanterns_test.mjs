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
  console.log(`ok, ${off} of ${700 * 560} pixels differ between the chip and the core`)
} finally {
  await close()
}
