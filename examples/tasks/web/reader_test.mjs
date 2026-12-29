// Uses the built examples with the keyboard and like a screen reader. Needs playwright and its Chromium:
//   examples/tasks/web/build.sh && examples/tasks/web/build.sh gallery && NODE_PATH=$(npm root -g) node examples/tasks/web/reader_test.mjs
import assert from "node:assert/strict"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")
const page_url = app => new URL(`../../../out/${app}.html`, import.meta.url)
const browser = await chromium.launch()
const shots = process.env.SHOTS

async function open(options = {}, app = "tasks") {
  const context = await browser.newContext({ viewport: { width: 420, height: 800 }, ...options })
  const page = await context.newPage()
  page.on("pageerror", err => { throw err })
  await page.goto(page_url(app).href)
  await page.waitForSelector(".flodd-reader button", { state: "attached" })
  const reader = page.locator(".flodd-reader")
  // The list follows a change after at most two frames and its pause. A busy computer has fewer frames, so they are counted.
  const settle = async () => {
    await page.waitForTimeout(350)
    for (let i = 0; i < 2; i++) await page.evaluate(() => new Promise(done => requestAnimationFrame(() => setTimeout(done, 110))))
  }
  await settle()
  return {
    page, settle, reader,
    get: (role, name) => reader.getByRole(role, { name, exact: true }),
    focus: () => page.evaluate(() => { const a = document.activeElement; return a.getAttribute("aria-label") ?? a.textContent }),
    press: async (...keys) => { for (const k of keys) await page.keyboard.press(k); await settle() },
    // What a reader's "activate" does: a click without a pointer.
    activate: async el => { await el.evaluate(n => n.click()); await settle() },
    shot: async name => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }) },
  }
}

