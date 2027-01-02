// Picks a file, copies, plays a tone, uses shortcuts, keeps the screen on and talks to a server with the built example.
//   platform/web/build.sh gear && NODE_PATH=$(npm root -g) node platform/web/tests/gear_test.mjs
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname } from "node:path"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const KINDS = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".fonts": "application/octet-stream", ".txt": "text/plain" }
const root = new URL("../../../", import.meta.url)
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname.replace(/\/$/, "/index.html")
  try {
    const body = await readFile(new URL(`out${path}`, root))
    res.writeHead(200, { "Content-Type": KINDS[extname(path)] }).end(body)
  } catch { res.writeHead(404).end() }
})
// The smallest web socket that says back what it hears. `lines` are the open ones.
const lines = new Set()
server.on("upgrade", (req, line) => {
  const key = createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64")
  line.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`)
  lines.add(line)
  line.on("close", () => lines.delete(line)).on("error", () => {})
  line.on("data", all => {
    for (let at = 0; at < all.length; ) {
      const kind = all[at] & 15, size = all[at + 1] & 127, mask = all.subarray(at + 2, at + 6)
      const body = all.subarray(at + 6, at + 6 + size).map((b, i) => b ^ mask[i % 4])
      line.write(Buffer.concat([Buffer.from([0x80 | kind, size]), body]))
      if (kind === 8) line.end()
      at += 6 + size
    }
  })
})
await new Promise(done => server.listen(0, "127.0.0.1", done))
const port = server.address().port
const browser = await chromium.launch({ channel: "chromium", args: ["--autoplay-policy=user-gesture-required"] })

async function open(address = "", before) {
  const context = await browser.newContext({ viewport: { width: 420, height: 800 }, permissions: ["clipboard-read", "clipboard-write"] })
  const page = await context.newPage()
  page.on("pageerror", err => { throw err })
  if (before) await page.addInitScript(before)
  await page.goto(`http://127.0.0.1:${port}/gear/${address}`)
  const get = name => page.locator(".flodd-reader").getByRole("button", { name, exact: true })
  await get("Copy").waitFor({ state: "attached" })
  return {
    context, page,
    tap: async name => { const b = await get(name).boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2) },
    says: text => page.locator(".flodd-reader").getByText(text, { exact: true }).first().waitFor({ state: "attached", timeout: 5000 }),
  }
}

