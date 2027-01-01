// Screen readers, the Tab key, find in page, and test tools. The app is one picture, so this always keeps invisible
// elements over it, one for each entry of the core's semantics list. The browser gives them focus, keys and names; what
// they are asked to do goes back to the core. Touch and mouse still go to the core as before.
import { ACT, FLAG, PURPOSE, ROLE, SENSE } from "./numbers.js"
import { lay } from "./screen.js"
import { secrecy } from "./typing.js"

const NOWHERE = 0xffffffff // an entry that lies in no other
const PIECE = 10 // numbers of a line of text, see packages/flodd/host/reader.blood
//#ifdef TEXTS
// What a browser may fill in, by the purpose of a field, see `flodd.embed.Host.field`.
const FILLS = ["off", "url", "email", "off", "tel", "current-password", "current-password", "username", "new-password", "off", "one-time-code"]
const FIELDS = `
.flodd-reader .field > * { width: 100%; height: 100%; font-size: 16px; cursor: text; user-select: text; -webkit-user-select: text }
.flodd-reader .field > ::placeholder { color: transparent }
.flodd-reader .field > ::selection { background: none }
.flodd-reader .field > :autofill { opacity: 0 }`
//#endif
// While the picture moves, the elements wait until it rests this long, but not longer than the second. Making them takes
// a slow phone some milliseconds, which would hold up a page that is pushed. So it waits for that page to rest, and counts the second
// time only from COAST after the last push. A test tool would take the old places for those of a page that rests, and press what is
// there now, so for one they are always new.
const PAUSE = 100, LONGEST = 500, COAST = 1000
// The first list has only what is near the window, so that the start of a slow phone stays short. All of the page follows this much later.
const GROWS = 1000
// How long the words of the page are laid on the picture at a time, in ms, so that nothing that moves waits for it.
const LAYS = 4

const ROLES = {
  [ROLE.heading]: "heading", [ROLE.status]: "status", [ROLE.checkbox]: "checkbox", [ROLE.switch]: "switch", [ROLE.progress]: "progressbar",
  [ROLE.image]: "img", [ROLE.group]: "group", [ROLE.list]: "list", [ROLE.row]: "listitem", [ROLE.dialog]: "dialog",
  [ROLE.navigation]: "navigation", [ROLE.main]: "main", [ROLE.alert]: "alert",
//#ifdef SETS
  [ROLE.tabs]: "tablist", [ROLE.menu]: "menu", [ROLE.choices]: "radiogroup",
//#endif
//#ifdef TABLES
  [ROLE.table]: "table", [ROLE.cell]: "cell", [ROLE.head]: "columnheader",
//#endif
}
//#ifdef SETS
// The role of a choice in these boxes, and what says that it is on.
const SETS = {
  [ROLE.tabs]: ["tab", "aria-selected"], [ROLE.menu]: ["menuitemradio", "aria-checked"], [ROLE.choices]: ["radio", "aria-checked"],
  [ROLE.navigation]: [null, "aria-current"],
}
//#endif
const TAGS = { [ROLE.button]: "button", [ROLE.checkbox]: "button", [ROLE.switch]: "button", [ROLE.choice]: "button", [ROLE.slider]: "input", [ROLE.link]: "a" }

// Android draws a selection in pieces that round corners clip, so what holds words has none.
const CSS = `
.flodd-reader, .flodd-reader * { position: absolute; box-sizing: border-box; margin: 0; padding: 0; border: 0; background: none;
  color: transparent; font: 14px/1.2 sans-serif; white-space: nowrap; overflow: clip; outline: none; appearance: none; -webkit-appearance: none; border-radius: 8px;
  caret-color: transparent; resize: none; touch-action: pinch-zoom; user-select: text; -webkit-user-select: text; cursor: inherit; forced-color-adjust: none; -webkit-tap-highlight-color: transparent }
.flodd-reader button { padding: 0 16px; font-size: 16px; text-align: left; white-space: normal }
.flodd-reader a { text-decoration: none; -webkit-touch-callout: default }
.flodd-reader :is(button, input, .fixed), .flodd-reader :is(button, .fixed) * { user-select: none; -webkit-user-select: none }
.flodd-reader .words { white-space: pre-wrap; overflow-wrap: break-word; cursor: var(--over, text) }
.flodd-reader .flows { position: static; overflow: visible; font: inherit; white-space: inherit }
.flodd-reader .lines { white-space: pre; text-align: left; unicode-bidi: plaintext; text-rendering: geometricPrecision }
.flodd-reader :is(.words, .lines, .lines > span) { border-radius: 0 }
.flodd-reader .lines > span { position: static; white-space: pre; font: inherit }
.flodd-reader .lines > .ends::after { content: "\\a" }
.flodd-reader .lines > .gap { font-size: 0 }
.flodd-reader ::selection { background: color-mix(in srgb, Highlight 45%, transparent) }
.flodd-reader .scrolls { overflow: hidden scroll; scrollbar-width: none; overscroll-behavior: contain; scroll-behavior: auto }
.flodd-reader ::-webkit-slider-thumb { appearance: none; -webkit-appearance: none; width: 24px; height: 100%; background: none }
.flodd-reader ::-moz-range-thumb { width: 24px; height: 100%; border: 0; background: none }
.flodd-reader ::-moz-range-track { background: none }
.flodd-reader :is(a, button, input, textarea, .scrolls):focus-visible { outline: 2px solid #1a5fd0; outline-offset: 2px; box-shadow: 0 0 0 2px #fff }
.flodd-reader :is(.tight, .scrolls):focus-visible { outline-offset: -2px; box-shadow: inset 0 0 0 4px #fff }
.flodd-reader :focus-within { overflow-clip-margin: 4px }
.flodd-reader .typed > :focus-visible,
.flodd-reader.pressed :is(a, button, .scrolls):focus-visible { outline: none; box-shadow: none }`