const tests = {
  async "every control has a name on every page"() {
    const { page, get, activate } = await open()
    for (const tab of ["Aufgaben", "Zeilen", "Bilder", "Netz"]) {
      await activate(get("button", tab))
      const bare = await page.evaluate(() => [...document.querySelectorAll(".flodd-reader :is(button, input, textarea, [role=img])")]
        .filter(n => !(n.getAttribute("aria-label") || n.textContent)).map(n => n.outerHTML))
      assert.deepEqual(bare, [])
      assert.equal(await get("button", tab).getAttribute("aria-pressed"), "true")
    }
  },
  async "keys press buttons and switches once"() {
    const { get, press, focus, shot } = await open()
    await press("Tab")
    assert.equal(await focus(), "Dunkles Design")
    await shot("focus")
    await press("Space")
    assert.equal(await get("switch", "Dunkles Design").getAttribute("aria-checked"), "true")
    await press("Enter")
    assert.equal(await get("switch", "Dunkles Design").getAttribute("aria-checked"), "false")
  },
  async "a mouse click and a tap count once"() {
    for (const touch of [false, true]) {
      const { page, get, settle } = await open({ hasTouch: touch })
      const box = await get("checkbox", "Erledigt: Host für iOS und Android anschließen").boundingBox()
      const at = [box.x + box.width / 2, box.y + box.height / 2]
      await (touch ? page.touchscreen.tap(...at) : page.mouse.click(...at))
      await settle()
      assert.equal(await get("checkbox", "Erledigt: Host für iOS und Android anschließen").getAttribute("aria-checked"), "true")
      assert.equal(await page.locator(".flodd-reader [role=status]").textContent(), "2 von 3 erledigt")
    }
  },
  async "a field takes typing and lets Tab pass both ways"() {
    const { page, get, press, focus, settle } = await open()
    await get("button", "Netz").focus()
    await press("Tab")
    assert.equal(await page.evaluate(() => document.activeElement.id), "input")
    await page.keyboard.type("Brot")
    await press("Tab")
    assert.equal(await focus(), "Anlegen")
    await settle()
    assert.equal(await get("textbox", "Neue Aufgabe").inputValue(), "Brot")
    // Tab selects the whole content, as in every input on the web.
    await press("Shift+Tab", "End")
    await page.keyboard.type("e")
    await press("Shift+Tab")
    assert.equal(await focus(), "Netz")
    await press("Tab", "Enter")
    // Enter added the task and closed the keyboard. The focus stays on the field, where typing goes on.
    assert.equal(await get("button", "Brote").count(), 1)
    assert.equal(await focus(), "Neue Aufgabe")
    await page.keyboard.type("Milch!")
    await press("Tab", "Enter")
    assert.equal(await get("button", "Milch!").count(), 1)
  },
  async "a slider moves with the arrow keys and the mouse"() {
    const { page, get, press, settle } = await open()
    const slider = get("slider", "Schriftgröße")
    await slider.focus()
    await press("ArrowRight", "ArrowRight")
    assert.equal(await slider.inputValue(), "32")
    const box = await slider.boundingBox()
    await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2)
    await settle()
    assert.equal(await slider.inputValue(), "75")
  },
  async "a page from right to left turns with its controls and arrow keys"() {
    const { page, get, activate, press, settle, shot } = await open({}, "gallery")
    const left = async (role, name) => (await get(role, name).boundingBox()).x
    const before = [await left("button", "Listen"), await left("button", "Menü")]
    await activate(get("button", "Menü"))
    await activate(get("button", "Right to left"))
    assert.ok(before[0] < 210 && await left("button", "Listen") > 210)
    assert.ok(before[1] > 210 && await left("button", "Menü") < 210)
    await activate(get("button", "Raster"))
    const card = await get("button", "Karte 1").boundingBox()
    await page.mouse.move(card.x + 20, card.y + 20)
    await page.mouse.wheel(-100, 0)
    await settle()
    assert.equal(await left("button", "Karte 1"), card.x + 100)
    await page.mouse.wheel(0, 1200)
    await settle()
    const slider = get("slider", "Winkel"), old = Number(await slider.inputValue())
    await slider.focus()
    await press("ArrowLeft", "ArrowLeft")
    assert.equal(Number(await slider.inputValue()), old + 2)
    await shot("right-to-left")
  },
  async "a dialog holds the focus and gives it back"() {
    const { page, get, press, focus, reader, shot } = await open()
    const name = "Löschen: Element-Baum in Blood"
    await get("button", name).focus()
    await press("Enter")
    assert.equal(await reader.locator("> [role=dialog]").count(), 1)
    assert.equal(await reader.locator("> *").count(), 1)
    assert.equal(await focus(), "Aufgabe löschen?")
    await press("Tab")
    assert.equal(await focus(), "Abbrechen")
    await shot("dialog")
    await press("Escape")
    assert.equal(await focus(), name)
    await press("Enter")
    await press("Tab", "Tab", "Enter")
    assert.equal(await get("button", name).count(), 0)
    // Its button is gone, so the focus goes to the start of the screen.
    assert.equal(await focus(), "Flodd")
    await page.keyboard.press("Tab")
    assert.equal(await focus(), "Dunkles Design")
  },
  async "a screen gives the focus back when it closes"() {
    const { page, get, press, focus } = await open()
    await get("button", "Element-Baum in Blood").focus()
    await press("Enter")
    assert.equal(await focus(), "Aufgabe")
    // A field with several lines keeps Enter for itself and lets Tab go on.
    await press("Tab", "Tab")
    await page.keyboard.type("a")
    await press("Enter", "b", "Tab")
    assert.equal(await focus(), "Erledigt")
    assert.equal(await get("textbox", "Notiz").inputValue(), "a\nb")
    await get("button", "Zurück").focus()
    await press("Enter")
    assert.equal(await focus(), "Element-Baum in Blood")
  },
  async "Tab scrolls a long list row by row, and a wheel leaves the focus in it"() {
    const { page, get, activate, press, focus, settle, reader, shot } = await open()
    await activate(get("button", "Zeilen"))
    const list = reader.locator("[role=list]")
    assert.equal(await reader.locator("[role=listitem]").first().getAttribute("aria-setsize"), "10000")
    await get("button", "Zeile 1, 0").focus()
    for (let i = 0; i < 30; i++) { await page.keyboard.press("Tab"); await page.waitForTimeout(40) }
    await settle()
    assert.match(await focus(), /^Zeile 31, /)
    const [row, view] = [await get("button", await focus()).boundingBox(), await list.boundingBox()]
    assert.ok(row.y >= view.y - 1 && row.y + row.height <= view.y + view.height + 1, "the row with the focus is in sight")
    await shot("list")
    await press("Enter")
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-pressed")), "true")
    await page.mouse.move(200, 400)
    await page.mouse.wheel(0, 5000)
    await settle()
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("role")), "list")
    // A reader scrolls the region itself.
    await list.evaluate(n => { n.scrollTop = 52 * 5000 })
    await settle()
    assert.equal(await get("button", `Zeile 5001, ${5000 * 5000 % 997}`).count(), 1)
  },
  async "a test uses the page like any other, without waits or a switch"() {
    const context = await browser.newContext({ viewport: { width: 420, height: 800 } })
    context.setDefaultTimeout(5000)
    const page = await context.newPage()
    await page.goto(page_url("tasks").href)
    await page.getByPlaceholder("Neue Aufgabe").fill("Milch")
    await page.getByTestId("new-task").fill("Brot")
    assert.equal(await page.getByLabel("Neue Aufgabe").inputValue(), "Brot")
    await page.getByRole("button", { name: "Anlegen" }).click()
    await page.getByRole("checkbox", { name: "Erledigt: Brot" }).check()
    await page.getByText("2 von 4 erledigt").waitFor()
    await page.getByText("Brot", { exact: true }).click()
    await page.getByTestId("title").fill("Brötchen")
    await page.getByTestId("note").fill("vier\nStück")
    await page.getByTestId("title").press("End")
    await page.keyboard.type("!")
    assert.equal(await page.getByTestId("note").inputValue(), "vier\nStück")
    await page.getByTestId("note").clear()
    await page.getByRole("switch", { name: "Erledigt" }).uncheck()
    await page.goBack()
    await page.locator("#task-4").getByText("Brötchen!").waitFor()
    await page.getByTestId("delete-4").click()
    await page.getByRole("dialog").getByRole("button", { name: "Löschen" }).click()
    await page.getByTestId("task-4").waitFor({ state: "detached" })
    await page.getByRole("slider").fill("60")
    assert.equal(await page.getByRole("slider").inputValue(), "60")
    await page.getByText("Zeilen").click()
    await page.getByTestId("rows").evaluate(n => { n.scrollTop = 52 * 700 })
    await page.getByText("Zeile 701,").click()
    await page.getByRole("button", { name: "Zeile 701,", pressed: true }).waitFor()
  },
  async "a control that takes the place of another one keeps the order"() {
    const { page, get, activate } = await open({}, "gallery")
    const names = () => page.evaluate(() => [...document.querySelectorAll(".flodd-reader > :is(button, [role=heading])")]
      .slice(0, 4).map(n => n.getAttribute("aria-label") ?? n.textContent))
    assert.deepEqual((await names()).slice(0, 3), ["Galerie", "Dunkles Design", "Menü"])
    await activate(get("button", "Listen"))
    assert.deepEqual(await names(), ["Zurück", "Listen", "Dunkles Design", "Menü"])
    await activate(get("button", "Zurück"))
    assert.deepEqual((await names()).slice(0, 3), ["Galerie", "Dunkles Design", "Menü"])
  },
  async "the elements wait until a page that is pushed rests"() {
    const { page, get, settle, activate } = await open()
    await activate(get("button", "Zeilen"))
    const names = () => page.evaluate(() => document.querySelector(".flodd-reader").textContent)
    const before = await names()
    await page.mouse.move(200, 500)
    // The wheel turns in the page itself, so that a busy computer makes no pause between two steps.
    await page.evaluate(() => new Promise(done => {
      window.changes = 0
      const eye = new MutationObserver(all => window.changes += all.length)
      eye.observe(document.querySelector(".flodd-reader"), { subtree: true, childList: true, characterData: true })
      const canvas = document.querySelector("canvas")
      let n = 0
      const turn = () => {
        if (n++ === 90) { window.pushed = window.changes; return done() }
        canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 31, clientX: 200, clientY: 500, bubbles: true, cancelable: true }))
        requestAnimationFrame(turn)
      }
      turn()
    }))
    assert.equal(await page.evaluate(() => window.pushed), 0)
    await settle()
    assert.notEqual(await names(), before)
  },
  async "Tab and a sideways wheel move a row that scrolls to the side"() {
    const { page, get, activate, settle } = await open({}, "gallery")
    await activate(get("button", "Raster"))
    const left = async name => (await get("button", name).boundingBox()).x
    const start = await left("Karte 1")
    await get("button", "Karte 5").focus()
    await settle()
    const x = await left("Karte 5"), { width } = await get("button", "Karte 5").boundingBox()
    assert.ok(x >= 0 && x + width <= 420, `Karte 5 lies at ${x}`)
    await page.mouse.move(200, 200)
    await page.mouse.wheel(-5000, 0)
    await settle()
    assert.equal(await left("Karte 1"), start)
  },
  async "a right click holds, and Tab turns pages and opens swiped rows"() {
    const { page, get, activate, settle } = await open({}, "gallery")
    await activate(get("button", "Gesten"))
    await get("button", "Halte mich").click({ button: "right" })
    await settle()
    assert.equal(await get("button", "Gehalten").count(), 1)
    // The delete button lies beside the row until something goes to it.
    const remove = get("button", "Löschen").first()
    const away = await remove.boundingBox()
    assert.ok(away.x + away.width > 420)
    await remove.focus()
    await settle()
    await settle()
    const { x, width } = await remove.boundingBox()
    assert.ok(x >= 0 && x + width <= 420, `it lies at ${x}`)
    await activate(remove)
    assert.equal(await get("button", "Einladung").count(), 0)
  },
  async "arrow keys move a row, and the focus goes with it"() {
    const { page, reader, get, activate, press, focus } = await open({}, "gallery")
    await activate(get("button", "Gesten"))
    const names = async () => (await reader.getByRole("slider").evaluateAll(all => all.map(n => n.getAttribute("aria-label").split(" ")[0]))).join(" ")
    assert.equal(await names(), "Brot Milch Äpfel Kaffee Nudeln")
    await get("slider", "Brot verschieben").focus()
    await press("ArrowDown")
    assert.equal(await names(), "Milch Brot Äpfel Kaffee Nudeln")
    await press("ArrowDown")
    assert.equal(await names(), "Milch Äpfel Brot Kaffee Nudeln")
    await press("ArrowUp")
    assert.equal(await names(), "Milch Brot Äpfel Kaffee Nudeln")
    assert.equal(await focus(), "Brot verschieben")
  },
  async "typing offers words, and a wrong field says so"() {
    const { page, get, activate, settle } = await open({}, "gallery")
    await activate(get("button", "Hinweise"))
    await get("textbox", "Land suchen").focus()
    await page.keyboard.type("land")
    await settle()
    await activate(get("button", "Finnland"))
    assert.equal(await get("button", "Finnland").count(), 0)
    // The field still has the focus, so the input stands in its place.
    assert.equal(await page.evaluate(() => document.activeElement.value), "Finnland")
    await activate(get("button", "Prüfen"))
    assert.equal(await get("textbox", "E-Mail, Hier fehlt das @.").count(), 1)
  },
  async "a login that the browser fills in reaches the app and leaves the focus alone"() {
    const { page, get, activate, settle } = await open({}, "gallery")
    await activate(get("button", "Hinweise"))
    // Autofill does not move the focus, but sends the events of a visit.
    const fill = (name, text) => page.getByLabel(name, { exact: true }).evaluate((el, text) => {
      el.dispatchEvent(new FocusEvent("focus"))
      el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true }))
      el.value = text
      for (const type of ["input", "change"]) el.dispatchEvent(new Event(type, { bubbles: true }))
      el.dispatchEvent(new FocusEvent("blur"))
    }, text)
    const seen = async () => {
      await activate(get("button", "Passwort zeigen"))
      const values = [await get("textbox", "E-Mail").inputValue(), await get("textbox", "Passwort").inputValue()]
      await activate(get("button", "Passwort verbergen"))
      return values
    }
    await fill("E-Mail", "dana@example.org")
    await fill("Passwort", "Geheim 7")
    await settle()
    assert.equal(await page.evaluate(() => document.activeElement.tagName), "BODY")
    assert.deepEqual(await seen(), ["dana@example.org", "Geheim 7"])
    // Another login, chosen in the list below the first field.
    await get("textbox", "E-Mail").focus()
    await fill("E-Mail", "eva@example.org")
    await fill("Passwort", "Anders 8")
    await settle()
    assert.equal(await page.evaluate(() => document.activeElement.autocomplete), "email")
    await page.keyboard.type("!")
    await settle()
    assert.deepEqual(await seen(), ["eva@example.org!", "Anders 8"])
  },
  async "a field opens its keyboard, and a password stays hidden"() {
    const { page, reader, get, activate, press, settle, shot } = await open({}, "gallery")
    const has = names => page.evaluate(names => { const a = document.activeElement; return names.map(n => a[n]).join(" ") }, names)
    const kinds = ["id", "type", "inputMode", "autocapitalize", "spellcheck"]
    // As on every page, a password input has no role, so it is found by its label.
    const password = page.getByLabel("Passwort", { exact: true })
    await activate(get("button", "Hinweise"))
    await get("textbox", "E-Mail").focus()
    assert.equal(await has(kinds), " text email none false")
    await password.focus()
    assert.equal(await has(kinds), " password  none false")
    await page.keyboard.type("Ab c")
    await press("ArrowLeft", "Backspace")
    await page.keyboard.type("é")
    assert.equal(await has(["value", "selectionStart"]), "Abéc 3")
    await settle()
    assert.equal(await password.getAttribute("autocomplete"), "current-password")
    assert.ok(!(await reader.innerHTML()).includes("Abéc"))
    await shot("password")
    // Copying is off, Tab goes on, and the reader hears no text once the focus is gone.
    await press("Control+a", "Control+c", "Tab")
    assert.equal(await has(["textContent"]), "Passwort zeigen")
    assert.equal(await password.inputValue(), "")
    assert.equal(await password.getAttribute("type"), "password")
    await activate(get("button", "Passwort zeigen"))
    assert.equal(await password.inputValue(), "Abéc")
    await activate(get("button", "Passwort verbergen"))
    await password.fill("neu")
    await settle()
    assert.ok(!(await reader.innerHTML()).includes("neu"))
    await password.fill("Abéd")
    await activate(get("button", "Passwort zeigen"))
    assert.equal(await password.inputValue(), "Abéd")
    await press("Tab")
    await get("textbox", "Passwort").focus()
    assert.equal(await has(["id", "value", "autocapitalize", "spellcheck"]), " Abéd none false")
    await press("Shift+Tab")
    await activate(get("button", "Zurück"))
  },
  async "a link inside a paragraph is a button and can be clicked"() {
    const { page, reader, get, activate, settle } = await open({}, "gallery")
    await activate(get("button", "Raster"))
    assert.equal(await reader.getByText("Ein Absatz kann fett, farbig und groß sein und Links enthalten, etwa zur Seite mit den Gesten oder ins Netz.", { exact: true }).count(), 1)
    const link = get("button", "zur Seite mit den Gesten")
    // Only a button without words of its own shows its name to a mouse.
    assert.equal(await get("button", "Menü").getAttribute("title"), "Menü")
    assert.equal(await get("button", "Karte 1").getAttribute("title"), null)
    assert.equal(await link.count(), 1)
    await link.focus()
    await settle()
    const box = await link.boundingBox()
    await page.mouse.click(box.x + 4, box.y + box.height / 2)
    await settle()
    assert.equal(await reader.getByRole("heading", { name: "Gesten", exact: true }).count(), 1)
  },
  async "a sideways wheel leaves a pager on a whole page"() {
    const { page, get, reader, activate, settle } = await open({}, "gallery")
    await activate(get("button", "Gesten"))
    const at = async name => (await reader.getByText(name, { exact: true }).boundingBox())?.x
    const start = await at("Seite 1")
    await page.mouse.move(200, 220)
    await page.mouse.wheel(120, 0)
    await settle()
    await settle()
    assert.equal(await at("Seite 1"), start)
    await page.mouse.wheel(260, 0)
    await settle()
    await settle()
    // The digits differ in width.
    assert.ok(Math.abs(await at("Seite 2") - start) < 6)
  },
  async "a turned button is where it is seen, for a reader and for a click"() {
    const { page, get, activate, settle } = await open()
    await activate(get("button", "Bilder"))
    const card = get("button", "Tipp mich")
    const before = await card.boundingBox()
    // 120 by 80, turned by 28.8 degrees.
    assert.ok(Math.abs(before.width - 143.7) < 1 && Math.abs(before.height - 127.9) < 1)
    await page.mouse.click(before.x + before.width / 2, before.y + before.height / 2 + 45)
    await settle()
    const after = await card.boundingBox()
    assert.ok(Math.abs(after.x + after.width / 2 - before.x - before.width / 2) < 1 && Math.abs(after.width - before.width) > 5)
  },
  async "two fingers, Ctrl with the wheel and buttons bring a photo closer"() {
    const { page, get, activate, settle, shot } = await open({ hasTouch: true })
    await activate(get("button", "Bilder"))
    const photo = page.getByRole("img", { name: "Sonnenuntergang über Bergketten", exact: true }).first()
    const start = await photo.boundingBox()
    const wide = async () => (await photo.boundingBox()).width / start.width
    const client = await page.context().newCDPSession(page)
    const y = start.y + 90, x = start.x + start.width / 2
    const touch = (type, by) => client.send("Input.dispatchTouchEvent", { type, touchPoints: by ? [{ x: x - by, y, id: 1 }, { x: x + by, y, id: 2 }] : [] })
    await touch("touchStart", 40)
    for (const by of [50, 60, 70, 80]) await touch("touchMove", by)
    await touch("touchEnd", 0)
    await settle()
    assert.ok(Math.abs(await wide() - 2) < 0.05, `${await wide()}`)
    await shot("zoom")
    await activate(get("button", "Weiter weg"))
    assert.ok(Math.abs(await wide() - 1) < 0.01)
    await page.mouse.move(x, y)
    await page.keyboard.down("Control")
    await page.mouse.wheel(0, -50)
    await page.keyboard.up("Control")
    await settle()
    assert.ok(Math.abs(await wide() - 1.5) < 0.01)
  },
}

const wanted = process.argv[2] ?? ""
const waiting = Object.entries(tests).filter(([name]) => name.includes(wanted))
// A few at a time, or a slow computer misses what the tests wait for.
await Promise.all([1, 2, 3, 4].map(async () => {
  for (let next; next = waiting.shift();) {
    const [name, run] = next
    try { await run(); console.log(`ok      ${name}`) } catch (err) { process.exitCode = 1; console.log(`FAILED  ${name}\n${err.stack}`) }
  }
}))
await browser.close()
