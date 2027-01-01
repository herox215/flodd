// Uses the built websites as a person uses any other site: addresses, Back and Forward, zoom, wheel, keys and links.
//   platform/web/build.sh && platform/web/build.sh gallery && platform/web/build.sh blog && NODE_PATH=$(npm root -g) node platform/web/tests/site_test.mjs
import assert from "node:assert/strict"
import { readFile, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname } from "node:path"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const KINDS = { ".html": "text/html", ".wasm": "application/wasm", ".fonts": "application/octet-stream", ".jpg": "image/jpeg", ".png": "image/png" }
const asked = [], ELSEWHERE = "https://blood-lang.org"
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname.replace(/\/$/, "/index.html")
  asked.push(path)
  // The pictures arrive late, which must not hold up the first frame.
  if (/\.(jpg|png)$/.test(path)) await new Promise(done => setTimeout(done, 700))
  try {
    // Below /linked/ an app links to this website where it has the address of another one, which is as long.
    const linked = path.startsWith("/linked/"), body = await readFile(new URL(`../../../out${path.replace("/linked/", "/")}`, import.meta.url)), at = linked ? body.indexOf(ELSEWHERE) : -1
    if (at > 0) body.write(site.slice(0, -1), at)
    res.writeHead(200, { "Content-Type": KINDS[extname(path)] }).end(body)
  } catch { res.writeHead(404).end() }
})
await new Promise(done => server.listen(0, "127.0.0.1", done))
const site = `http://127.0.0.1:${server.address().port}/`
const browser = await chromium.launch()

async function open(path = "tasks/", options = {}) {
  const context = await browser.newContext({ viewport: { width: 420, height: 800 }, ...options })
  const page = await context.newPage()
  page.on("pageerror", err => { throw err })
  await page.goto(site + path)
  await page.waitForSelector(".flodd-reader :is(button, a)", { state: "attached" })
  const settle = () => page.waitForTimeout(500)
  await settle()
  return {
    context, page, settle,
    get: (role, name) => page.locator(".flodd-reader").getByRole(role, { name, exact: true }),
    tap: async el => { const b = await el.boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await settle() },
    where: () => page.evaluate(() => [decodeURI(location.hash), document.title]),
    path: () => page.evaluate(() => location.pathname + location.hash),
    go: async way => { await page.evaluate(way => history.go(way), way); await settle() },
    scrolled: () => page.locator(".flodd-reader .scrolls").first().evaluate(n => n.scrollTop),
  }
}

