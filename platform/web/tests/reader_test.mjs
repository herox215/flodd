// Uses the built examples with the keyboard and like a screen reader. Needs playwright and its Chromium:
//   platform/web/build.sh && platform/web/build.sh gallery && NODE_PATH=$(npm root -g) node platform/web/tests/reader_test.mjs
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
    for (const tab of ["Tasks", "Rows", "Pictures", "Network"]) {
      await activate(get("tab", tab))
      const bare = await page.evaluate(() => [...document.querySelectorAll(".flodd-reader :is(button, input, textarea, [role=img])")]
        .filter(n => !(n.getAttribute("aria-label") || n.textContent)).map(n => n.outerHTML))
      assert.deepEqual(bare, [])
      assert.equal(await get("tab", tab).getAttribute("aria-selected"), "true")
    }
  },
  async "the input behind the fields is there only while somebody types"() {
    const { page, reader, settle } = await open()
    const spare = () => page.evaluate(() => document.querySelector("#input").ariaHidden)
    assert.equal(await spare(), "true")
    await reader.getByRole("textbox").first().focus()
    await settle()
    assert.equal(await spare(), null)
    await page.keyboard.press("Tab")
    await settle()
    assert.equal(await spare(), "true")
  },
  async "a button that was pressed says its new words, and no other"() {
    const { page, get, activate, settle } = await open({}, "effects")
    const live = name => get("button", name).getAttribute("aria-live")
    assert.equal(await live("Pause"), null)
    await activate(get("button", "Pause"))
    assert.equal(await live("Go on"), "polite")
    assert.equal(await page.evaluate(() => document.querySelectorAll("[aria-live]").length), 1)
    // By mouse as well.
    await get("button", "Warm").click()
    await settle()
    assert.equal(await live("Cold"), "polite")
  },
  async "a heading that is a button is both at once"() {
    const { get, activate, focus, press } = await open({}, "gallery")
    await activate(get("button", "Lists"))
    const older = get("heading", "Older").getByRole("button", { name: "Older" })
    assert.equal(await get("button", "Older").count(), 1)
    assert.equal(await older.getAttribute("aria-expanded"), "false")
    await older.focus()
    await press("Enter")
    assert.equal(await focus(), "Older")
    assert.equal(await older.getAttribute("aria-expanded"), "true")
  },
  async "a control that changes the look of all keeps the focus, though all is made anew"() {
    const { page, get, press, focus, settle } = await open({}, "looks")
    for (const [name, how] of [["Apple", "key"], ["Material", "mouse"], ["Apple", "mouse"], ["Material", "key"]]) {
      const choice = get("radio", name)
      await choice.evaluate(el => { window.old = el })
      if (how === "mouse") await choice.click()
      else { await choice.focus(); await press("Enter") }
      await settle()
      assert.deepEqual([await focus(), await page.evaluate(() => window.old.isConnected)], [name, false], `${name}, ${how}`)
    }
  },
  async "all is the main part of a page that names none"() {
    const roles = await Promise.all(["gallery", "effects"].map(async app => { const { page } = await open({}, app); return page.evaluate(() => [document.querySelector(".flodd-reader").getAttribute("role"), document.querySelectorAll("[role=main]").length]) }))
    assert.deepEqual(roles, [["region", 1], ["main", 1]])
  },
  async "keys press buttons and switches once"() {
    const { get, press, focus, shot } = await open()
    await press("Tab")
    assert.equal(await focus(), "Dark mode")
    await shot("focus")
    await press("Space")
    assert.equal(await get("switch", "Dark mode").getAttribute("aria-checked"), "true")
    await press("Enter")
    assert.equal(await get("switch", "Dark mode").getAttribute("aria-checked"), "false")
  },
  async "a mouse click and a tap count once"() {
    for (const touch of [false, true]) {
      const { page, get, settle } = await open({ hasTouch: touch })
      const box = await get("checkbox", "Done: Connect the hosts for iOS and Android").boundingBox()
      const at = [box.x + box.width / 2, box.y + box.height / 2]
      await (touch ? page.touchscreen.tap(...at) : page.mouse.click(...at))
      await settle()
      assert.equal(await get("checkbox", "Done: Connect the hosts for iOS and Android").getAttribute("aria-checked"), "true")
      assert.equal(await page.locator(".flodd-reader [role=status]").textContent(), "2 of 3 done")
    }
  },
  async "a field takes typing and lets Tab pass both ways"() {
    const { page, get, press, focus, settle } = await open()
    await get("tab", "Network").focus()
    await press("Tab")
    assert.equal(await page.evaluate(() => document.activeElement.id), "input")
    await page.keyboard.type("Bread")
    await press("Tab")
    assert.equal(await focus(), "Add")
    await settle()
    assert.equal(await get("textbox", "New task").inputValue(), "Bread")
    // Tab selects the whole content, as in every input on the web.
    await press("Shift+Tab", "End")
    await page.keyboard.type("s")
    // Tab stops at the tab that is on.
    await press("Shift+Tab")
    assert.equal(await focus(), "Tasks")
    await press("Tab", "Enter")
    // Enter added the task and closed the keyboard. The focus stays on the field, where typing goes on.
    assert.equal(await get("button", "Breads").count(), 1)
    assert.equal(await focus(), "New task")
    await page.keyboard.type("Milk!")
    await press("Tab", "Enter")
    assert.equal(await get("button", "Milk!").count(), 1)
  },
  async "a slider moves with the arrow keys and the mouse"() {
    const { page, get, press, settle } = await open()
    const slider = get("slider", "Text size")
    await slider.focus()
    await press("ArrowRight", "ArrowRight")
    assert.equal(await slider.inputValue(), "32")
    const box = await slider.boundingBox()
    await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2)
    await settle()
    assert.equal(await slider.inputValue(), "75")
  },
  async "a slider that rests at steps goes to the next one with each arrow key"() {
    const { get, activate, press } = await open({}, "gallery")
    await activate(get("button", "Grid"))
    const low = get("slider", "Lowest price"), high = get("slider", "Highest price")
    await low.focus()
    await press("ArrowRight", "ArrowRight")
    assert.equal(await low.inputValue(), "20")
    // The app says what the value stands for.
    assert.equal(await low.getAttribute("aria-valuetext"), "2 €")
    await high.focus()
    await press("ArrowLeft", "ArrowLeft", "ArrowRight")
    assert.equal(await high.inputValue(), "90")
  },
  async "a page from right to left turns with its controls and arrow keys"() {
    const { page, get, activate, press, settle, shot } = await open({}, "gallery")
    const left = async (role, name) => (await get(role, name).boundingBox()).x
    const before = [await left("button", "Lists"), await left("button", "Menu")]
    await activate(get("button", "Menu"))
    await activate(get("menuitemradio", "Right to left"))
    assert.ok(before[0] < 210 && await left("button", "Lists") > 210)
    assert.ok(before[1] > 210 && await left("button", "Menu") < 210)
    await activate(get("button", "Grid"))
    const card = await get("button", "Card 1").boundingBox()
    await page.mouse.move(card.x + 20, card.y + 20)
    await page.mouse.wheel(-100, 0)
    await settle()
    assert.equal(await left("button", "Card 1"), card.x + 100)
    await page.mouse.wheel(0, 1200)
    await settle()
    const slider = get("slider", "Angle"), old = Number(await slider.inputValue())
    await slider.focus()
    await press("ArrowLeft", "ArrowLeft")
    assert.equal(Number(await slider.inputValue()), old + 2)
    await shot("right-to-left")
  },
  async "a dialog holds the focus and gives it back"() {
    const { page, get, press, focus, reader, shot } = await open()
    const name = "Delete: Element tree in Blood"
    await get("button", name).focus()
    await press("Enter")
    assert.equal(await reader.locator("> [role=dialog]").count(), 1)
    assert.equal(await reader.locator("> *").count(), 1)
    assert.equal(await focus(), "Delete task?")
    await press("Tab")
    assert.equal(await focus(), "Cancel")
    await shot("dialog")
    await press("Escape")
    assert.equal(await focus(), name)
    await press("Enter")
    await press("Tab", "Tab", "Enter")
    assert.equal(await get("button", name).count(), 0)
    // Its button is gone, so the focus goes to what came after it.
    assert.match(await focus(), /^Done: /)
    await page.keyboard.press("Shift+Tab")
    assert.equal(await focus(), "Add")
  },
  async "a screen gives the focus back when it closes"() {
    const { page, get, press, focus } = await open()
    await get("button", "Element tree in Blood").focus()
    await press("Enter")
    assert.equal(await focus(), "Task")
    // A field with several lines keeps Enter for itself and lets Tab go on.
    await press("Tab", "Tab")
    await page.keyboard.type("a")
    await press("Enter", "b", "Tab")
    assert.equal(await focus(), "Done")
    assert.equal(await get("textbox", "Note").inputValue(), "a\nb")
    await get("button", "Back").focus()
    await press("Enter")
    assert.equal(await focus(), "Element tree in Blood")
  },
  async "Tab scrolls a long list row by row, and a wheel leaves the focus in it"() {
    const { page, get, activate, press, focus, settle, reader, shot } = await open()
    await activate(get("tab", "Rows"))
    const list = reader.locator("[role=list]")
    assert.equal(await reader.locator("[role=listitem]").first().getAttribute("aria-setsize"), "10000")
    await get("button", "Row 1, 0").focus()
    for (let i = 0; i < 30; i++) { await page.keyboard.press("Tab"); await page.waitForTimeout(40) }
    await settle()
    assert.match(await focus(), /^Row 31, /)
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
    assert.equal(await get("button", `Row 5001, ${5000 * 5000 % 997}`).count(), 1)
  },
  async "the words of an element stand right in it for a test tool, as Maestro reads them"() {
    const { page } = await open()
    const words = await page.evaluate(() => [...document.querySelectorAll(".flodd-reader :is(.words, button, a)")].map(el => [el.textContent, [...el.childNodes].map(n => n.nodeType === 3 ? n.data : "").join("")]))
    assert.ok(words.length > 5)
    for (const [all, right] of words) assert.equal(right, all)
  },
  async "a test uses the page like any other, without waits or a switch"() {
    const context = await browser.newContext({ viewport: { width: 420, height: 800 } })
    context.setDefaultTimeout(5000)
    const page = await context.newPage()
    await page.goto(page_url("tasks").href)
    await page.getByPlaceholder("New task").fill("Milk")
    await page.getByTestId("new-task").fill("Bread")
    assert.equal(await page.getByLabel("New task").inputValue(), "Bread")
    await page.getByRole("button", { name: "Add" }).click()
    await page.getByRole("checkbox", { name: "Done: Bread" }).check()
    await page.getByText("2 of 4 done").waitFor()
    await page.getByText("Bread", { exact: true }).click()
    await page.getByTestId("title").fill("Crêpes")
    await page.getByTestId("note").fill("four\nà la carte")
    await page.getByTestId("title").press("End")
    await page.keyboard.type("!")
    assert.equal(await page.getByTestId("note").inputValue(), "four\nà la carte")
    await page.getByTestId("note").clear()
    await page.getByRole("switch", { name: "Done" }).uncheck()
    await page.goBack()
    await page.locator("#task-4").getByText("Crêpes!").waitFor()
    await page.getByTestId("delete-4").click()
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click()
    await page.getByTestId("task-4").waitFor({ state: "detached" })
    await page.getByRole("slider").fill("60")
    assert.equal(await page.getByRole("slider").inputValue(), "60")
    await page.getByText("Rows").click()
    await page.getByTestId("rows").evaluate(n => { n.scrollTop = 52 * 700 })
    await page.getByText("Row 701,").click()
    await page.getByRole("button", { name: "Row 701,", pressed: true }).waitFor()
  },
  async "a control that takes the place of another one keeps the order"() {
    const { page, get, activate } = await open({}, "gallery")
    const names = () => page.evaluate(() => [...document.querySelectorAll(".flodd-reader > [role=main] > :is(button, [role=heading])")]
      .slice(0, 4).map(n => n.getAttribute("aria-label") ?? n.textContent))
    assert.deepEqual((await names()).slice(0, 3), ["Gallery", "Dark mode", "Menu"])
    await activate(get("button", "Lists"))
    assert.deepEqual(await names(), ["Back", "Lists", "Dark mode", "Menu"])
    await activate(get("button", "Back"))
    assert.deepEqual((await names()).slice(0, 3), ["Gallery", "Dark mode", "Menu"])
  },
  async "the elements wait until a page that is pushed rests"() {
    const { page, get, settle, activate } = await open()
    await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { value: false })) // as for a person
    await page.reload()
    await activate(get("tab", "Rows"))
    await page.waitForTimeout(1200) // all of the page, see GROWS in reader.js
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
  async "a tool that turns the wheel and presses at once meets what it wants"() {
    const { page, get, activate } = await open()
    await activate(get("tab", "Rows"))
    await page.mouse.move(200, 500)
    for (const way of [300, 150, -200]) {
      await page.mouse.wheel(0, way)
      await page.waitForTimeout(80)
      const row = await page.evaluate(() => [...document.querySelectorAll(".flodd-reader button")].filter(b => /^Row /.test(b.textContent) && b.getBoundingClientRect().y > 400)[0].textContent)
      await get("button", row).click()
      assert.equal(await get("button", row).getAttribute("aria-pressed"), "true", row)
    }
  },
  async "Tab and a sideways wheel move a row that scrolls to the side"() {
    const { page, get, activate, settle } = await open({}, "gallery")
    await activate(get("button", "Grid"))
    const left = async name => (await get("button", name).boundingBox()).x
    const start = await left("Card 1")
    await get("button", "Card 5").focus()
    await settle()
    const x = await left("Card 5"), { width } = await get("button", "Card 5").boundingBox()
    assert.ok(x >= 0 && x + width <= 420, `Card 5 lies at ${x}`)
    await page.mouse.move(200, 200)
    await page.mouse.wheel(-5000, 0)
    await settle()
    assert.equal(await left("Card 1"), start)
  },
  async "a right click holds, and Tab turns pages and opens swiped rows"() {
    const { page, get, activate, press, focus, settle } = await open({}, "gallery")
    await activate(get("button", "Gestures"))
    await get("button", "Hold me").click({ button: "right" })
    await settle()
    assert.equal(await get("button", "Held").count(), 1)
    // The delete button lies beside the row until something goes to it.
    const remove = get("button", "Delete").first()
    const away = await remove.boundingBox()
    assert.ok(away.x + away.width > 420)
    await remove.focus()
    await settle()
    await settle()
    const { x, width } = await remove.boundingBox()
    assert.ok(x >= 0 && x + width <= 420, `it lies at ${x}`)
    await activate(remove)
    assert.equal(await get("button", "Invitation").count(), 0)
    // The keys go on beside the row that is gone, and with a button that something new above it moved.
    assert.equal(await focus(), "Invoice")
    await activate(get("button", "Notices"))
    await get("button", "Check").focus()
    await press("Enter")
    assert.equal(await get("status", "").filter({ hasText: "The @ is missing here." }).count(), 1)
    assert.equal(await focus(), "Check")
  },
  async "arrow keys move a row, and the focus goes with it"() {
    const { page, reader, get, activate, press, focus } = await open({}, "gallery")
    await activate(get("button", "Gestures"))
    const names = async () => (await reader.getByRole("slider").evaluateAll(all => all.map(n => n.getAttribute("aria-label").split(" ")[1]))).join(" ")
    assert.equal(await names(), "Bread Milk Apples Coffee Noodles")
    await get("slider", "Move Bread").focus()
    await press("ArrowDown")
    assert.equal(await names(), "Milk Bread Apples Coffee Noodles")
    await press("ArrowDown")
    assert.equal(await names(), "Milk Apples Bread Coffee Noodles")
    await press("ArrowUp")
    assert.equal(await names(), "Milk Bread Apples Coffee Noodles")
    assert.equal(await focus(), "Move Bread")
    assert.equal(await get("slider", "Move Bread").getAttribute("aria-valuetext"), "2")
  },
  async "typing offers words, and a wrong field says so"() {
    const { page, get, activate, settle } = await open({}, "gallery")
    await activate(get("button", "Notices"))
    await get("textbox", "Search a country").focus()
    await page.keyboard.type("land")
    await settle()
    await activate(get("button", "Finland"))
    assert.equal(await get("button", "Finland").count(), 0)
    // The field still has the focus, so the input stands in its place.
    assert.equal(await page.evaluate(() => document.activeElement.value), "Finland")
    await activate(get("button", "Check"))
    const field = get("textbox", "Email"), said = async () => [await field.getAttribute("aria-required"), await field.getAttribute("aria-invalid"), await field.evaluate(n => document.getElementById(n.getAttribute("aria-describedby"))?.textContent)]
    assert.deepEqual(await said(), ["true", "true", "The @ is missing here."])
    // The input that stands in the place of the field says the same.
    await field.focus()
    await settle()
    assert.deepEqual(await said(), ["true", "true", "The @ is missing here."])
    await page.keyboard.type("a@b")
    await settle()
    assert.deepEqual(await said(), ["true", null, undefined])
  },
  async "arrows move in tabs, choices and menus, where Tab stops once"() {
    const { get, press, focus } = await open()
    await get("tab", "Tasks").focus()
    await press("ArrowRight")
    assert.equal(await focus(), "Rows")
    assert.equal(await get("tab", "Rows").getAttribute("aria-selected"), "true")
    // A bar of tabs has nothing below, so the page scrolls.
    await press("ArrowLeft", "ArrowLeft")
    assert.equal(await focus(), "Network")
    await press("Home", "Tab")
    assert.ok(!["Tasks", "Rows", "Pictures", "Network"].includes(await focus()), await focus())
    await press("Shift+Tab")
    assert.equal(await focus(), "Tasks")

    const gallery = await open({}, "gallery")
    await gallery.get("button", "Menu").focus()
    assert.equal(await gallery.get("button", "Menu").getAttribute("aria-expanded"), "false")
    await gallery.press("Enter")
    const menu = gallery.reader.getByRole("menu", { name: "Menu" })
    assert.equal(await menu.getByRole("menuitemradio", { checked: true }).count(), 1)
    const first = await gallery.focus()
    await gallery.press("ArrowDown", "ArrowUp", "ArrowUp")
    assert.equal(await gallery.focus(), "Right to left")
    // Going there chooses nothing.
    assert.equal(await menu.getByRole("menuitemradio", { name: "Right to left" }).getAttribute("aria-checked"), "false")
    await gallery.press("End", "ArrowDown")
    assert.equal(await gallery.focus(), first)
    await gallery.press("Escape")
    assert.equal(await gallery.focus(), "Menu")
  },
  async "the parts of a page and a table say what they are"() {
    const { page, get, reader, activate } = await open({}, "gallery")
    assert.equal(await reader.getByRole("main").count(), 1)
    const places = reader.getByRole("navigation")
    assert.equal(await places.locator("[aria-current=page]").textContent(), "Controls, 3")
    await activate(places.getByRole("button", { name: "Lists" }))
    const more = get("button", "More details")
    assert.equal(await more.getAttribute("aria-expanded"), "false")
    await activate(more)
    assert.equal(await more.getAttribute("aria-expanded"), "true")
    await activate(get("button", "Grid"))
    await page.mouse.move(200, 400)
    await page.mouse.wheel(0, 500)
    const table = reader.getByRole("table")
    await table.waitFor({ state: "attached" })
    assert.equal(await table.getByRole("columnheader").count(), 3)
    const rows = await table.getByRole("row").count()
    assert.equal(await table.getByRole("cell").count(), (rows - 1) * 3)
    assert.ok((await table.getByRole("cell").first().textContent()).length > 2)
    const sorted = () => table.getByRole("columnheader").evaluateAll(all => all.map(n => n.ariaSort))
    assert.deepEqual(await sorted(), ["ascending", null, null])
    await activate(table.getByRole("button", { name: "Item" }))
    assert.deepEqual(await sorted(), ["descending", null, null])
  },
  async "words and names float over the page beside their control"() {
    const { page, get, activate, settle, shot } = await open({}, "gallery")
    await activate(get("button", "Notices"))
    const below = async () => (await get("textbox", "Email").boundingBox()).y
    const start = await below()
    await get("textbox", "Search a country").focus()
    await page.keyboard.type("land")
    await settle()
    assert.equal(await below(), start)
    await shot("words")
    const word = await get("button", "Finland").boundingBox()
    await page.mouse.click(word.x + 20, word.y + word.height / 2)
    await settle()
    assert.equal(await get("textbox", "Search a country").inputValue(), "Finland")
    assert.equal(await get("button", "Finland").count(), 0)
    // A resting mouse shows the name in the look of the app, and the browser does not say it a second time.
    const eye = await get("button", "Show password").boundingBox()
    const clip = { x: eye.x - 60, y: eye.y + eye.height + 6, width: eye.width + 60, height: 24 }
    const before = await page.screenshot({ clip })
    await page.mouse.move(eye.x + eye.width / 2, eye.y + eye.height / 2)
    await page.waitForTimeout(700)
    await settle()
    await shot("tip")
    assert.ok(!before.equals(await page.screenshot({ clip })))
    assert.equal(await page.evaluate(() => document.querySelector("canvas").title), "")
  },
  async "a login that the browser fills in reaches the app and leaves the focus alone"() {
    const { page, get, activate, settle } = await open({}, "gallery")
    await activate(get("button", "Notices"))
    // Autofill does not move the focus, but sends the events of a visit.
    const fill = (name, text) => page.getByLabel(name, { exact: true }).evaluate((el, text) => {
      el.dispatchEvent(new FocusEvent("focus"))
      el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true }))
      el.value = text
      for (const type of ["input", "change"]) el.dispatchEvent(new Event(type, { bubbles: true }))
      el.dispatchEvent(new FocusEvent("blur"))
    }, text)
    const seen = async () => {
      await activate(get("button", "Show password"))
      const values = [await get("textbox", "Email").inputValue(), await get("textbox", "Password").inputValue()]
      await activate(get("button", "Hide password"))
      return values
    }
    await fill("Email", "dana@example.org")
    await fill("Password", "Secret 7")
    await settle()
    assert.equal(await page.evaluate(() => document.activeElement.tagName), "BODY")
    assert.deepEqual(await seen(), ["dana@example.org", "Secret 7"])
    // Another login, chosen in the list below the first field.
    await get("textbox", "Email").focus()
    await fill("Email", "eva@example.org")
    await fill("Password", "Other 8")
    await settle()
    assert.equal(await page.evaluate(() => document.activeElement.autocomplete), "email")
    await page.keyboard.type("!")
    await settle()
    assert.deepEqual(await seen(), ["eva@example.org!", "Other 8"])
  },
  async "a field opens its keyboard, and a password stays hidden"() {
    const { page, reader, get, activate, press, settle, shot } = await open({}, "gallery")
    const has = names => page.evaluate(names => { const a = document.activeElement; return names.map(n => a[n]).join(" ") }, names)
    const kinds = ["id", "type", "inputMode", "autocapitalize", "spellcheck"]
    // As on every page, a password input has no role, so it is found by its label.
    const password = page.getByLabel("Password", { exact: true })
    await activate(get("button", "Notices"))
    await get("textbox", "Email").focus()
    assert.equal(await has(kinds), " text email none false")
    // The phone writes the digits from a message here.
    await get("textbox", "Code from the message").focus()
    assert.equal(await has([...kinds, "autocomplete"]), " text numeric none false one-time-code")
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
    assert.equal(await has(["textContent"]), "Show password")
    assert.equal(await password.inputValue(), "")
    assert.equal(await password.getAttribute("type"), "password")
    await activate(get("button", "Show password"))
    assert.equal(await password.inputValue(), "Abéc")
    await activate(get("button", "Hide password"))
    await password.fill("neu")
    await settle()
    assert.ok(!(await reader.innerHTML()).includes("neu"))
    await password.fill("Abéd")
    await activate(get("button", "Show password"))
    assert.equal(await password.inputValue(), "Abéd")
    await press("Tab")
    await get("textbox", "Password").focus()
    assert.equal(await has(["id", "value", "autocapitalize", "spellcheck"]), " Abéd none false")
    await press("Shift+Tab")
    await activate(get("button", "Back"))
  },
  async "a link inside a paragraph is a button and can be clicked"() {
    const { page, reader, get, activate, settle } = await open({}, "gallery")
    await activate(get("button", "Grid"))
    assert.equal(await reader.getByText("A paragraph can be bold, coloured and large and hold links, such as to the page of gestures or to the web.", { exact: true }).count(), 1)
    const link = get("button", "to the page of gestures")
    // Only a button without words of its own shows its name to a mouse.
    assert.equal(await get("button", "Menu").getAttribute("title"), "Menu")
    assert.equal(await get("button", "Card 1").getAttribute("title"), null)
    assert.equal(await link.count(), 1)
    await link.focus()
    await settle()
    const box = await link.boundingBox()
    await page.mouse.click(box.x + 4, box.y + box.height / 2)
    await settle()
    assert.equal(await reader.getByRole("heading", { name: "Gestures", exact: true }).count(), 1)
  },
  async "a mouse pulls a page by its bar"() {
    const { page, get, settle } = await open({}, "gallery")
    const top = async () => (await get("heading", "Buttons").boundingBox()).y
    const start = await top()
    await page.mouse.move(414, 80)
    await page.mouse.down()
    await page.mouse.move(414, 180, { steps: 4 })
    await page.mouse.up()
    await settle()
    assert.ok(await top() < start - 50)
    // Nothing holds it any more.
    const rest = await top()
    await page.mouse.move(414, 300)
    await settle()
    assert.equal(await top(), rest)
  },
  async "a sideways wheel leaves a pager on a whole page"() {
    const { page, get, reader, activate, settle } = await open({}, "gallery")
    await activate(get("button", "Gestures"))
    const at = async name => (await reader.getByText(name, { exact: true }).boundingBox())?.x
    const start = await at("Page 1")
    await page.mouse.move(200, 220)
    await page.mouse.wheel(120, 0)
    await settle()
    await settle()
    assert.equal(await at("Page 1"), start)
    await page.mouse.wheel(260, 0)
    await settle()
    await settle()
    // The digits differ in width.
    assert.ok(Math.abs(await at("Page 2") - start) < 6)
  },
  async "a turned button is where it is seen, for a reader and for a click"() {
    const { page, get, activate, settle } = await open()
    await activate(get("tab", "Pictures"))
    const card = get("button", "Tap me")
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
    await activate(get("tab", "Pictures"))
    const photo = page.getByRole("img", { name: "Sunset over mountain ridges", exact: true }).first()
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
    await activate(get("button", "Further away"))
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
