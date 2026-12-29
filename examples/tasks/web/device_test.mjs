// Shares, chooses photos, notifies, locates and scans with the built example. The system's own dialogs and the camera are played,
// the rest is real.
//   examples/tasks/web/build.sh device && NODE_PATH=$(npm root -g) node examples/tasks/web/device_test.mjs
import assert from "node:assert/strict"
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
await new Promise(done => server.listen(0, "127.0.0.1", done))
const site = `http://127.0.0.1:${server.address().port}/`
// The old headless mode has no notifications.
const browser = await chromium.launch({ channel: "chromium" })

async function open({ path = "device/", permissions = [], before } = {}) {
  const context = await browser.newContext({ viewport: { width: 420, height: 800 }, permissions })
  const page = await context.newPage()
  page.on("pageerror", err => { throw err })
  if (before) await page.addInitScript(before)
  await page.goto(site + path)
  const get = name => page.locator(".flodd-reader").getByRole("button", { name, exact: true })
  await get("Share").waitFor({ state: "attached" })
  return {
    context, page,
    tap: async name => { const b = await get(name).boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2) },
    says: text => page.locator(".flodd-reader").getByText(text).first().waitFor({ state: "attached", timeout: 5000 }),
    notes: () => page.evaluate(async () => {
      const worker = await navigator.serviceWorker.getRegistration()
      return (await worker.getNotifications()).map(n => [n.tag, n.title, n.body, n.data])
    }),
  }
}

// A camera that sees a grey wall, and after `showCode` a code from the side.
const CODE = `
#######....#.##...#######
#.....#.####.##...#.....#
#.###.#.#####.#.#.#.###.#
#.###.#.#.#.#####.#.###.#
#.###.#..#..##..#.#.###.#
#.....#..#.#.##.#.#.....#
#######.#.#.#.#.#.#######
........#.#..............
#.....#.##...###.##..###.
###.....#...####...#####.
#.....###..#.###.#..##.##
.#..##...###..#.#.#..#..#
##...###....#...#.##....#
######.##.....###..#...#.
#..#..##.#####.###.###.##
#.###..##..#..#..#.#.##.#
#..#.##.##.#.##.#####.#..
........#.#.#...#...#....
#######..###....#.#.#...#
#.....#..##.#.#.#...#....
#.###.#.....#..######.###
#.###.#..##...#.###....##
#.###.#..#.##........##.#
#.....#..###....##.##...#
#######.#.#.###.#....#..#`.trim().split("\n")
const camera = `window.showCode = false
navigator.mediaDevices.getUserMedia = async () => {
  const pen = Object.assign(document.createElement("canvas"), { width: 1280, height: 720 }).getContext("2d"), code = ${JSON.stringify(CODE)}
  setInterval(() => {
    pen.resetTransform()
    pen.fillStyle = "#bbb"
    pen.fillRect(0, 0, 1280, 720)
    if (!showCode) return
    pen.setTransform(1, 0.4, -0.3, 0.8, 500, 100)
    pen.fillStyle = "#eee"
    pen.fillRect(0, 0, 330, 330)
    pen.fillStyle = "#222"
    code.forEach((row, y) => [...row].forEach((dot, x) => { if (dot === "#") pen.fillRect(40 + x * 10, 40 + y * 10, 10.5, 10.5) }))
  }, 50)
  const stream = pen.canvas.captureStream()
  window.track = stream.getTracks()[0]
  return stream
}`
const NOTE = ["milk", "Buy milk", "The shop closes at eight.", "milk"]
const share = answer => `navigator.canShare = () => true; navigator.share = async data => {
  if (!navigator.userActivation.isActive) throw new Error("no tap")
  window.shared = { ...data, files: data.files?.map(f => [f.name, f.type, f.size]) }; ${answer} }`

