// Compares a sky, a mirror, lamps and what glows as the graphics chip draws them with those of the core.
//   examples/tasks/web/build.sh lake && NODE_PATH=$(npm root -g) node examples/tasks/web/lake_test.mjs [PICTURE.png]
import assert from "node:assert/strict"
import { pagesOf } from "./chip_pages.mjs"

const { open, go, press, apart, close } = await pagesOf("lake")

try {
  const [core, chip] = await Promise.all([open("#cpu"), open("")])
  assert.ok(!await core.evaluate(() => window.chip) && await chip.evaluate(() => window.chip.getError() === 0))
  for (const page of [core, chip]) { await press(page, "Pause"); await page.mouse.move(1, 1); await go(page, 2600) }
  const [a, b] = [await core.screenshot(process.argv[2] ? { path: process.argv[2] + ".core.png" } : {}), await chip.screenshot(process.argv[2] ? { path: process.argv[2] } : {})]
  assert.equal(await chip.evaluate(() => window.chip.getError()), 0)
  const off = await apart(core, a, b, 5)
  assert.ok(off < 700 * 560 / 300, `${off} pixels differ between the chip and the core`)
  // A chip that is too slow draws it coarser while it moves, and in full once it rests.
  const pages = [await open("#cpu"), await open("#slow")], [, slow] = pages
  for (const page of pages) await go(page, 6000)
  const coarse = await slow.evaluate(() => window.sizes.slice())
  assert.deepEqual(coarse.slice(-4), [525, 263, 350, 175]) // it and its mirror
  for (const page of pages) { await press(page, "Pause"); await page.mouse.move(1, 1); await go(page, 8000) }
  assert.deepEqual(await slow.evaluate(() => window.sizes.slice(-2)), [700, 350])
  const rest = await apart(core, await pages[0].screenshot(), await slow.screenshot(), 5)
  assert.ok(rest < 700 * 560 / 300, `${rest} pixels differ on a slow chip`)
  console.log(`ok, ${off} of ${700 * 560} pixels differ between the chip and the core`)
} finally {
  await close()
}
