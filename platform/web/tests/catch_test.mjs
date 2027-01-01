// Plays the yard with a mouse that the game has caught.
//   platform/web/build.sh yard && NODE_PATH=$(npm root -g) node platform/web/tests/catch_test.mjs
import assert from "node:assert/strict"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } }), said = []
  page.on("console", m => said.push(m.text()))
  page.on("pageerror", err => said.push(err.message))
  await page.goto(new URL("../../../out/yard.html", import.meta.url).href)
  const sees = text => page.getByText(text, { exact: true }).first().waitFor({ state: "attached", timeout: 10000 })
  const caught = () => page.evaluate(() => !!document.pointerLockElement)
  await sees("Click to look around with the mouse")

  // The click that catches it is no shot.
  await page.mouse.click(450, 350)
  await sees("Click to shoot, Escape to free the mouse")
  assert(await caught())
  assert.equal(await page.getByText(/ 0 shots$/).count() > 0, true)
  // Up and a little to the left is a lamp. The way comes in many steps, beyond the edge of the window too.
  await page.mouse.move(450 + 1200, 350, { steps: 12 })
  await page.mouse.move(450 - 30, 350 - 110, { steps: 20 })
  await page.mouse.down()
  await sees("5 lamps left")
  await page.mouse.up()
  // Nothing on the screen can be pressed, and the other buttons and the wheel do nothing to the page.
  await page.mouse.click(600, 600, { button: "right" })
  await page.mouse.wheel(0, 300)
  await page.getByText(/ 1 shot$/).first().waitFor({ state: "attached" })

  // As Escape does it, which a browser without a window does not hear.
  await page.evaluate(() => document.exitPointerLock())
  await sees("Click to look around with the mouse")
  // Right after that the browser may refuse for a moment, and the wish waits.
  await page.mouse.click(300, 300)
  await sees("Click to shoot, Escape to free the mouse")
  await page.evaluate(() => document.exitPointerLock())
  await sees("Click to look around with the mouse")
  // Buttons and drags work as before.
  await page.getByRole("button", { name: "Shoot" }).click({ force: true })
  await page.getByText(/ 2 shots$/).first().waitFor({ state: "attached" })
  assert.deepEqual(said, [])

  // In a frame that may not do it a click shoots instead.
  const url = page.url()
  await page.evaluate(src => {
    const frame = Object.assign(document.createElement("iframe"), { src })
    frame.sandbox = "allow-scripts"
    frame.style = "position: fixed; inset: 0; width: 100%; height: 100%; border: 0"
    document.body.replaceChildren(frame)
  }, url)
  const inner = page.frameLocator("iframe"), shot = inner.getByText(/ 1 shot$/)
  await inner.getByText("Click to look around with the mouse").first().waitFor({ state: "attached" })
  for (let i = 0; i < 20 && !await shot.count(); i++) { await page.mouse.click(450, 350); await page.waitForTimeout(200) }
  assert(await shot.count() && said.some(s => s.startsWith("the mouse is not caught:")))
  console.log("ok")
} finally {
  await browser.close()
}