const tests = {
  async "the share sheet gets text, link and file"() {
    const { page, tap, says } = await open({ before: share("") })
    await tap("Share")
    await says("Done")
    assert.deepEqual(await page.evaluate(() => shared), { text: "Flodd is small.", url: "https://blood-lang.org/", files: undefined })
    await tap("Share a file")
    await page.waitForFunction(() => shared.files)
    assert.deepEqual(await page.evaluate(() => shared.files), [["list.txt", "text/plain", 11]])
  },
  async "closing the share sheet is told"() {
    const { tap, says } = await open({ before: share(`throw new DOMException("", "AbortError")`) })
    await tap("Share")
    await says("Refused or closed")
  },
  async "without a share sheet the text is copied and the file saved"() {
    const { page, tap, says } = await open({ permissions: ["clipboard-read", "clipboard-write"], before: "navigator.canShare = undefined" })
    await tap("Share")
    await says("Copied")
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "Flodd is small.\nhttps://blood-lang.org/")
    const [download] = await Promise.all([page.waitForEvent("download"), tap("Share a file")])
    await says("Saved")
    assert.equal(download.suggestedFilename(), "list.txt")
    assert.equal(await readFile(await download.path(), "utf8"), "Milk\nBread\n")
  },
  async "a photo arrives and shows, and choosing none is told"() {
    const { page, tap, says } = await open()
    const photo = new URL("assets/valley.jpg", root)
    let [chooser] = await Promise.all([page.waitForEvent("filechooser"), tap("Take a photo")])
    assert.equal(await chooser.element().getAttribute("capture"), "environment")
    await chooser.setFiles(photo.pathname)
    await says(`Photo: ${(await readFile(photo)).length} bytes`)
    ;[chooser] = await Promise.all([page.waitForEvent("filechooser"), tap("Choose a photo")])
    assert.equal(await chooser.element().getAttribute("capture"), null)
    await chooser.element().evaluate(el => el.dispatchEvent(new Event("cancel")))
    await says("Refused or closed")
  },
  async "a notification shows, opens its address and can be taken back"() {
    const { context, page, tap, says, notes } = await open({ permissions: ["notifications"] })
    await tap("Notify")
    await says("Done")
    assert.deepEqual(await notes(), [NOTE])
    // A tap on it, as the browser reports it to the worker.
    const [worker] = context.serviceWorkers()
    await worker.evaluate(async () => {
      const [notification] = await registration.getNotifications()
      dispatchEvent(new NotificationEvent("notificationclick", { notification }))
    })
    await says("Page: milk")
    assert.equal(await page.evaluate(() => location.hash), "#milk")
    assert.deepEqual(await notes(), [])
    await tap("Notify")
    await page.waitForTimeout(500)
    assert.equal((await notes()).length, 1)
    await tap("Take it back")
    await page.waitForTimeout(500)
    assert.deepEqual(await notes(), [])
  },
  async "a reminder comes later, unless it is taken back"() {
    const { page, tap, says, notes } = await open({ permissions: ["notifications"] })
    await tap("Remind in 10 seconds")
    await says("Done")
    assert.deepEqual(await notes(), [])
    await page.waitForTimeout(10500)
    assert.deepEqual(await notes(), [NOTE])
    await tap("Remind in 10 seconds")
    await tap("Take it back")
    await page.waitForTimeout(10500)
    assert.deepEqual(await notes(), [])
  },
  async "a refused permission is told"() {
    const { tap, says } = await open({ before: `Notification.requestPermission = async () => "denied"` })
    await tap("Notify")
    await says("Refused or closed")
  },
  async "the place comes with its error, and a refusal is told"() {
    const { context, page, tap, says } = await open({ permissions: ["geolocation"] })
    await context.setGeolocation({ latitude: 48.5, longitude: 9.25, accuracy: 900 })
    await tap("Where am I?")
    await says("48.5, 9.25 within 900 m")
    await context.setGeolocation({ latitude: 52.52, longitude: -13.25, accuracy: 8 })
    await tap("Where exactly?")
    await says("52.52, -13.25 within 8 m")
    await page.evaluate(() => { navigator.geolocation.getCurrentPosition = (_, fail) => fail({ code: 1 }) })
    await tap("Where am I?")
    await says("Refused or closed")
  },
  async "a code in front of the camera is read, by the module or by the browser"() {
    for (const path of ["device/", "device.html"]) {
      const { page, tap, says } = await open({ path, before: camera })
      await tap("Scan a code")
      await page.getByText("Point the camera at a code").waitFor()
      await page.evaluate(() => { showCode = true })
      await says("Code: https://blood-lang.org")
      assert.equal(await page.locator("dialog").count(), 0)
      assert.equal(await page.evaluate(() => track.readyState), "ended")
    }
    const { page, tap, says } = await open({ before: camera + `
      window.BarcodeDetector = class { static getSupportedFormats = async () => ["qr_code", "ean_13", "ean_8", "upc_a"]
        detect = async () => [{ format: "upc_a", rawValue: "036000291452" }] }` })
    page.on("request", request => assert(!request.url().includes("scanner"), "the module was loaded for nothing"))
    await tap("Scan a code")
    await says("Code: 0036000291452")
  },
  async "the scan can be closed, also before the camera is there"() {
    const { context, page, tap, says } = await open({ before: camera, permissions: ["geolocation"] })
    await context.setGeolocation({ latitude: 1.5, longitude: 2.5, accuracy: 3 })
    await tap("Scan a code")
    await page.getByRole("button", { name: "Cancel" }).click()
    await says("Refused or closed")
    await page.evaluate(() => {
      const ask = navigator.mediaDevices.getUserMedia
      navigator.mediaDevices.getUserMedia = async () => { await new Promise(done => { window.allow = done }); return ask() }
    })
    await tap("Where am I?") // another text first
    await says("1.5, 2.5 within 3 m")
    await tap("Scan a code")
    await page.waitForFunction(() => window.allow)
    await page.keyboard.press("Escape")
    await says("Refused or closed")
    await page.evaluate(() => allow())
    await page.waitForFunction(() => window.track?.readyState === "ended")
    await page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("", "NotFoundError") } })
    await tap("Scan a code")
    await says("Not possible here")
  },
  async "the single file does without a worker"() {
    const { page, tap, says } = await open({ path: "device.html", permissions: ["notifications"], before: `
      window.made = []; window.Notification = class { static requestPermission = async () => "granted"
        constructor(...all) { made.push(all) } close() { made.push("closed") } }` })
    await tap("Notify")
    await says("Done")
    assert.deepEqual(await page.evaluate(() => made), [["Buy milk", { tag: "milk", body: "The shop closes at eight." }]])
    await tap("Take it back")
    await page.waitForFunction(() => made[1] === "closed")
  },
}

const wanted = process.argv[2] ?? ""
let failed = 0
await Promise.all(Object.entries(tests).filter(([name]) => name.includes(wanted)).map(async ([name, test]) => {
  try { await test(); console.log("ok:", name) } catch (err) { failed++; console.error("FAILED:", name, "\n", err) }
}))
await browser.close()
server.close()
process.exit(failed ? 1 : 0)