const tests = {
  async "each screen has an address, and Back and Forward follow it"() {
    const { get, tap, where, go, page } = await open()
    assert.deepEqual(await where(), ["", "Tasks"])
    await tap(get("tab", "Rows"))
    assert.deepEqual(await where(), ["#rows", "Rows"])
    await tap(get("tab", "Tasks"))
    const before = await page.evaluate(() => history.length)
    await page.evaluate(() => { location.hash = "task/2" })
    await page.waitForTimeout(500)
    assert.equal((await where())[0], "#task/2")
    assert.equal(await page.evaluate(() => history.length), before + 1)
    await go(-1)
    assert.deepEqual(await where(), ["", "Tasks"])
    assert.equal(await get("heading", "Task").count(), 0)
    await go(1)
    assert.equal((await where())[0], "#task/2")
    assert.equal(await get("heading", "Task").count(), 1)
    await page.reload()
    await page.waitForTimeout(700)
    assert.equal(await get("heading", "Task").count(), 1)
    await go(-1)
    assert.deepEqual(await where(), ["", "Tasks"])
  },
  async "a shared address opens its screen, and the app's own button leads to the first one"() {
    const { get, where, tap, page } = await open("tasks/#task/3")
    assert.equal(await get("heading", "Task").count(), 1)
    assert.equal((await where())[1], "Connect the hosts for iOS and Android")
    // Nothing that nobody has seen lies behind it in the history.
    assert.equal(await page.evaluate(() => history.state.flodd), 0)
    await tap(get("button", "Back"))
    assert.deepEqual(await where(), ["", "Tasks"])
  },
  async "an unknown address does no harm"() {
    const { get, where } = await open("tasks/#gibt/es/nicht%")
    assert.equal(await get("tab", "Rows").count(), 1)
    assert.deepEqual(await where(), ["", "Tasks"])
  },
  async "the wheel and the keys scroll smoothly"() {
    const { page, scrolled } = await open("tasks/#rows")
    // A busy computer takes longer for the way.
    const settle = async () => {
      for (let last = -1, now = 0; last !== now; ) { last = now; await page.waitForTimeout(500); now = await scrolled() }
    }
    await page.mouse.move(200, 500)
    await page.mouse.wheel(0, 120)
    await page.waitForTimeout(40)
    const early = await scrolled()
    await settle()
    assert.ok(early < 119, `${early}`)
    assert.ok(Math.abs(await scrolled() - 120) < 1.5, `${await scrolled()}`)
    for (const [key, way] of [["PageDown", 720], ["PageUp", -720], [" ", 720], ["Shift+ ", -720], ["ArrowDown", 40]]) {
      const from = await scrolled()
      await page.keyboard.press(key)
      await settle()
      assert.ok(Math.abs(await scrolled() - from - way) < 1.5, `${key}: ${await scrolled() - from}`)
    }
    await page.keyboard.press("End")
    await settle()
    assert.ok(await scrolled() > 100000)
    await page.keyboard.press("Home")
    await settle()
    assert.equal(await scrolled(), 0)
  },
  async "no way of a touchpad or a wheel is lost, however long its steps are"() {
    const { page, settle, scrolled } = await open("tasks/#rows")
    // As Chrome and Safari on a Mac send them: a way of 40 looks like a notch of a wheel.
    const swipe = ways => page.evaluate(async ways => {
      for (const deltaY of ways) {
        document.getElementById("app").dispatchEvent(new WheelEvent("wheel", { deltaY, wheelDeltaY: -3 * deltaY, clientX: 200, clientY: 500, bubbles: true, cancelable: true }))
        await new Promise(requestAnimationFrame)
      }
    }, ways)
    const swell = [2, 13, 33, 40, 46, 80, 35, 40, 120, 28, 7, 1]
    for (const ways of [swell, swell, swell.map(way => -way), [40, 12, 40, 3], [-40, -40, -80], [40, 40, 40, 5], [-12, -40, -4, -80]]) {
      const from = await scrolled()
      await swipe(ways)
      await settle()
      const way = ways.reduce((a, b) => a + b)
      assert.ok(Math.abs(await scrolled() - from - way) < 1.5, `${ways}: ${await scrolled() - from} instead of ${way}`)
    }
  },
  async "Ctrl and the letters for undo and all work on a Cyrillic keyboard"() {
    const { page, settle, get, tap } = await open()
    await tap(get("textbox", "New task"))
    await page.keyboard.type("Milk")
    const press = (key, code) => page.evaluate(([key, code]) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, code, ctrlKey: true, bubbles: true, cancelable: true })), [key, code])
    const text = () => page.evaluate(() => document.activeElement.value)
    await press("я", "KeyZ")
    await settle()
    assert.equal(await text(), "")
    await page.keyboard.type("Bread")
    await press("б", "Comma") // does nothing
    await press("ф", "KeyA")
    await page.keyboard.type("x")
    await settle()
    assert.equal(await text(), "x")
  },
  async "a wheel that turns by whole pages moves one"() {
    const { page, settle, scrolled } = await open("tasks/#rows")
    await page.evaluate(() => document.getElementById("app").dispatchEvent(new WheelEvent("wheel", { deltaY: 1, deltaMode: 2, clientX: 200, clientY: 500, bubbles: true, cancelable: true })))
    await settle()
    assert.ok(Math.abs(await scrolled() - 800) < 1.5, `${await scrolled()}`)
  },
  async "what the app saves is kept after the browser dropped its connection to the storage"() {
    const { page, settle, get, tap } = await open()
    // The next one that opens is closed as Safari does it, without a word.
    await page.addInitScript(() => {
      const { open } = IDBFactory.prototype
      IDBFactory.prototype.open = function (...all) {
        const asks = open.apply(this, all)
        asks.addEventListener("success", () => { window.stored = asks.result })
        return asks
      }
    })
    await page.reload()
    await settle()
    const add = async text => { await tap(get("textbox", "New task")); await page.keyboard.type(text); await page.keyboard.press("Enter"); await settle() }
    await add("Milk")
    await page.evaluate(() => window.stored.close())
    await add("Bread")
    await page.reload()
    await settle()
    assert.equal(await get("checkbox", "Done: Milk").count(), 1)
    assert.equal(await get("checkbox", "Done: Bread").count(), 1)
  },
  async "a press right after a tool scrolled meets what is there now"() {
    const { page, get, tap, settle } = await open("gallery/")
    await tap(get("button", "Grid"))
    await page.evaluate(() => { window.open = to => { window.opened = to } })
    await get("link", "to the web").click()
    await settle()
    assert.equal(await page.evaluate(() => window.opened), "https://blood-lang.org")
  },
  async "an address that the browser cannot open does no harm"() {
    const { page, get, tap, settle } = await open("gallery/")
    await tap(get("button", "Grid"))
    const said = []
    page.on("console", m => said.push(m.text()))
    await page.evaluate(() => { const { open } = window; window.open = (_, ...how) => open.call(window, "http://[", ...how) })
    await get("link", "to the web").click()
    await settle()
    assert.match(said.join(), /refused/)
  },
  async "two fingers zoom the page at the place it was just scrolled to"() {
    // The second finger comes while the first still scrolls, or both come to a page that rolls on.
    for (const rolls of [false, true]) {
      const { context, page, settle, scrolled } = await open("tasks/#rows", { hasTouch: true, isMobile: true })
      // For a test tool the elements never lag behind the picture.
      await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { value: false }))
      await page.reload()
      await settle()
      const client = await context.newCDPSession(page)
      const touch = (type, ...ys) => client.send("Input.dispatchTouchEvent", { type, touchPoints: ys.map((y, id) => ({ x: 200, y, id })) })
      await touch("touchStart", 700)
      for (let y = 680; y >= 300; y -= 20) await touch("touchMove", y)
      if (rolls) {
        await touch("touchEnd")
        await page.waitForTimeout(200)
        await touch("touchStart", 300)
      }
      await touch("touchStart", 300, 380)
      // Fingers never stay quite in place, so the browser scrolls a bit, too.
      for (let by = 5; by <= 60; by += 5) await touch("touchMove", 300 - by * 1.5, 380 + by)
      await touch("touchEnd")
      await settle()
      const at = await scrolled()
      assert.ok(await page.evaluate(() => visualViewport.scale) > 1.5)
      assert.ok(rolls ? at > 450 : Math.abs(at - 392) < 40, `${at}`)
      await context.close()
    }
  },
  async "Ctrl and the wheel are left to the browser"() {
    const { page } = await open()
    const taken = await page.evaluate(() => {
      const ev = new WheelEvent("wheel", { deltaY: 100, ctrlKey: true, bubbles: true, cancelable: true })
      document.getElementById("app").dispatchEvent(ev)
      return ev.defaultPrevented
    })
    assert.equal(taken, false)
  },
  async "a click or Enter on a link reaches the app, and Ctrl or the middle button leaves it to the browser"() {
    const { context, page, get, tap } = await open("gallery/")
    await context.route("https://**", r => r.fulfill({ body: "there" }))
    await tap(get("button", "Grid"))
    const link = get("link", "to the web")
    await link.focus()
    await page.waitForTimeout(500)
    const box = await link.boundingBox(), at = [box.x + box.width / 2, box.y + box.height / 2]
    const ways = [
      () => tap(link),
      async () => { await page.keyboard.down("Control"); await tap(link); await page.keyboard.up("Control") },
      () => page.mouse.click(...at, { button: "middle" }),
      async () => { await link.focus(); await page.keyboard.press("Enter") },
    ]
    // Without a network the new tab shows an error, and not every Chrome reports its request, so either one counts.
    const to = "https://blood-lang.org/", requests = []
    context.on("request", r => requests.push(r.url()))
    for (const way of ways) {
      requests.length = 0
      const [tab] = await Promise.all([context.waitForEvent("page"), way()])
      for (let i = 0; i < 50 && tab.url() !== to && !requests.includes(to); i++) await page.waitForTimeout(100)
      assert.ok(tab.url() === to || requests.includes(to), tab.url())
      assert.equal(await tab.evaluate(() => window.opener), null)
      await tab.close()
      assert.equal(context.pages().length, 1)
      assert.ok(await get("heading", "Grid").count() > 0)
    }
  },
  async "a link to another page of the same website opens in the same tab, and Back leads to the app again"() {
    const { context, page, get, tap } = await open("linked/gallery/")
    await page.route(site, r => r.fulfill({ contentType: "text/html", body: "there" }))
    await tap(get("button", "Grid"))
    const link = get("link", "to the web")
    await link.focus()
    await page.waitForTimeout(500)
    assert.deepEqual([await link.getAttribute("href"), await link.getAttribute("target")], [site, null])
    await Promise.all([page.waitForURL(site), tap(link)])
    assert.equal(context.pages().length, 1)
    await page.goBack()
    await get("button", "Grid").waitFor({ state: "attached" })
  },
  async "a link inside the app goes there, and the middle button opens it in a new tab"() {
    const { context, page, get, tap, path } = await open("blog/")
    const link = page.getByTestId("post-web")
    const box = await link.boundingBox()
    const [tab] = await Promise.all([context.waitForEvent("page"), page.mouse.click(box.x + 40, box.y + 60, { button: "middle" })])
    await tab.waitForSelector(".flodd-reader h2, .flodd-reader [role=heading], .flodd-reader h1", { state: "attached" })
    assert.equal(await tab.title(), "Ten seconds are long")
    assert.equal(new URL(tab.url()).pathname, "/blog/web/")
    await tab.close()
    assert.equal(await path(), "/blog/")
    await tap(link)
    assert.equal(await path(), "/blog/web/")
    assert.equal(await page.title(), "Ten seconds are long")
    await tap(get("link", "All entries"))
    assert.equal(await path(), "/blog/")
    assert.equal(await page.title(), "Flodd-Blog")
    assert.equal(context.pages().length, 1)
  },
  async "an app with real paths opens at each of them"() {
    const { page, get, tap, path, settle } = await open("blog/web/")
    assert.equal(await page.title(), "Ten seconds are long")
    assert.equal(await get("heading", "Ten seconds are long").count(), 1)
    assert.equal(await page.locator("#text").count(), 0)
    await tap(get("link", "All entries"))
    assert.equal(await path(), "/blog/")
    await tap(page.getByTestId("post-web"))
    assert.equal(await path(), "/blog/web/")
    await page.reload()
    await page.waitForSelector(".flodd-reader a", { state: "attached" })
    await settle()
    assert.equal(await path(), "/blog/web/")
    // Links from before the app had paths, and one that is wrong.
    for (const [from, to] of [["#red", "/blog/red/"], ["#nothing", "/blog/"]]) {
      const old = await open("blog/" + from)
      assert.equal(await old.path(), to)
    }
  },
  async "without JavaScript every page can be read, and its links work"() {
    const context = await browser.newContext({ javaScriptEnabled: false }), page = await context.newPage()
    await page.goto(site + "blog/")
    assert.equal(await page.locator("h1").innerText(), "Flodd, the first day")
    await page.getByRole("link", { name: "Ten seconds are long" }).click()
    assert.equal(new URL(page.url()).pathname, "/blog/web/")
    assert.ok(await page.getByText("The browser compiles the program while it is still arriving").isVisible())
    assert.match(await page.locator("meta[name=description]").getAttribute("content"), /^Flutter websites load slowly/)
    const data = JSON.parse(await page.locator("script[type='application/ld+json']").textContent())
    assert.deepEqual([data["@type"], data.headline, data.datePublished, data.inLanguage], ["Article", "Ten seconds are long", "2026-12-28T12:36+01:00", "en"])
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/plain.png` })
    await page.getByRole("link", { name: "Forty times smaller, with a footnote" }).click()
    assert.equal(await page.locator("h1").innerText(), "Forty times smaller, with a footnote")
  },
  async "Back shows the focus to the keyboard, but not to a mouse"() {
    const { page, tap, go, settle } = await open("blog/")
    const link = page.getByTestId("post-web")
    const ring = () => link.evaluate(n => document.activeElement === n && getComputedStyle(n).outlineStyle !== "none")
    await tap(link)
    await go(-1)
    assert.ok(await link.evaluate(n => document.activeElement === n))
    assert.equal(await ring(), false)
    await page.keyboard.press("Enter")
    await settle()
    await go(-1)
    assert.equal(await ring(), true)
  },
  async "the app shows the translation of the browser, also of what comes later, and goes back"() {
    const { page, get, tap, settle } = await open("tasks/")
    // Works as the translation of Chrome: it wraps each text in two <font>, follows changes, and puts the old text back at the end.
    await page.evaluate(() => {
      const undo = [], turn = text => `[${text.toUpperCase()}]`
      const visit = from => {
        const walk = document.createTreeWalker(from, NodeFilter.SHOW_TEXT), all = []
        while (walk.nextNode()) all.push(walk.currentNode)
        for (const text of from.nodeType === 3 ? [from] : all) {
          const el = text.parentElement
          if (!text.data.trim() || !el?.translate || el.closest("font, script, style, textarea")) continue
          const outer = document.createElement("font"), inner = document.createElement("font")
          inner.textContent = turn(text.data)
          outer.append(inner)
          text.replaceWith(outer)
          undo.push([outer, text])
        }
      }
      const more = new MutationObserver(records => { for (const r of records) for (const n of r.addedNodes) if (n.isConnected) visit(n) })
      visit(document.body)
      more.observe(document.body, { subtree: true, childList: true })
      window.untranslate = () => { more.disconnect(); for (const [outer, text] of undo) outer.replaceWith(text) }
    })
    await settle(); await settle()
    assert.equal(await get("tab", "[ROWS]").count(), 1)
    await tap(get("tab", "[NETWORK]"))
    await settle(); await settle()
    await page.evaluate(() => window.untranslate())
    await settle(); await settle()
    assert.equal(await get("tab", "Rows").count(), 1)
    assert.equal(await page.locator(".flodd-reader").evaluate(n => n.textContent.includes("[")), false)
  },
  async "a printed page has all rows from the first on as text, and the screen is as before"() {
    const { page, get, tap, settle } = await open("tasks/")
    await tap(get("tab", "Rows"))
    await settle()
    await page.mouse.move(200, 500)
    await page.mouse.wheel(0, 900)
    await page.waitForTimeout(700)
    const place = () => page.locator(".flodd-reader .scrolls").first().evaluate(n => n.scrollTop)
    const before = await place()
    assert.ok(before > 500)
    await page.emulateMedia({ media: "print" })
    await page.evaluate(() => dispatchEvent(new Event("beforeprint")))
    const text = await page.evaluate(() => document.body.innerText)
    assert.match(text, /Row 1,[^]*Row 100,/)
    assert.ok(await page.evaluate(() => document.documentElement.scrollHeight) > 2000)
    await page.emulateMedia({ media: "screen" })
    await page.evaluate(() => dispatchEvent(new Event("afterprint")))
    await settle(); await settle()
    assert.equal(await place(), before)
    assert.equal(await get("button", "Row 100").count(), 0)
  },
  async "what can be tapped reacts to the mouse, and to no finger"() {
    const { page, settle } = await open("blog/", { hasTouch: true })
    const box = await page.getByTestId("post-web").boundingBox()
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    const look = () => page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y)).cursor, [x, y])
    const shot = () => page.screenshot({ clip: { ...box, height: 60 } }).then(png => png.toString("base64"))
    await page.mouse.move(x, y - 1)
    await settle()
    const over = await shot()
    assert.equal(await look(), "pointer")
    await page.mouse.move(x, 30)
    await settle()
    const plain = await shot()
    assert.notEqual(over, plain)
    assert.notEqual(await look(), "pointer")
    // The page moves under a mouse that rests.
    await page.mouse.move(x, 500)
    await page.mouse.wheel(0, 400)
    await settle()
    assert.equal(await page.evaluate(([x]) => getComputedStyle(document.elementFromPoint(x, 500)).cursor, [x]), "pointer")
    const other = await open("blog/", { hasTouch: true })
    await other.page.touchscreen.tap(x, 60)
    await other.settle()
    assert.equal(await other.page.screenshot({ clip: { ...box, height: 60 } }).then(png => png.toString("base64")), plain)
  },
  async "a mouse selects several paragraphs, and Ctrl and C copies them"() {
    const { page, get, settle } = await open("blog/#phone", { permissions: ["clipboard-read", "clipboard-write"] })
    const title = await get("heading", "The first comparison on a phone").boundingBox()
    await page.mouse.move(title.x + 2, title.y + 9)
    assert.equal(await page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y)).cursor, [title.x + 2, title.y + 9]), "text")
    await page.mouse.down()
    await page.mouse.move(title.x + 200, 700, { steps: 5 })
    await page.mouse.up()
    await page.keyboard.press("Control+c")
    await settle()
    const text = await page.evaluate(() => navigator.clipboard.readText())
    assert.ok(text.startsWith("The first comparison on a phone\n\n") && text.split("\n\n").length > 2, text)
    // The browser's menu offers to copy what the browser has selected.
    await page.mouse.click(title.x + 100, 600, { button: "right" })
    assert.equal(await page.evaluate(() => getSelection().toString()), text)
    await page.evaluate(async () => { await navigator.clipboard.writeText(""); document.execCommand("copy") })
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), text)
    // The arrows still scroll.
    await page.keyboard.press("PageDown")
    await settle()
    assert.ok(await page.locator(".flodd-reader .scrolls").first().evaluate(n => n.scrollTop) > 100)
  },
  async "two fingers zoom the page over controls and beside them"() {
    const { context, page } = await open("tasks/", { hasTouch: true, isMobile: true })
    const cdp = await context.newCDPSession(page)
    for (const y of [60, 400]) {
      const before = await page.evaluate(() => visualViewport.scale)
      await cdp.send("Input.synthesizePinchGesture", { x: 210, y, scaleFactor: 1.5 })
      assert.ok(await page.evaluate(() => visualViewport.scale) > before * 1.2, `at ${y}`)
    }
  },
  async "a phone that shows the page as a computer does draws the pixels of its screen, and more for who zooms in"() {
    const { context, page, settle } = await open("tasks/", { hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
    // Such a browser does not listen to what the page says about its width.
    await page.route("**/tasks/", async route => {
      const answer = await route.fetch(), text = await answer.text()
      await route.fulfill({ response: answer, body: text.replace(/<meta name="viewport"[^>]*>/, "") })
    })
    // To load it anew would keep the zoom.
    await page.goto("about:blank")
    await page.goto(site + "tasks/")
    await settle()
    const cdp = await context.newCDPSession(page), wide = () => page.evaluate(() => [...document.querySelectorAll("canvas")].at(-1).width)
    assert.equal(await page.evaluate(() => innerWidth), 980)
    assert.equal(await wide(), 1260)
    await cdp.send("Input.synthesizePinchGesture", { x: 490, y: 900, scaleFactor: 2 })
    await settle()
    assert.equal(await wide(), 1890)
    await cdp.send("Input.synthesizePinchGesture", { x: 200, y: 400, scaleFactor: 0.3 })
    await settle()
    assert.equal(await wide(), 1260)
  },
  async "the first frame does not wait for pictures, and they appear"() {
    const context = await browser.newContext({ viewport: { width: 420, height: 800 } }), page = await context.newPage()
    const started = Date.now()
    await page.goto(site + "tasks/#pictures", { waitUntil: "commit" })
    await page.waitForSelector(".flodd-reader :is(button, a)", { state: "attached" })
    const first = Date.now() - started, before = await page.screenshot()
    await page.waitForTimeout(1500)
    assert.ok(first < 700, `${first} ms`)
    assert.notDeepEqual(await page.screenshot(), before)
  },
}

// What the page shows before the app is there, and then what the app shows.
async function beforeAndAfter(app, width, height) {
  const context = await browser.newContext({ viewport: { width, height } }), page = await context.newPage()
  let release
  const held = new Promise(done => { release = done })
  await page.route("**/*.wasm", async route => { await held; await route.continue() })
  await page.goto(`${site}${app}/`)
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(200)
  const before = await page.screenshot()
  return { page, before, after: async () => { release(); await page.waitForSelector(".flodd-reader button", { state: "attached" }); return page.screenshot() } }
}

// The share of pixels that clearly differ.
const difference = (page, a, b) => page.evaluate(async files => {
  const [a, b] = await Promise.all(files.map(async f => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${f}`)).blob())
    const pen = new OffscreenCanvas(image.width, image.height).getContext("2d")
    pen.drawImage(image, 0, 0)
    return pen.getImageData(0, 0, image.width, image.height).data
  }))
  let other = 0
  for (let i = 0; i < a.length; i += 4) if (Math.max(...[0, 1, 2].map(k => Math.abs(a[i + k] - b[i + k]))) > 60) other++
  return other / (a.length / 4)
}, [a, b].map(x => x.toString("base64")))

