// Lets an app compute beside itself: pictures go on meanwhile, it can be stopped, and it works where a website allows no worker.
//   platform/web/build.sh primes && NODE_PATH=$(npm root -g) node platform/web/tests/compute_test.mjs
import assert from "node:assert/strict"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")
const browser = await chromium.launch()

async function open(before = () => {}) {
  const page = await browser.newPage({ viewport: { width: 420, height: 800 } })
  page.on("pageerror", err => { throw err })
  await page.addInitScript(before)
  await page.goto(new URL("../../../out/primes.html", import.meta.url).href)
  const reader = page.locator(".flodd-reader"), button = name => reader.getByRole("button", { name, exact: true })
  return {
    page,
    press: name => button(name).evaluate(n => n.click()),
    waits: name => button(name).waitFor({ state: "attached" }),
    says: text => reader.getByText(text, { exact: true }).waitFor({ state: "attached" }),
  }
}

const tests = {
  async "pictures and touches go on while a worker counts"() {
    const { page, press, waits, says } = await open()
    for (let i = 0; i < 6; i++) { await waits("Ten million more"); await press("Ten million more"); await says(`Below ${30 + i * 10} million`) }
    await page.evaluate(() => {
      window.longest = window.frames = 0
      let last = performance.now()
      const look = now => { longest = Math.max(longest, now - last); frames++; last = now; requestAnimationFrame(look) }
      requestAnimationFrame(look)
    })
    await press("Count")
    await says("Counting")
    await press("Ten million more")
    await says("Below 90 million")
    await says("4669382 prime numbers")
    const { longest, frames } = await page.evaluate(() => ({ longest, frames }))
    console.log(`  ${frames} pictures, the longest wait was ${Math.round(longest)} ms`)
    assert.ok(frames > 5 && longest < 150)
  },
  async "a task that is stopped says nothing more"() {
    const { page, press, waits, says } = await open(() => {
      window.ended = 0
      const end = Worker.prototype.terminate
      Worker.prototype.terminate = function () { ended++; end.call(this) }
    })
    await waits("Count")
    await press("Count")
    await waits("Stop")
    await press("Stop")
    await says("Stopped")
    assert.equal(await page.evaluate(() => ended), 1)
    await page.waitForTimeout(500)
    await says("Stopped")
  },
  async "without a worker the page counts"() {
    const { press, waits, says } = await open(() => { window.Worker = class { constructor() { throw new Error("not here") } } })
    await waits("Count")
    await press("Count")
    await says("1270607 prime numbers")
  },
}
let failed = 0
for (const [name, test] of Object.entries(tests)) {
  try { await test(); console.log("ok:", name) } catch (err) { failed++; console.log("FAILED:", name, "\n", err.message) }
}
await browser.close()
process.exit(failed ? 1 : 0)
