// Installs the website of the task list and one in two languages, takes the network away and brings new versions out.
//   platform/web/build.sh && platform/web/build.sh walks && NODE_PATH=$(npm root -g) node platform/web/tests/install_test.mjs
import assert from "node:assert/strict"
import { readFile, readdir } from "node:fs/promises"
import { createServer } from "node:http"
import { extname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const KINDS = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".wasm": "application/wasm", ".fonts": "application/octet-stream", ".jpg": "image/jpeg", ".png": "image/png" }
// The files of a website by their paths.
async function website(app) {
  const folder = new URL(`../../../out/${app}/`, import.meta.url), files = (await readdir(folder, { recursive: true, withFileTypes: true })).filter(one => one.isFile())
  return Object.fromEntries(await Promise.all(files.map(async one => { const path = join(one.parentPath, one.name); return [relative(fileURLToPath(folder), path), await readFile(path)] })))
}
const built = await website("tasks"), names = Object.keys(built)
const picture = names.find(name => name.startsWith("drop."))

// The website as if it was built again after a change to its page and to one picture.
function version(n) {
  const files = { ...built }, text = name => built[name].toString().replaceAll(picture, `drop.v${n}.png`)
  delete files[picture]
  files[`drop.v${n}.png`] = built[picture]
  files["index.html"] = text("index.html").replace("<html", `<html data-version="${n}"`)
  files["sw.js"] = `// ${n}\n${text("sw.js")}`
  return files
}

const browser = await chromium.launch({ channel: "chromium" })

// A server of its own for each test, and a person who visits it.
async function visit(files) {
  const net = { files, gone: false, wait: 0, asked: [] }
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://x").pathname.slice(1).replace(/(^|\/)$/, "$1index.html")
    if (net.gone) return req.socket.destroy()
    net.asked.push(name)
    if (name === "index.html") await new Promise(done => setTimeout(done, net.wait))
    if (!net.files[name]) return res.writeHead(404).end()
    const cache = /\.(html|js|json)$/.test(name) ? "no-cache" : "max-age=31536000, immutable"
    res.writeHead(200, { "Content-Type": KINDS[extname(name)], "Cache-Control": cache }).end(net.files[name])
  })
  await new Promise(done => server.listen(0, "127.0.0.1", done))
  const site = `http://127.0.0.1:${server.address().port}/`
  const context = await browser.newContext({ viewport: { width: 420, height: 800 } })
  // Opens a window and answers the version that it shows.
  const open = async (path = "") => {
    const page = await context.newPage()
    await page.goto(site + path)
    await page.waitForSelector(".flodd-reader :is(button, a)", { state: "attached" })
    return page
  }
  const shows = page => page.evaluate(() => document.documentElement.dataset.version)
  // The names of the stored files, once they are `wanted`.
  const stored = async (page, wanted) => {
    let got
    for (let i = 0; i < 50; i++) {
      got = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async k => (await (await caches.open(k)).keys()).map(r => new URL(r.url).pathname.slice(1))))).flat())
      if (wanted(got)) return got
      await page.waitForTimeout(100)
    }
    assert.fail(`stored: ${got}`)
  }
  const ready = page => page.evaluate(() => navigator.serviceWorker.ready.then(r => new Promise(done => {
    if (r.active.state === "activated") done()
    else r.active.addEventListener("statechange", () => done())
  })))
  return { net, open, shows, stored, ready, context, end: async () => { await context.close(); server.closeAllConnections(); server.close() } }
}

