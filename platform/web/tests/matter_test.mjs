// Brings down a tower once with the worker that does the steps, and once in a browser that has none.
//   platform/web/build.sh tumble && NODE_PATH=$(npm root -g) node platform/web/tests/matter_test.mjs
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { pagesOf } from "./chip_pages.mjs"
const { chromium } = createRequire(import.meta.url)("playwright")

const browser = await chromium.launch()
try {
  for (const alone of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 420, height: 660 } }), said = []
    page.on("console", m => said.push(m.text()))
    page.on("pageerror", err => said.push(err.message))
    if (alone) await page.addInitScript(() => { window.Worker = class { constructor() { throw new Error("not here") } } })
    await page.goto(new URL("../../../out/tumble.html", import.meta.url).href)
    const words = async () => {
      const [solids, moving] = (await page.getByText(/solids,/).first().textContent()).match(/\d+/g).map(Number)
      return { solids, moving }
    }
    const until = async (what, holds) => {
      for (let i = 0; i < 600; i++) { if (holds(await words())) return; await page.waitForTimeout(100) }
      assert.fail(`${what}: ${JSON.stringify(await words())}, ${said}`)
    }
    await page.getByRole("button", { name: "1000", exact: true }).or(page.getByText("1000", { exact: true })).first().click({ force: true })
    await until("a new tower stands", w => w.solids === 1000 && w.moving === 0)
    assert.equal(page.workers().length, alone ? 0 : 1)
    // The second ball comes while the first one still flies.
    for (let i = 0; i < 2; i++) { await page.mouse.click(210, 380); await page.waitForTimeout(300) }
    await until("both balls are there and the tower falls", w => w.solids === 1002 && w.moving > 300)
    // Another tower takes its place while the old one falls.
    await page.getByRole("button", { name: "New tower" }).click({ force: true })
    await until("another tower stands", w => w.solids === 1000 && w.moving === 0)
    await page.mouse.click(210, 380)
    await until("it falls too", w => w.solids === 1001 && w.moving > 100)
    assert.deepEqual(said.filter(s => !alone || !s.startsWith("no worker for what falls")), [])
    await page.close()
  }
  // The chip gets the solids anew with each step, and keeps one buffer for each list of them.
  const { open, go, press, close } = await pagesOf("tumble")
  try {
    const page = await open("")
    await press(page, "Seven balls")
    await go(page, 3000)
    await page.evaluate(() => {
      const gl = WebGL2RenderingContext.prototype, { createBuffer, bufferData } = gl
      window.made = window.sent = 0
      gl.createBuffer = function () { window.made++; return createBuffer.call(this) }
      gl.bufferData = function (...all) { window.sent++; return bufferData.apply(this, all) }
    })
    await go(page, 6000)
    const { made, sent } = await page.evaluate(() => ({ made, sent }))
    assert.ok(sent > 10 && made < 3, `${made} buffers for ${sent} lists`)
  } finally {
    await close()
  }
  console.log("ok")
} finally {
  await browser.close()
}
