// `flodd serve FOLDER --pace` says how long the pictures of a built app take, and changes nothing without that word:
//   platform/web/build.sh fox && NODE_PATH=$(npm root -g) node platform/web/tests/pace_test.mjs
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const root = new URL("../../../", import.meta.url)
const browser = await chromium.launch({ channel: "chromium", args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] })

/// Opens the app and answers the first line that fits, or what was said when none came.
async function serve(words, line, seconds) {
  const server = spawn("./flodd", ["serve", "out/fox", "0", ...words], { cwd: root, stdio: ["ignore", "pipe", "inherit"] })
  let said = ""
  const heard = (what, ms) => new Promise(done => {
    const look = () => { const found = what.exec(said); if (found) done(found[0]) }
    server.stdout.on("data", part => { said += part; look() })
    setTimeout(() => done(""), ms)
    look()
  })
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } })
  page.on("pageerror", err => { throw err })
  // The chip that the processor plays counts as a real one.
  await page.addInitScript(() => {
    const get = WebGL2RenderingContext.prototype.getParameter
    WebGL2RenderingContext.prototype.getParameter = function (name) { return name === 0x9246 || name === this.RENDERER ? "a chip" : get.call(this, name) }
  })
  await page.goto(await heard(/http:\S+\//, 20000))
  const got = await heard(line, seconds * 1000), html = await (await page.request.get(page.url())).text()
  // What another page says is one short line of plain letters.
  await page.request.post(new URL("/pace", page.url()).href, { data: "\u001b[31mred\n" + "x".repeat(900) })
  const red = await heard(/red.*/, 500)
  await page.close()
  server.kill()
  return { got, html, red }
}

const measured = await serve(["--pace"], /.* pictures a second.*/, 30)
assert.match(measured.got, /^[\d.]+ pictures a second, \d+ late \| script [\d.]+ ms, slowest 1 % [\d.]+ ms \|.* [\d,]+ calls with [\d,]+ faces and [\d,]+ KB \| 640 x 400$/)
assert.match(measured.html, /<head><script src="\/pace\.js">/)
assert.ok(measured.red.length > 300 && measured.red.length < 400, measured.red)
const plain = await serve([], /pictures a second/, 1)
assert.equal(plain.got + plain.red, "")
assert.ok(!plain.html.includes("pace.js"))
await browser.close()
console.log(`ok: ${measured.got}`)