const tests = {
  async "the browser offers to install it"() {
    const { open, ready, context, end } = await visit(version(1))
    const page = await open()
    await ready(page)
    const cdp = await context.newCDPSession(page)
    const { errors, data } = await cdp.send("Page.getAppManifest")
    assert.deepEqual(errors, [])
    assert.equal(JSON.parse(data).display, "standalone")
    const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors")
    // Playwright's windows are private ones, which never install anything.
    assert.deepEqual(installabilityErrors.map(e => e.errorId).filter(id => id !== "in-incognito"), [])
    await end()
  },
  async "a website in two languages is one app, which starts in the language it was installed in"() {
    const { open, context, end } = await visit(await website("walks"))
    const ids = []
    for (const [path, start] of [["", ""], ["de/valley/", "de/"]]) {
      const page = await open(path), cdp = await context.newCDPSession(page), site = new URL("/", page.url()).href
      const { manifest } = await cdp.send("Page.getAppManifest"), { appId } = await cdp.send("Page.getAppId")
      assert.deepEqual([manifest.startUrl, manifest.scope, manifest.name], [site + start, site, "Two walks"])
      assert.deepEqual((await cdp.send("Page.getInstallabilityErrors")).installabilityErrors.map(e => e.errorId).filter(id => id !== "in-incognito"), [])
      ids.push(appId)
    }
    assert.equal(ids[0], ids[1])
    await end()
  },
  async "each language starts without a network, and leads to its pages"() {
    const { net, open, ready, end } = await visit(await website("walks"))
    const first = await open()
    await ready(first)
    await first.close()
    net.gone = true
    for (const [path, title, language] of [["", "Two walks", "en"], ["de/", "Zwei Wege", "de"], ["valley/", "Along the valley", "en"], ["de/valley/", "Durch das Tal", "de"]]) {
      const page = await open(path)
      await page.waitForFunction(title => document.title === title, title, { timeout: 5000 })
      assert.equal(await page.evaluate(() => document.documentElement.lang), language)
      assert.equal(new URL(page.url()).pathname, "/" + path)
      await page.close()
    }
    await end()
  },
  async "it starts without a network, at any address and with its pictures"() {
    const { net, open, ready, end } = await visit(version(1))
    const first = await open()
    await ready(first)
    await first.close()
    net.gone = true
    const page = await open("?from=home#pictures")
    assert.equal(await page.title(), "Pictures")
    assert.equal(await page.evaluate(async name => (await fetch(name)).status, "drop.v1.png"), 200)
    // The letters that did not come at first are there too.
    const fonts = names.filter(name => name.endsWith(".fonts"))
    assert.equal(fonts.length, 2)
    for (const name of fonts) assert.equal(await page.evaluate(async name => (await fetch(name)).status, name), 200)
    await end()
  },
  async "it also starts without a network where the browser answers with an error, as Firefox does"() {
    const files = version(1)
    files["sw.js"] += '\nObject.defineProperty(FetchEvent.prototype, "preloadResponse", { get: () => fetch("gone").catch(() => Response.error()) })'
    const { net, open, ready, end } = await visit(files)
    const first = await open()
    await ready(first)
    await first.close()
    net.gone = true
    const page = await open()
    assert.equal(await page.title(), "Tasks")
    await end()
  },
  async "a new version shows at the next start, and only what changed is loaded and kept"() {
    const { net, open, shows, stored, ready, end } = await visit(version(1))
    const first = await open()
    await ready(first)
    await first.close()
    net.files = version(2)
    net.asked = []
    const page = await open()
    assert.equal(await shows(page), "2")
    await stored(page, files => files.includes("drop.v2.png"))
    assert.deepEqual(net.asked.filter(name => !["index.html", "manifest.json", "sw.js", "favicon.ico"].includes(name)), ["drop.v2.png"])
    // The old files go when no window can need them.
    await page.close()
    await new Promise(done => setTimeout(done, 500))
    net.gone = true
    const later = await open()
    assert.equal(await shows(later), "2")
    const files = await stored(later, files => !files.includes("drop.v1.png"))
    // All but manifest.json, sw.js, 404.html and the icon.
    assert.equal(files.length, names.length - 4)
    await end()
  },
  async "a slow network shows the stored version, and the new one at the next start"() {
    const { net, open, shows, stored, ready, end } = await visit(version(1))
    const first = await open()
    await ready(first)
    await first.close()
    net.files = version(2)
    net.wait = 3000
    const started = Date.now()
    const page = await open()
    assert.ok(Date.now() - started < 2000, `${Date.now() - started} ms`)
    assert.equal(await shows(page), "1")
    await stored(page, files => files.includes("drop.v2.png"))
    await page.waitForTimeout(3500)
    assert.equal(await shows(await open()), "2")
    await end()
  },
  async "a server that gets a new version meanwhile, or is broken, does no harm"() {
    const { net, open, shows, ready, end } = await visit(version(1))
    const first = await open()
    await ready(first)
    await first.close()
    net.files = { ...version(2), "index.html": version(1)["index.html"] }
    const between = await open()
    await between.waitForTimeout(1000)
    await between.close()
    net.gone = true
    const page = await open()
    assert.equal(await shows(page), "1")
    await page.close()
    net.gone = false
    net.files = version(2)
    const next = await open()
    assert.equal(await shows(next), "2")
    await end()
  },
}

let failed = 0
for (const [name, run] of Object.entries(tests).filter(([name]) => name.includes(process.argv[2] ?? ""))) {
  try { await run(); console.log("ok  ", name) } catch (err) { failed++; console.log("FAILED ", name); console.log(err) }
}
await browser.close()
process.exit(failed ? 1 : 0)
