// Talks to a server that answers in pieces, with the built example.
//   examples/tasks/web/build.sh chat && NODE_PATH=$(npm root -g) node examples/tasks/web/chat_test.mjs
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname } from "node:path"
import { createRequire } from "node:module"
import { assistant, ANSWER } from "./assistant.mjs"
const { chromium } = createRequire(import.meta.url)("playwright")

const KINDS = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".fonts": "application/octet-stream" }
const root = new URL("../../../", import.meta.url)
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname.replace(/\/$/, "/index.html")
  try {
    const body = await readFile(new URL(`out${path}`, root))
    res.writeHead(200, { "Content-Type": KINDS[extname(path)] }).end(body)
  } catch { res.writeHead(404).end() }
})
const { server: other, heard } = assistant()
await new Promise(done => other.listen(0, "127.0.0.1", done))
const came = path => heard.findLast(one => one.path === path)
const there = `http://127.0.0.1:${other.address().port}`
await new Promise(done => server.listen(0, "127.0.0.1", done))
const browser = await chromium.launch({ channel: "chromium" })

async function open(way) {
  const context = await browser.newContext({ viewport: { width: 420, height: 800 } })
  const page = await context.newPage()
  page.on("pageerror", err => { throw err })
  await page.goto(`http://127.0.0.1:${server.address().port}/chat/#${there}/${way}`)
  const reader = page.locator(".flodd-reader")
  const field = reader.getByRole("textbox")
  await field.waitFor({ state: "attached" })
  return {
    context, page,
    ask: async text => { const b = await field.boundingBox(); await page.mouse.click(b.x + 40, b.y + b.height / 2); await page.keyboard.type(text); await page.keyboard.press("Enter") },
    tap: async name => { const b = await reader.getByRole("button", { name, exact: true }).boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2) },
    says: text => reader.getByText(text).first().waitFor({ state: "attached", timeout: 5000 }),
    has: name => reader.getByRole("button", { name, exact: true }).waitFor({ state: "attached", timeout: 5000 }),
    text: () => reader.innerText(),
  }
}

const tests = {
  async "an answer appears while it arrives, and the page stays at its end"() {
    const { page, ask, says, has, text } = await open("chat")
    await ask("Hi")
    await says("Käse is good 🧀.")
    await has("Stop")
    assert.ok(!(await text()).includes(`Line ${ANSWER}`), "not all of it is here yet")
    await says(`Line ${ANSWER}`)
    await has("Send")
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
    assert.deepEqual(JSON.parse(came("/chat").body), [{ mine: true, text: "Hi" }])
    assert.equal(came("/chat").type, "application/json")
    assert.ok(!came("/chat").closed)
  },
  async "no letter breaks when each byte comes alone"() {
    const { ask, says } = await open("bytes")
    await ask("Hi")
    await says("Käse is good 🧀.")
    await says(`Line ${ANSWER}`)
  },
  async "a stopped answer hangs up"() {
    const { ask, says, tap, has } = await open("slow")
    await ask("Hi")
    await says("Wait")
    await tap("Stop")
    await has("Send")
    for (let i = 0; !came("/slow").closed && i < 50; i++) await new Promise(done => setTimeout(done, 20))
    assert.ok(came("/slow").closed)
  },
  async "a broken answer says so and keeps what came"() {
    const { ask, says, has } = await open("broken")
    await ask("Hi")
    await says("The connection is gone")
    await says("Käse is")
    await has("Send")
  },
  async "a server that has no time says so"() {
    const { ask, says } = await open("busy")
    await ask("Hi")
    await says("The server says 429")
  },
}

let failed = 0
await Promise.all(Object.entries(tests).map(async ([name, test]) => {
  try { await test(); console.log("ok  ", name) } catch (err) { failed++; console.log("FAIL", name, "\n", err) }
}))
await browser.close()
server.close()
other.closeAllConnections()
other.close()
process.exit(failed ? 1 : 0)
