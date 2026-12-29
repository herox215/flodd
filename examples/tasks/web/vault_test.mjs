// Keeps a secret, signs in at a server and records the browser's own test tone with the built example.
//   examples/tasks/web/build.sh vault && NODE_PATH=$(npm root -g) node examples/tasks/web/vault_test.mjs
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname } from "node:path"
import { createRequire } from "node:module"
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
// Another site that signs in at once, forgets the state, or waits for the person.
const other = createServer((req, res) => {
  const ask = new URL(req.url, "http://x"), get = name => ask.searchParams.get(name)
  asked.push(Object.fromEntries(ask.searchParams))
  if (ask.pathname === "/slow") return res.writeHead(200, { "Content-Type": "text/html" }).end("Who are you?")
  res.writeHead(302, { Location: `${get("redirect_uri")}?code=a%20b&state=${ask.pathname === "/wrong" ? "x" : get("state")}` }).end()
})
const asked = []
await new Promise(done => other.listen(0, "127.0.0.1", done))
const there = `http://localhost:${other.address().port}`
await new Promise(done => server.listen(0, "127.0.0.1", done))
const port = server.address().port
const browser = await chromium.launch({ channel: "chromium", args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] })

async function open(address = "", before, more) {
  const context = await browser.newContext({ viewport: { width: 420, height: 800 }, ...more })
  const page = await context.newPage()
  page.on("pageerror", err => { throw err })
  if (before) await page.addInitScript(before)
  await page.goto(`http://127.0.0.1:${port}/vault/${address}`)
  const get = name => page.locator(".flodd-reader").getByRole("button", { name, exact: true })
  await get("Keep it").waitFor({ state: "attached" })
  return {
    context, page,
    tap: async name => { const b = await get(name).boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2) },
    says: text => page.locator(".flodd-reader").getByText(text, { exact: true }).first().waitFor({ state: "attached", timeout: 5000 }),
  }
}

const tests = {
  async "a secret stays, encrypted, and can be forgotten"() {
    const { page, tap, says } = await open()
    await tap("Read it")
    await says("There is none")
    await tap("Keep it")
    await says("Kept")
    await page.reload()
    await page.locator(".flodd-reader").getByRole("button", { name: "Read it", exact: true }).waitFor({ state: "attached" })
    await tap("Read it")
    await says("The secret is Sesame ä")
    const [stored, readable] = await page.evaluate(() => new Promise(done => {
      indexedDB.open("flodd-secrets").onsuccess = ev => {
        const bytes = ev.target.result.transaction("bytes").objectStore("bytes")
        bytes.get("=token").onsuccess = one => bytes.get("\0key").onsuccess = key =>
          done([new TextDecoder().decode(one.target.result.data), key.target.result.extractable])
      }
    }))
    assert(!stored.includes("Sesame"))
    assert.equal(readable, false)
    await tap("Forget it")
    await tap("Read it")
    await says("There is none")
  },
  async "signing in comes back with the code"() {
    const { context, tap, says } = await open(`#${there}/in`)
    asked.length = 0
    await tap("Sign in")
    await says(`Signed in with a b, 43 signs to verify, back at http://127.0.0.1:${port}/vault/`)
    assert.equal(asked[0].redirect_uri, `http://127.0.0.1:${port}/vault/`)
    assert.match(asked[0].code_challenge, /^[\w-]{43}$/)
    assert.equal(context.pages().length, 1)
  },
  async "a wrong state counts for nothing, and the person can close the page"() {
    const wrong = await open(`#${there}/wrong`)
    await wrong.tap("Sign in")
    await wrong.says("Not possible here")
    const { page, tap, says } = await open(`#${there}/slow`)
    const popup = page.waitForEvent("popup")
    await tap("Sign in")
    const asks = await popup
    await asks.getByText("Who are you?").waitFor()
    await says("Nothing yet")
    await asks.close()
    await says("Refused or closed")
  },
  async "a browser cannot prove who it is"() {
    const { tap, says } = await open()
    await tap("Is it me?")
    await says("Not possible here")
  },
  async "a recording is heard again, or thrown away"() {
    const { page, tap, says } = await open()
    await tap("Record")
    await says("Recording")
    await page.waitForTimeout(700)
    await tap("Finish")
    const said = page.locator(".flodd-reader").getByText(/^Heard \d{3,} bytes of audio\/(webm|mp4)$/).first()
    await said.waitFor({ state: "attached", timeout: 5000 })
    await tap("Play it")
    await says("Played")
    await tap("Record")
    await page.waitForTimeout(300)
    await tap("Throw away")
    await tap("Finish")
    await page.waitForTimeout(300)
    await says("Thrown away")
  },
  async "nothing is recorded when it is over before the person allows it"() {
    const { page, tap, says } = await open("", () => {
      const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      window.tracks = []
      navigator.mediaDevices.getUserMedia = async how => {
        await new Promise(done => { window.allow = done })
        const heard = await ask(how)
        window.tracks.push(...heard.getTracks())
        return heard
      }
    })
    await tap("Record")
    await says("Recording")
    await tap("Finish")
    await says("Refused or closed")
    await page.evaluate(() => window.allow())
    await page.waitForFunction(() => window.tracks.length && window.tracks.every(t => t.readyState === "ended"))
  },
  async "without a microphone there is an answer"() {
    const { tap, says } = await open("", () => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("no", "NotAllowedError") } })
    await tap("Record")
    await says("Refused or closed")
  },
}

let bad = 0
await Promise.all(Object.entries(tests).map(async ([name, test]) => {
  try { await test(); console.log(`ok   ${name}`) } catch (err) { bad++; console.log(`FAIL ${name}\n${err.stack}`) }
}))
await browser.close()
server.close()
other.close()
process.exit(bad ? 1 : 0)
