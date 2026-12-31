// Makes an app with `flodd create`, opens it with `flodd dev` in a browser and changes it: a change shows with the state kept, and a
// mistake shows with its place in the person's own file while the app goes on. Until there is an app, blood runs. Needs playwright:
//   NODE_PATH=$(npm root -g) node platform/dev/dev_test.mjs
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { once } from "node:events"
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
const { chromium } = createRequire(import.meta.url)("playwright")

const flodd = fileURLToPath(new URL("../../flodd", import.meta.url))
const dir = await mkdtemp(join(tmpdir(), "flodd dev "))
execFileSync(flodd, ["create", "--name", "Counter", "--platforms", "web"], { cwd: dir })
// With these a website has a service worker.
await mkdir(join(dir, "web"), { recursive: true })
for (const name of ["manifest.json", "icon.png"]) await copyFile(new URL(`../../examples/tasks/web/${name}`, import.meta.url), join(dir, "web", name))
const file = join(dir, "app.blood"), source = await readFile(file, "utf8")
// The first build fails.
await writeFile(file, `${source}\nfn broken( {`)
const dev = spawn(flodd, ["dev"], { cwd: dir, stdio: ["ignore", "pipe", "inherit"] })
const browser = await chromium.launch()
try {
  const address = await new Promise(done => dev.stdout.on("data", text => { const at = /http\S+/.exec(text); if (at) done(at[0]) }))
  const page = await browser.newPage()
  const errors = []
  page.on("console", line => { if (line.type() === "error" || /service worker/.test(line.text())) errors.push(line.text()) })
  await page.goto(address)
  const app = page.frameLocator("iframe:not(.next)")
  const said = text => page.locator("#say", { hasText: text }).waitFor({ state: "attached", timeout: 60_000 })
  const shows = text => app.getByText(text, { exact: true }).first().waitFor({ state: "attached", timeout: 10_000 })

  const blood = page.locator("#blood")
  await said("Not reloaded")
  assert.match(await page.locator("#error").innerText(), / app\.blood:\d+/)
  await writeFile(file, source)
  await said("Building")
  assert.equal(await page.locator("#error").innerText(), "")
  assert.equal(await blood.isVisible(), true)
  await said("Running")
  await blood.waitFor({ state: "detached", timeout: 5_000 })
  // The app has the whole page, with nothing of the page around it in sight.
  assert.deepEqual(await page.locator("iframe:not(.next)").boundingBox(), { x: 0, y: 0, ...page.viewportSize() })
  for (const id of ["#say", "#error"]) assert.equal(await page.locator(id).isVisible(), false)
  for (let n = 1; n < 3; n++) {
    await app.getByRole("button", { name: "Add one" }).click({ force: true })
    await shows(`Count: ${n}`)
  }

  await writeFile(file, source.replace("Add one", "Add more"))
  await said("Reloaded")
  await shows("Add more")
  await shows("Count: 2")

  await writeFile(file, `${source}\nfn broken( {`)
  await said("Not reloaded")
  assert.match(await page.locator("#error").innerText(), / app\.blood:\d+/)
  await shows("Count: 2")

  await writeFile(file, source)
  await said("Reloaded")
  await shows("Add one")
  assert.equal(await page.locator("#error").innerText(), "")

  // Loading the page again starts the app without its state.
  await page.reload()
  await said("Running")
  await shows("Count: 0")

  // Its console stays clean, also of a missing service worker.
  assert.deepEqual(errors, [])

  // A browser has six connections for all tabs of an address, so tabs that were left open must not keep a new one from starting.
  const context = await browser.newContext()
  for (let n = 0; n < 8; n++) {
    const tab = await context.newPage()
    await tab.goto(address, { timeout: 10_000 })
    await tab.locator("#say", { hasText: "Running" }).waitFor({ state: "attached", timeout: 10_000 })
  }
  await said("Paused")
  await page.locator("#say").click()
  await said("Reloaded")
  console.log("ok")
} finally {
  await browser.close()
  dev.kill()
  await once(dev, "exit")
  await rm(dir, { recursive: true, force: true })
}
