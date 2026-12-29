// Uses the example `notes` with its database in a browser: keeps notes, in several tabs, and loads SQLite only when it is needed.
//   examples/tasks/web/build.sh notes && NODE_PATH=$(npm root -g) node examples/tasks/web/database_test.mjs
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname } from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
const { chromium } = createRequire(import.meta.url)("playwright")

const KINDS = { ".html": "text/html", ".wasm": "application/wasm", ".fonts": "application/octet-stream", ".js": "text/javascript" }
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname.replace(/\/$/, "/index.html")
  try {
    const body = await readFile(new URL(`../../../out/notes${path}`, import.meta.url))
    res.writeHead(200, { "Content-Type": KINDS[extname(path)] }).end(body)
  } catch { res.writeHead(404).end() }
})
await new Promise(done => server.listen(0, "127.0.0.1", done))
const site = `http://127.0.0.1:${server.address().port}/`
const browser = await chromium.launch()

async function open(context, address = site) {
  const page = await context.newPage(), said = []
  page.on("pageerror", err => { throw err })
  page.on("console", m => m.text().includes("GL Driver") || said.push(m.text()))
  await page.goto(address)
  const app = page.locator(".flodd-reader")
  const shows = text => app.getByText(text, { exact: true }).first().waitFor({ state: "attached", timeout: 10000 })
  await app.getByRole("button", { name: "Add 10,000" }).waitFor({ state: "attached" })
  const write = async (field, text) => { await app.getByRole("textbox", { name: field }).focus(); await page.keyboard.type(text) }
  return { page, said, shows, write, app, add: async text => { await write("New note", text); await page.keyboard.press("Enter") } }
}

const tests = {
  async "notes stay after a reload, with quotes and emoji"() {
    const context = await browser.newContext(), one = await open(context)
    await one.shows("0 shown of 0")
    await one.add("it's 😀 \"here\"")
    await one.shows("1 shown of 1")
    await one.page.reload()
    await one.shows("1 shown of 1")
    await one.shows("it's 😀 \"here\"")
    assert.deepEqual(one.said, [])
  },
  async "ten thousand notes are searched while typing"() {
    const one = await open(await browser.newContext())
    await one.app.getByRole("button", { name: "Add 10,000" }).click({ force: true })
    await one.shows("500 shown of 10000")
    await one.write("Search", "NUMBER 9999")
    await one.shows("1 shown of 10000")
    assert.deepEqual(one.said, [])
  },
  async "tabs take turns with one database"() {
    const context = await browser.newContext()
    const tabs = [await open(context), await open(context), await open(context)]
    for (const tab of tabs) await tab.shows("0 shown of 0")
    // All at once, several times.
    for (let round = 0; round < 3; round++) await Promise.all(tabs.map(tab => tab.page.evaluate(() => 0)))
    for (let i = 0; i < 6; i++) await tabs[i % 3].add(`note ${i}`)
    await tabs[2].shows("6 shown of 6")
    await tabs[0].write("Search", "note")
    await tabs[0].shows("6 shown of 6")
    // A tab that is closed lets go at once.
    await tabs[0].page.close()
    await tabs[1].add("last")
    await tabs[1].shows("7 shown of 7")
    for (const tab of tabs) assert.deepEqual(tab.said, [])
  },
  async "a full disk loses only the change that did not fit"() {
    const one = await open(await browser.newContext()), { origin } = new URL(site)
    await one.add("first")
    await one.shows("1 shown of 1")
    const tools = await one.page.context().newCDPSession(one.page)
    const { usage } = await tools.send("Storage.getUsageAndQuota", { origin })
    await tools.send("Storage.overrideQuotaForOrigin", { origin, quotaSize: usage + 100000 })
    await one.app.getByRole("button", { name: "Add 10,000" }).click({ force: true })
    await one.shows("The database could not be read or written")
    assert(one.said.length > 0)
    await tools.send("Storage.overrideQuotaForOrigin", { origin })
    await one.add("second")
    await one.shows("2 shown of 2")
    await one.page.reload()
    await one.shows("2 shown of 2")
  },
  async "the single file has it all in it"() {
    const one = await open(await browser.newContext(), "file://" + fileURLToPath(new URL("../../../out/notes.html", import.meta.url)))
    await one.shows("0 shown of 0")
    await one.add("here")
    await one.shows("1 shown of 1")
  },
}

let failed = 0
for (const [name, test] of Object.entries(tests)) {
  try { await test(); console.log("ok:", name) } catch (err) { failed++; console.log("FAILED:", name, "\n", err) }
}
await browser.close()
server.close()
process.exitCode = failed ? 1 : 0
