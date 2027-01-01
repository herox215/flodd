// Opens a website in two languages as a search engine, a messenger and a person do, served by `flodd serve`:
//   platform/web/build.sh walks && NODE_PATH=$(npm root -g) node platform/web/tests/found_test.mjs
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const root = new URL("../../../", import.meta.url)
const server = spawn("./flodd", ["serve", "out/walks", "0"], { cwd: root, stdio: ["ignore", "pipe", "inherit"] })
const site = await new Promise((done, fail) => {
  let said = ""
  server.stdout.on("data", part => { const at = /http:\S+\//.exec(said += part); if (at) done(at[0]) })
  server.on("exit", () => fail(new Error("flodd serve ended: " + said)))
})
const browser = await chromium.launch()

// `about` is what the head of the page says.
// `person` is for what test tools get at once and everybody else later.
async function open(path, { person, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 420, height: 900 }, locale: "en-US", ...options }), page = await context.newPage(), asked = []
  page.on("pageerror", err => { throw err })
  // `first` are the links of its first list.
  if (person) await page.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { value: false })
    new MutationObserver((_, all) => {
      if (!document.querySelector(".flodd-reader a")) return
      window.first = [...document.querySelectorAll(".flodd-reader a")].map(a => a.textContent)
      all.disconnect()
    }).observe(document, { childList: true, subtree: true })
  })
  page.on("request", r => asked.push(r.url().slice(site.length)))
  const got = await page.goto(site + path)
  if (options.javaScriptEnabled !== false) await page.waitForFunction(() => window.flodd && document.querySelector(".flodd-reader [role=heading], .flodd-reader :is(h1, h2)"))
  // The address comes after the title, with the next picture.
  const title = async name => {
    await page.waitForFunction(name => document.title === name, name, { timeout: 5000 })
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  }
  return {
    page, asked, title,
    status: got.status(),
    path: () => page.evaluate(() => location.pathname + location.hash),
    tap: async name => { const b = await page.locator(".flodd-reader").getByRole("link", { name, exact: true }).boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2) },
    about: key => page.evaluate(key => document.querySelector(`[property="${key}"], [name="${key}"]`)?.content ?? document.querySelector(`link[rel="${key}"]`)?.href, key),
  }
}