Object.assign(tests, {
  async "the ready-made first picture looks like the app's own"() {
    for (const app of ["tasks", "gallery", "blog", "blog/web"]) for (const [w, h] of [[360, 650], [390, 760], [820, 1100], [1440, 900]]) {
      const { page, before, after } = await beforeAndAfter(app, w, h)
      const shot = await after(), other = await difference(page, before, shot)
      if (process.env.SHOTS) for (const [n, png] of [["before", before], ["after", shot]]) await writeFile(`${process.env.SHOTS}/${app.replace("/", "-")}-${w}-${n}.png`, png)
      if (process.env.SHOTS) console.log(app, w, h, other)
      // The band of the blog has grain, which the picture leaves out.
      assert.ok(other < (app.startsWith("blog") ? 0.05 : 0.01), `${app} ${w} x ${h}: ${(other * 100).toFixed(2)} %`)
      await page.context().close()
    }
  },
  async "a tap on it reaches the app, and it goes away"() {
    const { page, after } = await beforeAndAfter("tasks", 420, 800)
    await page.mouse.click(152, 99)
    await after()
    await page.waitForTimeout(1300)
    assert.equal(await page.evaluate(() => location.hash), "#rows")
    assert.equal(await page.locator("#first").count(), 0)
  },
  async "without photos and shaders it goes with the app's first frame"() {
    const context = await browser.newContext({ viewport: { width: 420, height: 800 } }), page = await context.newPage()
    await page.addInitScript(() => {
      window.seen = []
      const look = () => {
        const first = document.getElementById("first"), shows = document.querySelectorAll("canvas").length > 1
        if (first?.childElementCount || shows) seen.push([first ? +getComputedStyle(first).opacity : 0, shows])
        if (seen.length < 60) requestAnimationFrame(look)
      }
      look()
    })
    await page.goto(site + "gallery/")
    await page.waitForFunction(() => seen.length === 60)
    const seen = await page.evaluate(() => seen)
    // Either the picture is there or the app, and never something between them.
    assert.ok(seen.some(([light]) => light) && seen.some(([, shows]) => shows) && seen.every(([light, shows]) => light === (shows ? 0 : 1)), `${seen}`)
    await context.close()
  },
  async "a page that stands still answers a tap while the graphics chip is not ready"() {
    const context = await browser.newContext({ viewport: { width: 420, height: 800 } }), page = await context.newPage()
    // Nobody asks for the chip, and frames take long.
    await page.addInitScript(() => { window.requestIdleCallback = () => {} })
    await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: 8 })
    await page.goto(site + "tasks/")
    const took = await page.evaluate(() => new Promise(done => {
      const small = new OffscreenCanvas(20, 40).getContext("2d", { willReadFrequently: true })
      const look = () => { small.drawImage([...document.querySelectorAll("canvas")].at(-1), 0, 0, 20, 40); return small.getImageData(0, 0, 20, 40).data.join() }
      const wait = () => {
        if (!window.flodd) return setTimeout(wait)
        const before = look(), from = performance.now()
        flodd.tap(152, 99) // "Rows"
        const again = () => look() === before && performance.now() - from < 2000 ? requestAnimationFrame(again) : done(performance.now() - from)
        again()
      }
      wait()
    }))
    assert.ok(took < 350, `the answer took ${Math.round(took)} ms`)
    await context.close()
  },
  async "another address than the start does not show it"() {
    const { page } = await open("tasks/#rows")
    assert.equal(await page.locator("#first").count(), 0)
  },
  async "without it the page has the colour of the app until that draws"() {
    for (const [colorScheme, path] of [["light", "gallery/#x"], ["dark", "gallery/#x"], ["dark", "blog/web/#x"]]) {
      const context = await browser.newContext({ viewport: { width: 420, height: 800 }, colorScheme }), page = await context.newPage()
      const small = async () => (await page.screenshot({ clip: { x: 2, y: 400, width: 1, height: 1 } })).toString("base64")
      let go
      await page.route("**/*.wasm", async route => { await new Promise(done => go = done); await route.continue() })
      await page.goto(site + path, { waitUntil: "commit" })
      await page.waitForFunction(() => document.getElementById("app"))
      await page.waitForTimeout(200)
      const before = await small()
      assert.ok(await page.evaluate(() => !document.getElementById("first") && !window.flodd))
      go()
      await page.waitForFunction(() => window.flodd)
      await page.waitForTimeout(300)
      assert.equal(await small(), before, `${path} in a ${colorScheme} system`)
      await context.close()
    }
  },
})

