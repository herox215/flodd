// The first frame of a website comes before the second half of its module, and all works as soon as that is there, see packages/command/small/halves.blood.
//   platform/web/build.sh && platform/web/build.sh hello && NODE_PATH=$(npm root -g) node platform/web/tests/halves_test.mjs
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFile, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname } from "node:path"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const KINDS = { ".html": "text/html", ".wasm": "application/wasm" }
const root = new URL("../../../", import.meta.url)
// What a module does after its first half: it waits for this.
let rest = Promise.resolve(), asked = 0
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname.replace(/\/$/, "/index.html"), kind = KINDS[extname(path)]
  let body
  try { body = await readFile(new URL(`out${path}`, root)) } catch { return res.writeHead(404).end() }
  res.writeHead(200, { "Content-Type": kind ?? "application/octet-stream", "Cache-Control": "no-store" })
  // The page asks for it once, and again only when it must have the second half at once.
  if (!path.endsWith(".wasm") || asked++) return res.end(body)
  const page = await readFile(new URL(`out${path.replace(/[^/]*$/, "index.html")}`, root), "utf8"), [, end] = /halves: ?\[(\d+)/.exec(page)
  res.write(body.subarray(0, +end + 1))
  rest.then(() => res.end(body.subarray(+end + 1)), () => res.destroy())
})
await new Promise(done => server.listen(0, "127.0.0.1", done))
const site = `http://127.0.0.1:${server.address().port}/`
const browser = await chromium.launch()

async function open(path, options = {}, kept = false) {
  asked = 0
  const page = await (await browser.newContext({ viewport: { width: 420, height: 800 }, ...options })).newPage()
  page.on("pageerror", err => { throw err })
  await page.addInitScript(kept => {
    if (kept) localStorage.flodd = 1
    const put = CanvasRenderingContext2D.prototype.putImageData
    CanvasRenderingContext2D.prototype.putImageData = function (...given) { window.drawn = true; return put.apply(this, given) }
  }, kept)
  await page.goto(site + path)
  return page
}
// Where the button of `hello` is, and what it does.
const place = async page => { const b = await page.locator(".flodd-reader").getByRole("button", { name: "Add one" }).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }
const counts = page => page.waitForSelector(".flodd-reader >> text=Count: 1", { state: "attached" })

const tests = {}

for (const [name, options] of [["a phone", {}], ["a phone with a dark look and less movement", { colorScheme: "dark", reducedMotion: "reduce", deviceScaleFactor: 3 }], ["a wide window", { viewport: { width: 1280, height: 800 } }]]) {
  for (const app of ["tasks", "hello"]) tests[`${app} on ${name} shows its first frame without the second half`] = async () => {
    let go
    rest = new Promise(done => { go = done })
    const page = await open(`${app}/`, options)
    await page.waitForFunction(() => window.drawn)
    // It moves on, hears that nothing is saved, and still needs nothing else.
    await page.waitForTimeout(400)
    assert.equal(asked, 1)
    assert.equal(await page.locator("#first, .flodd-reader").count(), 0)
    go()
    await page.waitForSelector(".flodd-reader button", { state: "attached" })
    assert.equal(asked, 1)
  }
}

Object.assign(tests, {
  async "a tap that comes before the second half is not lost"() {
    rest = Promise.resolve()
    const at = await place(await open("hello/"))
    // Also where no ready-made first picture waits for it.
    for (const kept of [false, true]) {
      let go
      rest = new Promise(done => { go = done })
      const page = await open("hello/", {}, kept)
      await page.waitForFunction(() => window.drawn)
      await page.waitForTimeout(200)
      await page.mouse.click(...at)
      go()
      await counts(page)
    }
  },

  async "a screen that the build has not seen waits for the second half"() {
    let go
    rest = new Promise(done => { go = done })
    const page = await open("tasks/#task/2")
    await page.waitForTimeout(400)
    assert.equal(await page.evaluate(() => window.drawn), undefined)
    go()
    await page.waitForSelector(".flodd-reader >> role=heading[name='Task']", { state: "attached" })
    assert.equal(asked, 1)
  },

  // Whatever the build did not foresee works the same, but the page waits for it.
  async "a function that the first half lacks is there when it is called"() {
    await writeFile(new URL("out/none.used", root), new Uint8Array(1024))
    execFileSync("sh", ["tools/flodd", "halves", "out/hello.wasm", "out/none.used", "out/none.wasm"], { cwd: root })
    execFileSync("sh", ["tools/flodd", "page", "hello", "out/none.wasm", "out/none/"], { cwd: root, env: { ...process.env, DEVICE: "" } })
    rest = new Promise(() => {})
    const page = await open("none/")
    await page.waitForFunction(() => window.drawn)
    assert.equal(asked, 2)
    rest = Promise.resolve()
    const again = await open("none/")
    await again.mouse.click(...await place(again))
    await counts(again)
  },

  async "a browser that starts no large module at once gets both halves"() {
    rest = Promise.resolve()
    asked = 0
    const page = await (await browser.newContext({ viewport: { width: 420, height: 800 } })).newPage()
    page.on("pageerror", err => { throw err })
    await page.addInitScript(() => { for (const name of ["Module", "Instance"]) WebAssembly[name] = function () { throw new RangeError("too large") } })
    await page.goto(`${site}hello/`)
    await page.mouse.click(...await place(page))
    await counts(page)
  },

  async "a second half that never comes is said"() {
    let fail
    rest = new Promise((_, no) => { fail = no })
    const page = await open("hello/")
    await page.waitForFunction(() => window.drawn)
    fail()
    await page.waitForFunction(() => document.body.textContent.includes("could not start"))
  },
})

let failed = 0
for (const [name, run] of Object.entries(tests).filter(([name]) => name.includes(process.argv[2] ?? ""))) {
  try { await run(); console.log("ok  ", name) } catch (err) { failed++; console.log("FAILED ", name); console.log(err) }
}
await browser.close()
server.close()
process.exit(failed ? 1 : 0)