const tests = {
  async "the address decides which language a page has, whatever the browser prefers"() {
    const english = await open("valley/", { locale: "de-AT" }), german = await open("de/valley/")
    await english.title("Along the valley")
    await german.title("Durch das Tal")
    assert.deepEqual(await Promise.all([english, german].map(p => p.page.evaluate(() => document.documentElement.lang))), ["en", "de"])
    assert.equal(await german.path(), "/de/valley/")
  },
  async "a link leads to the other language, and all others stay in it"() {
    const { tap, title, path, page } = await open("")
    await tap("Deutsch")
    await title("Zwei Wege")
    await page.waitForFunction(() => window.flodd)
    assert.equal(await path(), "/de/")
    await tap("Durch das Tal")
    await title("Durch das Tal")
    assert.equal(await path(), "/de/valley/")
    await page.goBack()
    await title("Zwei Wege")
    await tap("English")
    await title("Two walks")
    assert.equal(await path(), "/")
  },
  async "an address from before there were pages opens its page"() {
    const [english, german] = await Promise.all([open("#valley"), open("de/#meadow")])
    await english.title("Along the valley")
    await german.title("Über die Wiesen")
    assert.deepEqual([await english.path(), await german.path()], ["/valley/", "/de/meadow/"])
  },
  async "a wrong address gets the screen for it, and stays as it is"() {
    const { page, status, title, path, about, tap } = await open("no/such/page?from=mail")
    assert.equal(status, 404)
    await title("Nothing is here")
    assert.equal(await path(), "/no/such/page")
    assert.equal(await about("robots"), "noindex")
    assert.equal(await about("canonical"), undefined)
    // It asks nothing of the history while it stays, because Safari allows only some of it.
    await page.evaluate(() => { window.wrote = 0; for (const how of ["pushState", "replaceState"]) { const own = history[how]; history[how] = (...all) => { window.wrote++; own.apply(history, all) } } })
    await page.mouse.move(200, 300)
    await page.mouse.wheel(0, 100)
    await page.waitForTimeout(300)
    assert.equal(await page.evaluate(() => window.wrote), 0)
    // The start lies below it for the app's own button.
    await page.locator(".flodd-reader").getByRole("button", { name: "Back" }).evaluate(b => b.click())
    await title("Two walks")
    await page.waitForFunction(() => location.pathname === "/")
    await tap("Along the valley")
    await title("Along the valley")
    assert.equal(await path(), "/valley/")
  },
  async "Back leads from an opened page to where the person came from"() {
    const { page, title, path, tap } = await open("valley/")
    await page.goto(`${site}de/meadow/`)
    await title("Über die Wiesen")
    await page.waitForFunction(() => window.flodd)
    await page.goBack()
    await title("Along the valley")
    await page.waitForFunction(() => window.flodd)
    await page.locator(".flodd-reader").getByRole("button", { name: "Back" }).evaluate(b => b.click())
    await title("Two walks")
    // What a person opens in the app is there for Back.
    await tap("Across the meadows")
    await title("Across the meadows")
    await page.goBack()
    await title("Two walks")
    assert.equal(await path(), "/")
  },
  async "Back leads there on a slow device too"() {
    const { page, title } = await open("valley/")
    // Without a GPU, and with a clock that runs 10 ms at each look, one picture takes many frames.
    await page.addInitScript(() => {
      const now = performance.now.bind(performance), context = HTMLCanvasElement.prototype.getContext
      let late = 0
      performance.now = () => now() + (late += 10)
      HTMLCanvasElement.prototype.getContext = function (kind, ...more) { return kind === "2d" ? context.call(this, kind, ...more) : null }
    })
    await page.goto(`${site}de/meadow/`)
    await page.waitForFunction(() => window.flodd)
    await page.waitForTimeout(500)
    assert.equal(await page.evaluate(() => history.state.flodd), 0)
    await page.goBack()
    await title("Along the valley")
  },
  async "a section of the start has an address and no page of its own"() {
    const { page, tap, title, path, status } = await open("way/")
    assert.equal(status, 404)
    await page.goto(site)
    await title("Two walks")
    await page.waitForFunction(() => window.flodd)
    await tap("How to get there")
    await page.waitForFunction(() => location.hash === "#way")
    assert.equal(await path(), "/#way")
    assert.doesNotMatch(await (await fetch(site + "sitemap.xml")).text(), /way/)
  },
  async "a person gets all of a long page a moment after its start"() {
    const { page } = await open("", { viewport: { width: 420, height: 300 }, person: true })
    const last = page.locator(".flodd-reader").getByRole("link", { name: "My account" })
    await last.waitFor({ state: "attached", timeout: 5000 })
    const first = await page.evaluate(() => window.first)
    assert.ok(first.includes("How to get there") && !first.includes("My account"), `${first}`)
    assert.equal(await page.evaluate(() => scrollY + document.querySelector(".flodd-reader .scrolls").scrollTop), 0)
    // The Tab key goes through the whole page and back.
    const stops = async key => {
      const names = []
      for (let i = 0; i < 6; i++) { await page.keyboard.press(key); names.push(await page.evaluate(() => document.activeElement.textContent)) }
      return names
    }
    const all = ["How to get there", "Along the valley", "Across the meadows", "My account", "Deutsch"]
    assert.deepEqual((await stops("Tab")).slice(0, 5), all)
    await last.focus()
    assert.deepEqual((await stops("Shift+Tab")).slice(0, 3), all.slice(0, 3).reverse())
  },
  async "after a link to a section the keyboard goes on there"() {
    const sees = page => page.evaluate(() => { const a = document.activeElement; return [a.getAttribute("role"), a.textContent] })
    const settled = page => page.waitForFunction(() => document.activeElement.textContent === "How to get there" && document.activeElement.getAttribute("role") === "heading", null, { timeout: 5000 })
    for (const person of [false, true]) {
      const size = { viewport: { width: 420, height: 300 }, person }
      for (const way of ["key", "mouse", "address"]) {
        const { page, tap, title } = await open(way === "address" ? "#way" : "", size)
        await title("Two walks")
        if (way === "mouse") await tap("How to get there")
        if (way === "key") { await page.keyboard.press("Tab"); assert.deepEqual(await sees(page), [null, "How to get there"]); await page.keyboard.press("Enter") }
        await settled(page)
        await page.keyboard.press("Tab")
        assert.deepEqual(await sees(page), [null, "My account"], `${way}, ${person}`)
      }
    }
  },
  async "a heading that is a link is both at once, and the first is the title"() {
    const { page } = await open("")
    const headings = await page.locator(".flodd-reader [role=heading]").evaluateAll(all => all.map(h => [h.ariaLevel, h.textContent, h.querySelector("a")?.textContent]))
    assert.deepEqual(headings, [["1", "Two walks", undefined], ["2", "Along the valley", "Along the valley"], ["2", "Across the meadows", "Across the meadows"], ["2", "How to get there", undefined]])
    assert.equal(await page.locator(".flodd-reader").getByText("Along the valley", { exact: true }).count(), 1)
    const plain = await open("", { javaScriptEnabled: false })
    assert.equal(await plain.page.getByRole("heading", { level: 2 }).getByRole("link", { name: "Along the valley" }).count(), 1)
    assert.equal(await plain.page.getByRole("link", { name: "Along the valley" }).count(), 1)
  },
  async "a page names its own address, and none after the app went on"() {
    const { page, tap, title, about } = await open("")
    assert.equal(await about("canonical"), "https://example.com/")
    await tap("Along the valley")
    await title("Along the valley")
    assert.equal(await about("canonical"), undefined)
    await page.reload()
    await page.waitForFunction(() => window.flodd)
    assert.equal(await about("canonical"), "https://example.com/valley/")
    assert.equal(await about("robots"), undefined)
  },
  async "a page that is not listed says so"() {
    const { about } = await open("account/")
    assert.equal(await about("robots"), "noindex")
    assert.equal(await about("canonical"), undefined)
  },
  async "a shared link has a title, a text and a picture of the page"() {
    const { page, about } = await open("de/valley/", { javaScriptEnabled: false })
    assert.equal(await about("og:title"), "Durch das Tal")
    assert.match(await about("og:description"), /^Der Weg folgt dem Bach/)
    assert.equal(await about("description"), await about("og:description"))
    const picture = await about("og:image"), at = site + picture.slice("https://example.com/".length)
    assert.deepEqual(await page.evaluate(async at => { const seen = await createImageBitmap(await (await fetch(at)).blob()); return [seen.width, seen.height] }, at), [1200, 630])
    assert.ok((await (await fetch(at)).arrayBuffer()).byteLength <= 300000)
  },
  async "without JavaScript the pictures are there with what they show"() {
    const { page } = await open("", { javaScriptEnabled: false })
    const valley = page.getByRole("img", { name: "The sun goes down behind the mountains" })
    await valley.scrollIntoViewIfNeeded()
    assert.ok(await valley.evaluate(async img => { await img.decode(); return img.naturalWidth > 0 }))
    await page.getByRole("link", { name: "Deutsch" }).click()
    assert.equal(new URL(page.url()).pathname, "/de/")
  },
  async "a page loads only the pictures that it shows, and the others when the app shows them"() {
    const { page, asked, title } = await open("valley/"), of = name => asked.filter(to => to.startsWith(name)).length
    await page.waitForTimeout(300)
    assert.ok(of("valley.") > 0)
    assert.equal(of("meadow."), 0)
    await page.locator(".flodd-reader").getByRole("button", { name: "Back" }).evaluate(b => b.click())
    await title("Two walks")
    await page.waitForTimeout(300)
    assert.equal(of("meadow."), 1)
  },
  async "with the app a picture is loaded once"() {
    const { page } = await open("")
    await page.waitForTimeout(500)
    // The first picture and the app both ask for it, and only one of them reaches the server, although `flodd serve` says `no-cache`.
    const sent = await page.evaluate(() => performance.getEntriesByType("resource").map(r => [r.name.split("/").pop(), r.initiatorType, r.transferSize > 0]).filter(([name]) => /^(valley|meadow)/.test(name)))
    assert.deepEqual([sent.filter(([, by]) => by === "img").length, sent.filter(([, by]) => by === "fetch").length, sent.filter(([, , came]) => came).length], [2, 2, 2], `${sent}`)
  },
}

let failed = 0
// Each has a browser of its own, so they need not wait for each other.
await Promise.all(Object.entries(tests).filter(([name]) => name.includes(process.argv[2] ?? "")).map(async ([name, run]) => {
  try { await run(); console.log("ok  ", name) } catch (err) { failed++; console.log("FAILED ", name); console.log(err) }
}))
await browser.close()
server.kill()
process.exit(failed ? 1 : 0)