Object.assign(tests, {
  async "who has saved something does not see it"() {
    const { page, after } = await beforeAndAfter("tasks", 420, 800)
    await after()
    await page.getByRole("switch").click({ force: true })
    await page.waitForFunction(() => localStorage.flodd)
    // The app is dark from its first frame on, although it has to load that first.
    const [{ name }] = await page.evaluate(() => indexedDB.databases())
    await page.addInitScript(name => {
      // The storage is busy with something else for a while.
      indexedDB.open(name).onsuccess = ev => {
        const bytes = ev.target.result.transaction("bytes", "readwrite").objectStore("bytes"), until = performance.now() + 150
        const busy = () => { if (performance.now() < until) bytes.get("none").onsuccess = busy }
        busy()
      }
      window.lights = []
      const small = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true })
      const look = () => {
        requestAnimationFrame(look)
        // The core draws on a canvas of its own over that of the graphics chip.
        const canvas = [...document.querySelectorAll("canvas")].at(-1)
        if (!canvas || canvas.width !== innerWidth) return
        small.drawImage(canvas, canvas.width - 4, canvas.height - 4, 1, 1, 0, 0, 1, 1)
        lights.push(Math.max(...small.getImageData(0, 0, 1, 1).data.slice(0, 3)))
      }
      requestAnimationFrame(look)
    }, name)
    await page.reload()
    assert.equal(await page.locator("#first").count(), 0)
    await page.waitForFunction(() => lights.length > 9)
    const lights = await page.evaluate(() => lights)
    assert.ok(lights.some(v => v) && lights.every(v => v < 80), `${lights.slice(0, 20)}`)
  },
})

let failed = 0
for (const [name, run] of Object.entries(tests).filter(([name]) => name.includes(process.argv[2] ?? ""))) {
  try { await run(); console.log("ok  ", name) } catch (err) { failed++; console.log("FAILED ", name); console.log(err) }
}
await browser.close()
server.close()
process.exit(failed ? 1 : 0)