const tests = {
  async "a file comes with its name and type"() {
    const { page, tap, says } = await open()
    const picker = page.waitForEvent("filechooser")
    await tap("Choose a file")
    await (await picker).setFiles({ name: "list.csv", mimeType: "text/csv", buffer: Buffer.from("a;b\n1;2") })
    await says("list.csv: 7 bytes, text/csv")
  },
  async "a file of the app is loaded when it asks for it"() {
    const { page, tap, says } = await open()
    const loaded = () => page.evaluate(() => performance.getEntriesByType("resource").filter(e => /fox\.[0-9a-f]+\.txt$/.test(e.name)).length)
    assert.equal(await loaded(), 0)
    await tap("Read a file")
    await says("8 lines in fox.txt")
    assert.equal(await loaded(), 1)
  },
  async "a text gets to the clipboard"() {
    const { page, tap, says } = await open()
    await tap("Copy")
    await says("Copied")
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "Flodd ä 🙂")
  },
  async "a tone plays to its end, or until it is stopped"() {
    const { page, tap, says } = await open()
    await tap("Play a tone")
    await says("Playing")
    await says("Played")
    await tap("Play a tone")
    await tap("Stop it")
    await says("Stopped")
    await page.waitForTimeout(500)
    await says("Stopped")
  },
  async "short sounds go through one speaker, which rests after a while"() {
    const { page, tap, says } = await open("", () => {
      window.audios = 0
      window.speakers = []
      window.sources = 0
      const play = HTMLMediaElement.prototype.play, Speaker = AudioContext, source = AudioContext.prototype.createBufferSource
      HTMLMediaElement.prototype.play = function () { audios++; return play.call(this) }
      AudioContext.prototype.createBufferSource = function () { sources++; return source.call(this) }
      window.AudioContext = class extends Speaker { constructor() { super(); speakers.push(this) } }
      // The ten seconds until it rests are one here.
      const later = setTimeout
      window.setTimeout = (run, ms, ...more) => later(run, ms === 10000 ? 1000 : ms, ...more)
    })
    const counts = () => page.evaluate(() => [speakers.length, sources, audios, speakers[0]?.state])
    for (let n = 1; n <= 3; n++) {
      await tap("Play a tone")
      await says("Played")
      await tap("Copy")
      await says("Copied")
    }
    const [speakers, sources, audios] = await counts()
    // The first comes before the browser lets the speaker start, and may need an <audio>.
    assert.deepEqual([speakers, sources + audios], [1, 3])
    assert(audios <= 1, `${audios} sounds had an <audio> of their own`)
    await page.waitForFunction(() => window.speakers[0].state === "suspended", null, { timeout: 5000 })
    await tap("Play a tone")
    await says("Playing")
    await says("Played")
  },
  async "a sound comes from one side, is higher, and changes while it plays"() {
    const { page, tap, says } = await open("", () => {
      window.made = []
      for (const kind of ["createGain", "createStereoPanner", "createBufferSource"]) {
        const make = AudioContext.prototype[kind]
        AudioContext.prototype[kind] = function () { const node = make.call(this); (made[kind] ??= []).push(node); return node }
      }
    })
    // The first may come before the browser lets the speaker start.
    await tap("Play a tone")
    await says("Played")
    await tap("Fly past")
    await says("Flies past")
    const now = () => page.evaluate(() => [made.createGain.at(-1).gain.value, made.createStereoPanner.at(-1).pan.value, made.createBufferSource.at(-1).playbackRate.value])
    await page.waitForFunction(() => made.createStereoPanner?.length)
    const [, left, high] = await now()
    assert(left < -.5 && high > 1.1, `${left} ${high}`)
    await says("Flew past")
    const [, right, low] = await now()
    assert(right > .8 && low < 1, `${right} ${low}`)
  },
  async "shortcuts reach the app, and other keys do not"() {
    const { page, says } = await open()
    for (const [keys, said] of [["Control+k", "Mod+K"], ["Control+Shift+S", "Mod+Shift+S"], ["Shift+?", "?"], ["ArrowUp", "Up"]]) {
      await page.keyboard.press("j")
      await page.keyboard.press(keys)
      await says(`Pressed ${said}`)
    }
    await page.keyboard.press("j")
    await page.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "л", code: "KeyK", ctrlKey: true, bubbles: true, cancelable: true })))
    await says("Pressed Mod+K")
  },
  async "the phone trembles and the screen stays on until the app lets go"() {
    const { page, tap } = await open("", () => {
      window.did = []
      navigator.vibrate = how => window.did.push(["tremble", ...how])
      navigator.wakeLock.request = async () => { window.did.push(["hold"]); return { release: () => window.did.push(["let go"]) } }
    })
    await tap("Tick")
    await tap("Wrong")
    const box = await page.locator(".flodd-reader").getByRole("switch").boundingBox()
    for (let i = 0; i < 2; i++) { await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await page.waitForTimeout(50) }
    assert.deepEqual(await page.evaluate(() => window.did), [["tremble", 8], ["tremble", 40, 60, 40], ["hold"], ["let go"]])
  },
  async "the app takes the whole screen and gives it back"() {
    const { page, tap } = await open()
    await tap("Whole screen")
    await page.waitForFunction(() => document.fullscreenElement)
    await tap("Leave the whole screen")
    await page.waitForFunction(() => !document.fullscreenElement)
  },
  async "the network and the person come back"() {
    const { context, page, tap, says } = await open()
    await context.setOffline(true)
    await tap("When online")
    await page.waitForTimeout(100)
    await says("Nothing yet")
    await context.setOffline(false)
    await says("Online")
    for (const hidden of [true, false]) await page.evaluate(h => {
      Object.defineProperty(document, "hidden", { value: h, configurable: true })
      document.dispatchEvent(new Event("visibilitychange"))
    }, hidden)
    await says("Back again")
  },
  async "a line stays open and tells when it closes"() {
    const { tap, says } = await open(`#ws://127.0.0.1:${port}/line`)
    await tap("Say hello")
    await tap("Call")
    await says("Open")
    await tap("Say hello")
    await says("Heard 3 bytes")
    for (const line of lines) line.destroy()
    await says("Closed: No connection")
    await tap("Call")
    await says("Open")
    await tap("Hang up")
    await says("Closed")
    await new Promise(done => setTimeout(done, 200))
    assert.equal(lines.size, 0)
  },
}

let bad = 0
await Promise.all(Object.entries(tests).map(async ([name, test]) => {
  try { await test(); console.log(`ok   ${name}`) } catch (err) { bad++; console.log(`FAIL ${name}\n${err.stack}`) }
}))
await browser.close()
server.close()
process.exit(bad ? 1 : 0)
