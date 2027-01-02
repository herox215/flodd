// Compares the sprites of the built example as the graphics chip draws them with those of the core: hundreds at rest, and thousands in the air.
//   platform/web/build.sh moths && NODE_PATH=$(npm root -g) node platform/web/tests/sprites_test.mjs [PICTURE.png]
import assert from "node:assert/strict"
import { pagesOf } from "./chip_pages.mjs"

const { open, go, press, apart, close } = await pagesOf("moths")

try {
  const [core, chip] = await Promise.all([open("#cpu"), open("")])
  const alike = async what => {
    const [a, b] = [await core.screenshot(), await chip.screenshot()]
    // Both take their colours from the sheet with a little less than 8 bits between two pixels, and edges that are turned come out a pixel apart here and there.
    const off = await apart(core, a, b, 12)
    assert.ok(off < 700 * 560 / 150, `${what}: ${off} pixels differ`)
  }
  await alike("the wood")
  // Each picture of the made-up clock is the same number of steps in both.
  for (const page of [core, chip]) { await press(page, "Benchmark"); await go(page, 6000) }
  await alike("the swarm")
  if (process.argv[2]) await chip.screenshot({ path: process.argv[2] })
  const counted = await chip.evaluate(() => new Promise(done => {
    const gl = WebGL2RenderingContext.prototype, draw = gl.drawArraysInstanced, all = []
    gl.drawArraysInstanced = function (...a) { all.push(a[3]); return draw.apply(this, a) }
    window.clock += 20
    requestAnimationFrame(() => requestAnimationFrame(() => { gl.drawArraysInstanced = draw; done(all) }))
  }))
  assert.ok(counted.length && counted.every(n => n > 2000), `a picture takes more than one call: ${counted}`)
  assert.equal(await chip.evaluate(() => window.chip.getError()), 0)
  console.log("ok: sprites")
} finally { await close() }
