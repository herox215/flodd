// Opens the finished websites of examples that no other test uses, and sees that each shows something and reports no error.
//   platform/web/build.sh report && NODE_PATH=$(npm root -g) node platform/web/tests/open_test.mjs report...
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { extname } from "node:path"
const { chromium } = createRequire(import.meta.url)("playwright")

const KINDS = { ".html": "text/html", ".wasm": "application/wasm", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" }
const root = new URL("../../../out/", import.meta.url)
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname.slice(1).replace(/\/$/, "/index.html")
  const body = await readFile(new URL(path, root)).catch(() => null)
  if (body) res.writeHead(200, { "Content-Type": KINDS[extname(path)] ?? "application/octet-stream" }).end(body); else res.writeHead(404).end()
})
await new Promise(done => server.listen(0, "127.0.0.1", done))
const site = `http://127.0.0.1:${server.address().port}/`
const browser = await chromium.launch()
// What an app asks for from the network is not there, which says nothing about the app.
const outside = /net::ERR|Failed to load resource|CORS|status of/
for (const app of process.argv.slice(2)) {
  for (const colorScheme of ["light", "dark"]) {
    const page = await browser.newPage({ viewport: { width: 400, height: 800 }, colorScheme }), wrong = []
    page.on("pageerror", e => wrong.push(e.message))
    page.on("console", m => { if (m.type() === "error" && !outside.test(m.text())) wrong.push(m.text()) })
    page.on("requestfailed", r => { if (r.url().startsWith(site)) wrong.push(`${r.url()}: ${r.failure().errorText}`) })
    // The ready-made first picture is there without the app, and before any module runs.
    await page.addInitScript(() => document.addEventListener("readystatechange", () => { for (const e of document.querySelectorAll("*")) e.readyMade = true }, { once: true }))
    await page.goto(`${site}${app}/`)
    // What the app made itself: the list for screen readers.
    await page.waitForFunction(() => document.querySelector(".flodd-reader *") || [...document.querySelectorAll("main *, body > div *")].some(e => !e.readyMade), null, { timeout: 20_000 })
      .catch(() => assert.fail(`${app} shows nothing in a ${colorScheme} look. ${wrong.join("\n")}`))
    await page.waitForTimeout(1000)
    assert.deepEqual(wrong, [], `${app} in a ${colorScheme} look`)
    await page.close()
  }
  console.log(`${app} opens`)
}
await browser.close()
server.close()
