// Runs the code of an app in the browser, gives an app pushes, as a push service would, and plays a belt with Bluetooth.
//   examples/tasks/web/build.sh code && examples/tasks/web/build.sh remote && examples/tasks/web/build.sh nearby && NODE_PATH=$(npm root -g) node examples/tasks/web/call_test.mjs
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname } from "node:path"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const KINDS = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".fonts": "application/octet-stream" }
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname.replace(/\/$/, "/index.html")
  try {
    const body = await readFile(new URL(`../../../out${path}`, import.meta.url))
    res.writeHead(200, { "Content-Type": KINDS[extname(path)] }).end(body)
  } catch { res.writeHead(404).end() }
})
await new Promise(done => server.listen(0, "127.0.0.1", done))
const home = `http://127.0.0.1:${server.address().port}`
const browser = await chromium.launch({ channel: "chromium" })

async function open(app, before, permissions = []) {
  const context = await browser.newContext({ viewport: { width: 420, height: 800 }, permissions })
  const page = await context.newPage()
  page.on("pageerror", err => { throw err })
  if (before) await page.addInitScript(before)
  await page.goto(`${home}/${app}/`)
  const reader = page.locator(".flodd-reader"), get = name => reader.getByRole("button", { name, exact: true })
  return {
    context, page,
    tap: async name => { await get(name).waitFor({ state: "attached" }); const b = await get(name).boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2) },
    says: text => reader.getByText(text, { exact: typeof text === "string" }).first().waitFor({ state: "attached", timeout: 5000 }),
  }
}

const battery = () => {
  const one = Object.assign(new EventTarget(), { level: 0.5 })
  navigator.getBattery = async () => one
  window.drain = level => { one.level = level; one.dispatchEvent(new Event("levelchange")) }
}

const tests = {
  async "code answers once, follows and stops"() {
    const { page, tap, says } = await open("code", battery)
    await tap("Ask")
    await says("50 percent")
    await page.evaluate(() => drain(0.4))
    await tap("Follow")
    await says("40 percent")
    await page.evaluate(() => drain(0.3))
    await says("30 percent")
    await tap("Stop")
    await page.evaluate(() => drain(0.2))
    await tap("Turn it around")
    await says("ddolF")
    await says("30 percent")
    await tap("Ask nobody")
    await says("Not known here")
  },
  async "a push is a notification, or reaches the app that somebody looks at"() {
    const subscribe = () => {
      let now = null
      PushManager.prototype.getSubscription = async () => now
      PushManager.prototype.subscribe = async ({ applicationServerKey: key, userVisibleOnly }) => now = {
        options: { applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)).buffer },
        toJSON: () => ({ endpoint: "https://push.example/1", visible: userVisibleOnly }), unsubscribe: async () => { now = null; return true },
      }
    }
    const { context, page, tap, says } = await open("remote", subscribe, ["notifications"])
    await tap("Turn on")
    await says('Subscribed: {"endpoint":"https://push.example/1","visible":true}')
    const lab = await context.newCDPSession(page)
    let worker
    lab.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => { worker = registrations[0]?.registrationId ?? worker })
    await lab.send("ServiceWorker.enable")
    while (!worker) await new Promise(done => setTimeout(done, 50))
    const push = data => lab.send("ServiceWorker.deliverPushMessage", { origin: home, registrationId: worker, data: JSON.stringify(data) })
    const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(n => [n.title, n.body, n.tag, n.data]))
    await push({ title: "Seen" })
    await says('A push came: {"title":"Seen"}')
    assert.deepEqual(await shown(), [])
    await tap("Turn off")
    await says("No more pushes")
    // Nobody looks at the app now. Only the worker is left.
    const [sw] = context.serviceWorkers()
    await page.goto(`${home}/code/`)
    await push({ title: "Milk", text: "Until six", address: "notes/7", tag: "milk" })
    let notes = []
    for (let i = 0; i < 50 && !notes.length; i++) {
      await new Promise(done => setTimeout(done, 100))
      notes = await sw.evaluate(async () => (await registration.getNotifications()).map(n => [n.title, n.body, n.tag, n.data]))
    }
    assert.deepEqual(notes, [["Milk", "Until six", "milk", "notes/7"]])
  },
  async "a belt nearby is found, read, written and followed, one order at a time"() {
    const belt = () => {
      window.log = []
      let busy = false
      const order = async (name, value) => {
        if (busy) throw new DOMException("GATT operation already in progress.", "NetworkError")
        busy = true
        await new Promise(done => setTimeout(done, 20))
        busy = false
        log.push(name)
        return value
      }
      const view = (...all) => new DataView(new Uint8Array([9, ...all]).buffer, 1)
      const device = Object.assign(new EventTarget(), { id: "b1", name: "Belt" })
      const beats = Object.assign(new EventTarget(), { startNotifications: () => order("start"), stopNotifications: () => order("stop") })
      const all = { 0x2a37: beats, 0x2a19: { readValue: () => order("read", view(80)) }, 0x2a39: { properties: { write: true }, writeValueWithResponse: data => order("write " + data) } }
      device.gatt = {
        connected: false, async connect() { await order("connect"); this.connected = true },
        async getPrimaryService(service) { log.push(service.toString(16)); return { async getCharacteristic(id) { return all[id] } } },
      }
      window.beat = (...bytes) => { beats.value = view(...bytes); beats.dispatchEvent(new Event("characteristicvaluechanged")) }
      window.lose = () => { device.gatt.connected = false; device.dispatchEvent(new Event("gattserverdisconnected")) }
      let asked = 0
      Object.defineProperty(navigator, "bluetooth", { value: { async requestDevice(what) {
        if (!asked++) throw new DOMException("User cancelled", "NotFoundError")
        log.push(JSON.stringify(what))
        return device
      } } })
    }
    const { page, tap, says } = await open("nearby", belt)
    await tap("Find a belt")
    await says("Refused or closed")
    await tap("Find a belt")
    await says("Found Belt")
    await tap("Battery")
    await tap("Follow")
    await says("Battery: 80 percent")
    await page.waitForFunction(() => log.includes("start"))
    await page.evaluate(() => beat(0, 71))
    await says("71 beats per minute")
    await page.evaluate(() => beat(1, 4, 1))
    await says("260 beats per minute")
    await tap("Count from zero")
    await says("The belt counts from zero")
    await tap("Stop")
    await says("Stopped")
    await page.waitForFunction(() => log.includes("stop"))
    assert.deepEqual(await page.evaluate(() => log), ['{"filters":[{"services":[6157]}],"optionalServices":[6157,6159]}', "connect", "180f", "read", "180d", "start", "180d", "write 1", "stop"])
    await tap("Follow")
    await page.waitForFunction(() => log.filter(one => one === "start").length === 2)
    await page.evaluate(() => lose())
    await says("Out of reach")
  },
  async "a person can say no to pushes"() {
    const { tap, says } = await open("remote", () => { Notification.requestPermission = async () => "denied" })
    await tap("Turn on")
    await says("Refused or closed")
  },
}

let failed = 0
for (const [name, test] of Object.entries(tests)) {
  try { await test(); console.log("ok:", name) } catch (err) { failed++; console.error("FAILED:", name, "\n", err) }
}
await browser.close()
server.close()
process.exitCode = failed ? 1 : 0