// `acted` runs after a request changed the app, `now` draws a frame at once, `leave` takes the focus from the field,
// `keyboard` is the answer of typing.js.
export function reader({ e, app, canvas, acted, now, leave, keyboard, link }) {
  const style = document.createElement("style")
  style.textContent = CSS
//#ifdef TEXTS
  style.textContent += FIELDS
//#endif
  document.head.append(style)
  // Maestro turns the wheel only over an element of this name, and scrolls the page otherwise, which has nothing to scroll.
  const root = document.createElement("flutter-view")
  root.className = "flodd-reader"
  root.tabIndex = -1
  // Over the canvas that shows the first frames, see screen.js.
  const over = canvas.nextElementSibling
  ;(over?.localName === "canvas" ? over : canvas).after(root)
  // The core moves what lies to the side into sight. The browser must not do it a second time.
  root.addEventListener("scroll", ev => { if (ev.target.scrollLeft) ev.target.scrollLeft = 0 }, true)
  // The elements say everything; the picture itself has nothing to add.
  root.setAttribute("aria-label", canvas.getAttribute("aria-label") ?? "")
  canvas.removeAttribute("aria-label")
  canvas.setAttribute("aria-hidden", "true")

  const known = new Map() // key of an entry: { el, tag, role, ... } as last written
  const info = e.blood_alloc(16, 16) >>> 0
  let words = 0, count = 0, text = 0, bytes = 0
  let dirty = true, last = 0, before = 0, pushed = -COAST, timer = 0, urgent = false, quiet = false
  // Keys of elements that had the focus when they went away, for the way back from a dialog or screen.
  const trail = []
  let order = [] // all of them, as in the list
  let laying = 0 // the timer of `align`
  let editing = null, pressed = null
  // The Tab key, the list of headings and the search of the browser reach only what is there. A test tool gets it at once.
  const tool = navigator.webdriver
  let whole = tool
//#ifdef GOALS
  // What was pressed last, or `root` while the address of the page names a part of it, until the person does something else. Where the app
  // scrolls to then, the keyboard and a reader go on, as after a link within any page.
  let left = location.hash ? root : null, goal = NOWHERE
  const leaves = node => { left = node; goal = NOWHERE }
//#endif

  // What was pressed says its new words once, such as "Copied". Later it may change for other reasons, such as the time on it.
  const speaks = node => { node.news = 2; attribute(node, "aria-live", "polite") }

  const act = (id, kind, value = 0) => {
    urgent = true
    const bits = e.fl_action(app, id, kind, value)
    acted()
    return bits
  }

  // Answers null when nothing changed.
  function read() {
    for (;;) {
      new Uint32Array(e.memory.buffer, info, 4)[2] = whole ? 1 : 0
      const answer = e.fl_semantics(app, words, count * SENSE.words, text, bytes, info, 4)
      const [items, length, part, lines] = new Uint32Array(e.memory.buffer, info, 4)
//#ifdef GOALS
      // It is told once.
      if (part !== NOWHERE) goal = part
//#endif
      if (answer === SENSE.new) return [items, lines]
      if (answer !== SENSE.too_small) return null
      if (words) e.blood_free(words, count * SENSE.words * 4)
      if (text) e.blood_free(text, bytes)
      count = Math.max(64, items * 2 + lines)
      bytes = Math.max(1024, length * 2)
      words = e.blood_alloc(count * SENSE.words * 4, 16) >>> 0
      text = e.blood_alloc(bytes, 16) >>> 0
      if (!words || !text) throw new Error("out of memory")
    }
  }

  // What the input of typing.js says like the field that it stands for.
  let likewise = []
//#ifdef STATES
  likewise = ["aria-invalid", "aria-required", "aria-describedby"]
//#endif
//#ifdef TEXTS
  // Puts the input of typing.js in the place of a field, or of none. Only one of both has the name.
  const ownName = keyboard.input().getAttribute("aria-label")
  let seat = keyboard.input()
  function standIn(node) {
    if (editing && editing !== node) { stand(editing, false); editing.el.classList.remove("typed") }
    editing = node
    const next = keyboard.input(), itself = next === node?.own
    if (seat && seat !== next) seat.setAttribute("aria-label", ownName)
    node?.el.classList.toggle("typed", itself)
    seat = root.contains(next) ? null : next
    if (itself) stand(node, false)
    if (!seat) return
    if (node) stand(node, true)
    const name = node?.label || ownName
    if (seat.getAttribute("aria-label") !== name) seat.setAttribute("aria-label", name)
    for (const state of likewise) {
      const value = node?.set[state] ?? null
      if (seat.getAttribute(state) === value) continue
      if (value === null) seat.removeAttribute(state)
      else seat.setAttribute(state, value)
    }
  }
  function stand(node, away) {
    attribute(node, "role", away ? "group" : null)
    attribute(node, "aria-owns", away ? seat.id : null)
    attribute(node, "aria-hidden", away ? "true" : null, node.own)
    attribute(node, "aria-label", away ? null : node.label || null, node.own)
  }
  // The field shows at once what is typed, for a tool that reads it back.
  document.addEventListener("input", ev => {
    if (editing && !editing.secret && ev.target === seat) editing.own.value = editing.set.value = seat.value
  })

  // A field is a box with a real input in it, which autofill and test tools fill in. While it is typed into, the input of
  // typing.js has the focus and stands in its place, unless typing.js takes this one.
  keyboard.owned(id => [...known.values()].find(n => n.role === ROLE.field && (Number(n.id & 0x3fffffffn) | 0x40000000) === id)?.own)
  function makeField(node, lines) {
    const { id, el } = node
    const own = node.own = document.createElement(lines ? "textarea" : "input")
    el.className = "field"
    el.append(own)
    const type = () => {
      act(id, ACT.focus)
      keyboard.mirror()
      // The next Tab may come before the next list.
      standIn(node)
    }
    // The Tab key and test tools select the whole text when they come, so that typing replaces it. The event for that may be
    // later than the first letter, so the end of a script that calls focus() and select() counts too.
    const selected = () => {
      if (editing !== node || own === keyboard.input() || !own.value || own.selectionStart !== 0 || own.selectionEnd !== own.value.length) return
      own.setSelectionRange(own.value.length, own.value.length)
      keyboard.selectAll()
    }
    // Autofill sends events for a focus and a key that are not there.
    const real = () => document.activeElement === own
    own.addEventListener("focus", () => { if (!quiet && !keyboard.taking() && real()) { type(); queueMicrotask(node.secret ? keyboard.selectAll : selected) } })
    own.addEventListener("select", selected)
    // A letter goes on into the input, which has the focus by then.
    own.addEventListener("keydown", ev => {
      if (own === keyboard.input() || !real() || ev.ctrlKey || ev.metaKey || ev.altKey || ["Tab", "Escape", "Shift"].includes(ev.key)) return
      if (ev.key === "Enter") ev.preventDefault()
      type()
    })
    const filled = () => {
      const text = own.value
      if (own === keyboard.input() || text === node.set.value) return
      if (editing === node || real()) { type(); return keyboard.replace(text) }
      // Filled in from outside. The focus stays where it is.
      const back = editing
      act(id, ACT.focus)
      keyboard.put(text)
      node.set.value = text
      if (back) act(back.id, ACT.focus)
      else leave()
      keyboard.mirror()
    }
    own.addEventListener("input", filled)
    own.addEventListener("change", filled)
    return type
  }
//#endif

  // Only these may leave the app: an address can come from outside, and `javascript:` would run in the page.
  function address(text) {
    try {
      // "#" starts an address of the app itself.
      const url = new URL(text.startsWith("#") ? link(text.slice(1)) : text, document.baseURI)
      return ["http:", "https:", "mailto:", "tel:"].includes(url.protocol) ? url.href : null
    } catch { return null }
  }
  // These clicks on a link are for the browser: a new tab or window, or a download.
  const forBrowser = ev => ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey || ev.button > 0

  // A cell of a table says its words itself, or holds elements that do.
  const kind = (role, flags, said, heads) => role === ROLE.field && flags & FLAG.lines ? `${role} lines` : (role === ROLE.cell || role === ROLE.head) && said ? `${role} words` : heads ? `${role} heads` : `${role}`
  const isText = role => role === ROLE.text || role === ROLE.heading || role === ROLE.status || role === ROLE.alert

  function make(id, role, flags, said, heads) {
    const el = document.createElement(TAGS[role] ?? "div")
    const node = { id, el, own: el, role, kind: kind(role, flags, said, heads), set: {}, box: "", scroll: 0, spacer: null, parent: null }
    if (isText(role)) el.className = "words"
    if (ROLES[role]) el.setAttribute("role", node.set.role = ROLES[role])
    if (el.type === "submit") el.type = "button"
    if (role === ROLE.heading) el.tabIndex = -1
    if (role === ROLE.dialog) { el.setAttribute("aria-modal", "true"); el.tabIndex = -1 }
    if (role === ROLE.menu) el.tabIndex = -1
    if (role === ROLE.progress) { el.setAttribute("aria-valuemin", "0"); el.setAttribute("aria-valuemax", "100") }
    if (role === ROLE.slider) {
      Object.assign(el, { type: "range", min: 0, max: 100, step: 1 })
      // The app may round, and the next key goes on from there, however soon it comes.
      el.addEventListener("input", () => { act(id, ACT.set, el.value / 100); now() })
      // The picture follows the finger; the browser's own slider must not.
      el.addEventListener("touchstart", ev => ev.preventDefault(), { passive: false })
    }
//#ifdef TEXTS
    if (role === ROLE.field) node.type = makeField(node, flags & FLAG.lines)
//#endif
    if (role === ROLE.scroll || role === ROLE.list) {
      el.classList.add("scrolls")
      el.tabIndex = -1
      node.spacer = document.createElement("div")
      node.spacer.setAttribute("aria-hidden", "true")
      node.spacer.style.cssText = "top:0;width:1px"
      el.append(node.spacer)
      // The browser scrolls to what a reader or the Tab key goes to.
      node.follow = () => {
        if (Math.abs(el.scrollTop - node.scroll) < 1) return false
        node.shown = el.scrollTop
        act(id, ACT.scroll, el.scrollTop)
        return true
      }
      el.addEventListener("scroll", node.follow)
    }
    return node
  }

  // These listen to all elements at once: a screen reader calls each one "clickable" that has a listener of its own.
  const node_of = el => {
    for (const all = [...known.values()]; el; el = el.parentNode) {
      const node = all.find(n => n.el === el || n.own === el)
      if (node) return node
    }
  }
  // Clicks with a finger or mouse have a count and reached the core as pointer events already.
  root.addEventListener("click", ev => {
    const node = node_of(ev.target)
    if (!node) return
    ev.stopPropagation()
    if (node.role === ROLE.link) {
      if (forBrowser(ev)) return
      ev.preventDefault()
    }
    if (ev.detail !== 0) return
    if (node.type) node.type()
    else if (node.taps) {
      speaks(node)
//#ifdef GOALS
      leaves(node)
//#endif
      act(node.id, ACT.tap)
    }
  })
  // A right click or the menu key. A finger that rests has reached the core already.
  root.addEventListener("contextmenu", ev => {
    let node = node_of(ev.target)
    // A finger that rests on a link opens the browser's menu for it.
    if (node?.role === ROLE.link && !node.holds) return ev.stopPropagation()
    while (node && !node.holds) node = node.parent
    if (!node || ev.pointerType === "touch") return
    ev.preventDefault()
    act(node.id, ACT.hold)
  })

  const attribute = (node, name, value, el = node.el) => {
    if ((node.set[name] ?? null) === value) return
    node.set[name] = value
    if (value === null) el.removeAttribute(name)
    else el.setAttribute(name, value)
  }
  const top = { el: root, set: {} }
  // A browser sees no end of a line between elements that have a place of their own, and a phone that is to select "Next" in "end.Next" takes that for an
  // address. So what can be selected holds its words in paragraphs, but for a test tool, which may look for the words right in the element, as Maestro does.
  const flows = node => node.el.localName !== "button"
  const words_of = (node, text) => {
    if (node.set.text === text) return
    node.el.said = node.set.text = text
    node.sign = ""
    node.el.textContent = text
    if (tool || !flows(node)) return
    const own = document.createElement("div")
    own.className = "flows"
    own.append(...node.el.childNodes)
    node.el.append(own)
  }
  const percent = v => `${Math.round(v * 100)}`

  // `look` is what it has beside its place.
  function dress(node, look = node.look ?? "") {
    node.look = look
    if (node.box !== node.place + look) node.el.style.cssText = node.box = node.place + look
  }

  // The fonts of the app, by their numbers in the core. The browser's own text lies over the picture in them, letter on letter, so that its search and
  // its selection mark what one sees.
  const faces = []
  function bring(face) {
    if (faces[face]) return false
    const length = Number(e.fl_font(app, face, 0, 0)), at = e.blood_alloc(length, 16) >>> 0
    e.fl_font(app, face, at, length)
    document.fonts.add(faces[face] = new FontFace(`flodd${face}`, new Uint8Array(e.memory.buffer, at, length).slice()))
    e.blood_free(at, length)
    return true
  }

  const texts = () => {
    const utf8 = new Uint8Array(e.memory.buffer, text, bytes), decoder = new TextDecoder()
    return (at, length) => length ? decoder.decode(utf8.subarray(at, at + length)) : ""
  }

  // Lays the words of each entry on those of the picture, all of them `atOnce` or a few at a time. Behind `items` entries the list has `lines`. It stays in
  // the memory until the next one, which begins this anew and skips what lies there already.
  function align(items, lines, atOnce) {
    const until = atOnce ? Infinity : performance.now() + LAYS
    // Answers true when the time is over, and goes on a moment later.
    const late = () => performance.now() > until && (laying = setTimeout(align, 0, items, lines))
    const pieces = kind => new kind(e.memory.buffer, words + items * SENSE.words * 4, lines * PIECE)
    // Memory may grow here, so the rest is looked at only then.
    for (let i = 0; i < lines; i++) if (bring(pieces(Uint32Array)[i * PIECE + 1]) && late()) return
    const w = new Uint32Array(e.memory.buffer, words, items * SENSE.words), l = pieces(Uint32Array), f = pieces(Float32Array), part = texts()
    for (let i = 0; i < l.length;) {
      const from = i, node = order[l[i]], [start, length] = w.subarray(l[i] * SENSE.words + 11), flow = flows(node)
      let sign = ""
      for (; l[i] === l[from]; i += PIECE) sign += [l[i + 1], l[i + 2] - start, l[i + 3], f[i + 4] - node.x, f[i + 5] - node.y, f.subarray(i + 6, i + PIECE)] + ";"
      // What has its name in an attribute shows no text.
      if (node.sign === sign || node.set.text === undefined) continue
      node.sign = sign
      let blocks = [], block = null, done = start, look, left, pen, row, end = node.y
      // What the picture does not show, such as the comma between two texts of a button, takes no room, but the space at the end of a line stays in it.
      const add = (to, kind, css = "") => {
        const text = part(done, to - done)
        done = to
        if (!text) return ""
        if (kind === "gap" && !text.trim() && block.lastChild) block.lastChild.append(text)
        else {
          const span = document.createElement("span")
          span.textContent = text
          span.className = kind
          span.style.cssText = css
          block.append(span)
        }
        return text
      }
      for (let at = from; at < i; at += PIECE) {
        const [x, y, wide, high, size, gap] = f.subarray(at + 4), font = line => `font:${size}px/${line}px flodd${l[at + 1]},system-ui,sans-serif;`
        const between = block && add(l[at + 2], "gap")
        if (block && Math.abs(y - row - high) < .1) {
          if (!between.includes("\n") && block.lastChild) block.lastChild.className = "ends"
          pen = left
        } else if (!block || Math.abs(y - row) > .1) {
          look = font(high)
          left = pen = x
          blocks.push(block = document.createElement("div"))
          block.className = flow ? "flows lines" : "lines"
          block.style.cssText = look + (flow ? `margin:${y - end}px 0 0 ${x - node.x}px` : `left:${x - node.x}px;top:${y - node.y}px`)
        }
        row = y
        end = y + high
        add(l[at + 2] + l[at + 3], "", `${font(high) === look ? "" : font(0)}${gap ? `letter-spacing:${gap}px;` : ""}${Math.abs(x - pen) > .01 ? `margin-left:${x - pen}px` : ""}`)
        pen = x + wide
      }
      add(start + length, "gap")
      node.el.replaceChildren(...blocks)
      if (late()) return
    }
  }

  // `ahead` is the one before it in the list.
  function write(node, s, above, ahead) {
    const { el, role } = node
    const [x, y] = above ? [s.x - above.x, s.y - above.y + above.scroll] : [s.x, s.y]
    node.place = `left:${x}px;top:${y}px;width:${s.w}px;height:${s.h}px;`
    dress(node)
    // Most tools look for `id`, Playwright's getByTestId for the other.
    if (!ahead?.wrong) attribute(node, "id", s.testId || null, node.own)
    attribute(node, "data-testid", s.testId || null, node.own)
    // The arrow keys move a slider the way it is seen.
    attribute(node, "dir", s.flags & FLAG.back ? "rtl" : null, node.own)
    node.x = s.x; node.y = s.y; node.h = s.h; node.taps = !!(s.flags & FLAG.taps); node.holds = !!(s.flags & FLAG.holds)
//#ifdef STATES
    const wrong = !!(s.flags & FLAG.wrong)
    attribute(node, "aria-invalid", wrong ? "true" : null, node.own)
    attribute(node, "aria-required", s.flags & FLAG.needed ? "true" : null, node.own)
    attribute(node, "aria-expanded", s.flags & FLAG.open ? "true" : s.flags & FLAG.shut ? "false" : null)
    if (!wrong) attribute(node, "aria-describedby", null, node.own)
    // The text right after what is wrong says why.
    if (ahead?.wrong && (role === ROLE.status || role === ROLE.alert)) {
      attribute(node, "id", s.testId || `why-${node.id}`)
      attribute(ahead, "aria-describedby", el.id, ahead.own)
    }
    node.wrong = wrong
//#endif
    if (isText(role)) {
      if (!node.kind.endsWith("heads")) words_of(node, s.label)
      // In its size on the screen, until its lines are there.
      if (!node.sign) dress(node, `font-size:${s.value}px`)
      return
    }
    // The name of a button is text, as everywhere on the web, so that tools and find in page see it.
    if (node.news && node.set.text !== s.label && !--node.news) attribute(node, "aria-live", null)
    if (TAGS[role] === "button" || role === ROLE.link) words_of(node, s.label)
    else if (node.kind.endsWith("words")) words_of(node, s.label)
    else if (role !== ROLE.field) attribute(node, "aria-label", s.label || null)
    if (role === ROLE.group || role === ROLE.image) attribute(node, "role", s.label ? ROLES[role] : null)
    if (role === ROLE.checkbox || role === ROLE.switch) attribute(node, "aria-checked", `${!!(s.flags & FLAG.on)}`)
//#ifdef TABLES
    // Only in a table is a cell one, and its lines are no list.
    const table = node.table = role === ROLE.table ? node : above?.table
    if (role === ROLE.cell || role === ROLE.head) attribute(node, "role", table ? ROLES[role] : null)
    if (role === ROLE.head) attribute(node, "aria-sort", s.flags & FLAG.on ? s.value ? "descending" : "ascending" : null)
    if (table && role === ROLE.list) {
      attribute(node, "role", "rowgroup")
      // Only the lines near the window are there.
      attribute(table, "aria-rowcount", `${s.row + 1}`)
    }
    if (role === ROLE.row && above?.role !== ROLE.list) return attribute(node, "role", table ? "row" : null)
    if (role === ROLE.row && table) { attribute(node, "role", "row"); return attribute(node, "aria-rowindex", `${s.row + 2}`) }
//#endif
    if (role === ROLE.button) {
      attribute(node, "aria-disabled", node.taps ? null : "true")
      // A mouse that rests on a button without words is told what it does.
      attribute(node, "title", s.flags & FLAG.named ? s.label : null)
    }
    if (role === ROLE.link && node.set.address !== s.content) {
      node.set.address = s.content
      const to = address(s.content)
      attribute(node, "href", to)
      attribute(node, "target", to && !to.startsWith(`${location.origin}/`) ? "_blank" : null)
      attribute(node, "rel", to && "noopener")
      // Without an address the browser would neither focus nor name it.
      attribute(node, "role", to ? null : "link")
      attribute(node, "tabindex", to ? null : "0")
    }
    const on = `${!!(s.flags & FLAG.on)}`
    let alone = role === ROLE.choice
//#ifdef SETS
    // What a control is and how it says that it is on depends on the box that it belongs to.
    const group = node.group = above && (SETS[above.role] ? above : above.group), set = SETS[group?.role]
    node.on = on === "true"
    if (role === ROLE.choice && set) {
      alone = false
      attribute(node, "role", set[0])
      attribute(node, set[1], set[0] ? on : node.on ? "page" : null)
    } else if (group?.role === ROLE.menu && role === ROLE.button) attribute(node, "role", "menuitem")
    else if (group?.role === ROLE.menu && (role === ROLE.checkbox || role === ROLE.switch)) attribute(node, "role", "menuitemcheckbox")
//#endif
    attribute(node, "aria-pressed", alone ? on : null)
    if (role === ROLE.progress) { attribute(node, "aria-valuenow", percent(s.value)); attribute(node, "aria-valuetext", s.content || null) }
    if (role === ROLE.slider) {
      // The handle of a row that can be moved says its place.
      attribute(node, "aria-valuetext", s.row > 1 ? `${Math.round((1 - s.value) * (s.row - 1)) + 1}` : s.content || `${percent(s.value)} %`)
      if (el.value !== percent(s.value)) el.value = percent(s.value)
    }
//#ifdef TEXTS
    if (role === ROLE.field) {
      node.label = s.label
      attribute(node, "placeholder", s.label || null, node.own)
      // The core does not tell a password.
      node.secret = secrecy(s.value)
      attribute(node, "autocomplete", FILLS[s.value], node.own)
      if (!(s.flags & FLAG.lines)) attribute(node, "type", node.secret ? "password" : "text", node.own)
      node.set.value = s.content
      if (node.own.value !== s.content && node.own !== keyboard.input()) node.own.value = s.content
      if (editing !== node) stand(node, false)
    }
//#endif
    if (role === ROLE.row) {
      attribute(node, "aria-posinset", `${s.row + 1}`)
      attribute(node, "aria-setsize", `${above?.rows ?? -1}`)
    }
    if (node.spacer) {
      node.rows = s.row
      node.moved = Math.abs(node.scroll - s.value) >= 1
      node.scroll = s.value
      // Browsers stop at about 16 million pixels.
      const height = `${Math.min(1.6e7, s.h + s.reach)}px`
      if (node.spacer.style.height !== height) node.spacer.style.height = height
    } else {
      node.scroll = 0
    }
  }

  function update() {
    last = performance.now()
    dirty = urgent = false
    const [items, lines] = read() ?? []
    if (items === undefined) {
//#ifdef GOALS
      arrive()
//#endif
      return
    }
    clearTimeout(laying)
    const w = new Uint32Array(e.memory.buffer, words, items * SENSE.words)
    const f = new Float32Array(e.memory.buffer, words, items * SENSE.words)
    const part = texts()
    // A heading can be all one button or link, such as one that opens what is below. It holds that here, so that a reader says both at once.
    let heads = () => false
//#ifdef HEADS
    heads = (at, to = at + SENSE.words) => w[at + 2] === ROLE.heading && w[to + 3] & FLAG.taps && w[to + 4] === w[at + 4] && part(w[to + 11], w[to + 12]) === part(w[at + 11], w[at + 12])
//#endif
    const active = document.activeElement
    let had = node_of(active)
    const past = order, line = order = [], cursor = new Map()
    let typed = null, title = null
    // What is gone or became something else goes first. Then the rest is in order already and nothing with the focus has
    // to move.
    const key = at => BigInt(w[at + 1]) << 32n | BigInt(w[at])
    const stay = new Map()
    for (let at = 0; at < w.length; at += SENSE.words) stay.set(key(at), kind(w[at + 2], w[at + 3], w[at + 12], heads(at)))
    for (const [id, node] of known) {
      if (stay.get(id) === node.kind) continue
      if (node === had && !stay.has(id)) trail.push(id)
      node.el.remove()
      known.delete(id)
    }
    if (trail.length > 20) trail.shift()
//#ifdef TEXTS
    // The field that is typed into went out of sight. Typing goes on without its element.
    if (had && had.own === keyboard.input() && !had.own.isConnected) { had = undefined; keyboard.mirror() }
//#endif
    for (let i = 0, at = 0; i < items; i++, at += SENSE.words) {
      const id = key(at), role = w[at + 2]
      let node = known.get(id)
      if (!node) known.set(id, node = make(id, role, w[at + 3], w[at + 12], heads(at)))
      line.push(node)
      const above = i && heads(at - SENSE.words) ? line[i - 1] : w[at + 4] === NOWHERE ? null : line[w[at + 4]]
      if (role === ROLE.heading) { attribute(node, "aria-level", title ? "2" : "1"); title = node }
      write(node, {
        flags: w[at + 3], x: f[at + 5], y: f[at + 6], w: f[at + 7], h: f[at + 8], value: f[at + 9], reach: f[at + 10],
        label: part(w[at + 11], w[at + 12]), content: part(w[at + 13], w[at + 14]), row: w[at + 15],
        testId: part(w[at + 16], w[at + 17]),
      }, above, line[i - 1])
//#ifdef TEXTS
      if (role === ROLE.field && w[at + 3] & FLAG.focused) typed = node
//#endif
      // Moving an element would take its focus, so only those out of order are moved.
      const into = above?.el ?? root
      const before = cursor.has(into) ? cursor.get(into) : above?.spacer ? above.spacer.nextSibling : into.firstChild
      if (before === node.el) cursor.set(into, before.nextSibling)
      else {
        const from = node.el.parentNode
        if (from && cursor.get(from) === node.el) cursor.set(from, node.el.nextSibling)
        into.insertBefore(node.el, before)
        cursor.set(into, before)
      }
      node.parent = above
    }
    if (!tool) align(items, lines, marked() || !document.hasFocus())
//#ifdef TEXTS
    standIn(typed)
//#endif
    // All of it is what the page is about, unless the app says which part.
    attribute(top, "role", line.some(n => n.role === ROLE.main) ? "region" : "main")
//#ifdef SETS
    // The Tab key stops once in a box of choices, at the one that is on or else the first. The arrows go on from there.
    const stops = new Map()
    choices = line.filter(n => n.taps && n.group)
    for (const n of choices) if (!stops.get(n.group)?.on && (n.on || !stops.has(n.group))) stops.set(n.group, n)
    for (const n of choices) if (n.role === ROLE.choice) attribute(n, "tabindex", moves(n) && stops.get(n.group) !== n ? "-1" : null)
//#endif
    // Only now is there enough content to scroll to.
    for (const node of line) if (node.spacer) {
      // Somebody scrolled it and the event is still to come.
      if (node.el.scrollTop !== (node.shown ?? 0)) { node.scroll = node.shown ?? 0; continue }
      if (Math.abs(node.el.scrollTop - node.scroll) >= 1) node.el.scrollTop = node.scroll
      // The browser may round.
      node.shown = node.scroll = node.el.scrollTop
    }
    place(had, past)
    if (!whole) { whole = true; setTimeout(() => { dirty = true; update() }, GROWS) }
//#ifdef GOALS
    arrive()
//#endif
  }

  const focus = node => {
    quiet = true
    ;(node?.own ?? root).focus({ preventScroll: true })
    quiet = false
  }

//#ifdef SETS
  let choices = []
  const moves = n => n.group.role !== ROLE.navigation && n.group.role !== ROLE.menu
  root.addEventListener("keydown", ev => {
    const here = choices.find(n => n.el === ev.target), group = here?.group
    if (!group || group.role === ROLE.navigation || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return
    const all = choices.filter(n => n.group === group), at = all.indexOf(here)
    // Tabs lie side by side, a menu goes down, and choices may do either.
    const side = group.role !== ROLE.menu && { ArrowRight: 1, ArrowLeft: -1 }[ev.key], down = group.role !== ROLE.tabs && { ArrowDown: 1, ArrowUp: -1 }[ev.key]
    const to = ev.key === "Home" ? 0 : ev.key === "End" ? all.length - 1 : side || down ? (at + (side ? here.set.dir ? -side : side : down) + all.length) % all.length : -1
    if (to < 0) return
    ev.preventDefault()
    ev.stopPropagation()
    // A choice is made by going there. It must be on by the time a reader comes to it.
    if (moves(here) && all[to].role === ROLE.choice && !all[to].on) { act(all[to].id, ACT.tap); now() }
    all[to].el.focus()
  })
//#endif

  // Keeps the focus somewhere sensible when its element is gone or a dialog opened. `from` had it before that, among those `below`.
  let dialog = null, from = null, below = []
  function place(had, past) {
    const first = order[0], opened = first?.role === ROLE.dialog || first?.role === ROLE.menu ? first : null
    const fresh = opened && opened.id !== dialog
    const closed = !opened && dialog !== null
    if (opened && dialog === null) { from = had; below = past }
    dialog = opened?.id ?? null
    const here = document.activeElement
    const free = here === document.body || here === canvas || here === root || !here
//#ifdef SETS
    if (fresh && free && opened.role === ROLE.menu) return focus(choices[0] ?? opened)
//#endif
    if (fresh && free) return focus(opened)
    if (!free || !(had || closed)) return
    // It was only moved.
    if (had && known.get(had.id) === had) return focus(had)
    // What comes before it can give it another element, and a switch for the look of all the boxes around it too. Another page may have a button of
    // the same name, which is another one, and so may be each of several.
    const heads = n => n.role === ROLE.heading, title = order.find(heads), same = title?.set.text === past.find(heads)?.set.text
    const way = n => n && [n.kind, n.set.text, n.set["aria-label"], n.set["data-testid"], way(n.parent)] + ""
    const old = way(had), twins = order.filter(n => way(n) === old && (same || n.parent === had.parent) && !past.includes(n))
    const twin = twins.find(n => !twins[1] || n.parent === had.parent)
    if (twin) {
//#ifdef GOALS
      if (left === had) left = twin
//#endif
      return focus(twin)
    }
    // A row that scrolled away leaves the focus to its list.
    for (let up = had?.parent; up; up = up.parent) if (up.moved && known.get(up.id) === up) return focus(up)
    // A new page begins at its heading.
    if (closed && from && !known.has(from.id)) return focus(beside(from, below) ?? title)
    for (let i = trail.length; i--;) if (known.has(trail[i])) return focus(known.get(trail.splice(i)[0]))
    if (had) focus((past.includes(title) || !title) && beside(had, past) || title)
  }

//#ifdef GOALS
  // Something pressed that stays in sight keeps the focus, such as the button that sends a message and shows it, but not a link.
  function arrive() {
    if (!left || goal === NOWHERE) return
    const to = order.slice(goal).find(n => n.role === ROLE.heading || n.own.tabIndex >= 0)
    goal = NOWHERE
    let page = left.parent
    while (page && !page.spacer) page = page.parent
    const here = left === root ? [document.body, canvas, root].includes(document.activeElement)
      : left.role === ROLE.link || known.get(left.id) !== left || page && (left.y + left.h <= page.y || left.y >= page.y + page.h)
    left = null
    if (here && to) focus(to)
  }
//#endif

  // What to go on with when one of `past` is gone: the next control in the innermost box that is left, else the one before.
  function beside(gone, past) {
    const inside = (n, box) => !box || n.parent && (n.parent.id === box.id || inside(n.parent, box))
    for (let box = gone.parent; ; box = box.parent) {
      if (box && !known.has(box.id)) continue
      const left = past.filter(n => n === gone || known.get(n.id)?.own.tabIndex >= 0 && inside(n, box)), at = left.indexOf(gone)
      if (left.length > 1 || !box) return known.get((left[at + 1] ?? left[at - 1])?.id)
    }
  }

  // The focus also moves without the user, such as after Back. Browsers would then show its ring to someone who only
  // uses a mouse or a finger. Fields keep theirs, as everywhere on the web.
  document.addEventListener("pointerdown", () => {
    root.classList.add("pressed")
//#ifdef GOALS
    left = null
//#endif
  }, true)
  document.addEventListener("keydown", ev => {
//#ifdef GOALS
    left = null
//#endif
    if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key !== "Shift") root.classList.remove("pressed")
  }, true)

  // The next row must be there before the next Tab, even while the key is held.
  root.addEventListener("focusin", ev => {
    // The ring goes around it, off its letters, or inside what is as wide as the page.
    const on = ev.target
    on.classList.toggle("tight", on.offsetWidth > (on.parentNode.closest?.(".scrolls") ?? root).offsetWidth - 8)
    if (quiet) return
    const node = node_of(ev.target)
    for (let up = node?.parent; up; up = up.parent) if (up.spacer) {
      act(node.id, ACT.show)
      return now()
    }
  })
//#ifdef TEXTS
  // Tab leaves the input as if the field itself had the focus.
  document.addEventListener("keydown", ev => {
    if (ev.key !== "Tab" || !editing || ev.target !== keyboard.input()) return
    const field = editing
    standIn(null)
    focus(field)
    leave()
    keyboard.mirror()
  })
  // After Enter or Escape the focus stays on the field.
  document.addEventListener("focusout", ev => {
    const field = ev.target === keyboard.input() && editing
    if (field) queueMicrotask(() => { if (document.activeElement === document.body && document.hasFocus()) { standIn(null); focus(field) } })
  })
//#endif

  const marked = () => { const s = getSelection(); return !s.isCollapsed && root.contains(s.anchorNode) }
  // Only the words, as the browser would also copy that nobody sees them.
  root.addEventListener("copy", ev => {
    if (!marked() || ev.defaultPrevented) return
    ev.clipboardData.setData("text/plain", `${getSelection()}`.trim())
    ev.preventDefault()
  })

  return {
    root, update,
    // How far each list is scrolled, or scrolls them there again.
    places(to) {
      if (!to) return [...known.values()].filter(n => n.spacer).map(n => [n.id, n.scroll])
      for (const [id, way] of to) act(id, ACT.scroll, way)
    },
    // Call it after each frame.
    frame(bits) {
      const at = performance.now(), moving = at - Math.max(before, pushed) < PAUSE
      before = at
      if (bits) dirty = true
      if (!dirty) return
      clearTimeout(timer)
      // What is marked goes along with the picture, also by the search of the browser, which has the focus then.
      if (urgent || tool || whole && (marked() || !document.hasFocus())) return update()
      // After the frame, so that no picture waits for it, and in a movement only now and then.
      timer = setTimeout(update, last && moving ? Math.max(0, Math.min(PAUSE, Math.max(last, pushed + COAST) + LONGEST - at)) : 0)
    },
    // A finger or a wheel moves something now.
    push() {
      pushed = performance.now()
//#ifdef GOALS
      left = null
//#endif
    },
    // Its fonts have more letters now.
    fonts() {
      for (const face of faces) if (face) document.fonts.delete(face)
      faces.length = 0
      for (const node of order) node.sign = ""
      dirty = true
    },
    // Where a selection goes on beside the texts: at the nearest one. Some browsers would go back to the first one of the page. Answers null on a text.
    beside({ target, clientX: x, clientY: y }) {
      let least = Infinity, near = null
      if (!target.closest(".words, a")) for (const { el } of order) if (el.classList.contains("words")) {
        const r = el.getBoundingClientRect(), up = r.top - y, down = y - r.bottom, way = Math.max(up, down, 0) + Math.max(r.left - x, x - r.right, 0)
        if (way >= least) continue
        least = way
        near = [el, down > 0 ? el.childNodes.length : 0]
        if (up > 0 || down > 0) continue
        const on = [Math.min(Math.max(x, r.left + 1), r.right - 1), y], at = document.caretPositionFromPoint?.(...on), range = at ? null : document.caretRangeFromPoint?.(...on)
        // Neither is there for a text that lies outside the window.
        if (at) near = [at.offsetNode, at.offset]
        else if (range) near = [range.startContainer, range.startOffset]
      }
      return near
    },
    // A press or a tap takes the selection away.
    clear() { if (marked()) getSelection().removeAllRanges() },
    size: () => lay(root, canvas),
    // Answers true when a press on a link is for the browser and not for the app.
    leaves: ev => !!ev.target.closest?.(".flodd-reader a[href]") && forBrowser(ev),
    down(ev) {
      // A test tool scrolls to a control and presses it before the browser tells of the scrolling.
      if ([...known.values()].filter(node => node.follow?.()).length) now()
      // With two fingers the browser zooms, and scrolls these elements, too. It must begin where the picture is.
      if (!ev.isPrimary) { urgent = true; now() }
      pressed = node_of(ev.target)
    },
    // After a press the keyboard goes on from the control that was pressed.
    up() {
      if (pressed && document.activeElement === canvas && (pressed.taps || pressed.role === ROLE.slider)) {
        quiet = true
        pressed.el.focus({ preventScroll: true, focusVisible: false })
        quiet = false
      }
      if (pressed?.taps) {
        speaks(pressed)
//#ifdef GOALS
        leaves(pressed)
//#endif
      }
      // The state must be right when the press is over: a test tool looks at once whether a checkbox is on, see `frame`. For everybody else the browser shows the answer first.
      if (pressed?.taps) {
        now()
        if (dirty) { clearTimeout(timer); requestAnimationFrame(() => { timer = setTimeout(update) }) }
      }
      pressed = null
    },
  }
}
