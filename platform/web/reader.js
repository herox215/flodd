// Screen readers, the Tab key, find in page, and test tools. The app is one picture, so this always keeps invisible
// elements over it, one for each entry of the core's semantics list. The browser gives them focus, keys and names; what
// they are asked to do goes back to the core. Touch and mouse still go to the core as before.
import { lay } from "./screen.js"
import { secrecy } from "./typing.js"

export const REWORDED = 128
// Numbers of packages/flodd/reader.blood.
const LIST = { words: 18, none: 0xffffffff, fresh: 1, small: 2 }
const FLAG = { on: 1, taps: 2, focused: 4, lines: 16, holds: 32, named: 64, back: 128 }
const ASK = { tap: 1, set: 2, scroll: 3, show: 4, focus: 5, hold: 6 }
const ROLE = {
  text: 2, heading: 3, status: 4, button: 5, checkbox: 6, switch: 7, choice: 8, slider: 9, progress: 10,
  field: 11, image: 12, group: 13, scroll: 14, list: 15, row: 16, dialog: 17, link: 18,
}
// What a browser may fill in, by the purpose of a field, see `flodd.embed.Host.field`.
const FILLS = ["off", "url", "email", "off", "tel", "current-password", "current-password", "username", "new-password", "off", "one-time-code"]
// While the picture moves, the elements wait until it rests this long, but not longer than the second. Making them takes
// a slow phone some milliseconds, which would hold up a page that is pushed. So it waits for that page to rest, and counts the second
// time only from COAST after the last push. A test tool would take the old places for those of a page that rests, and press what is
// there now, so for one they are always new.
const PAUSE = 100, LONGEST = 500, COAST = 1000

const ROLES = {
  [ROLE.heading]: "heading", [ROLE.status]: "status", [ROLE.checkbox]: "checkbox", [ROLE.switch]: "switch", [ROLE.progress]: "progressbar",
  [ROLE.image]: "img", [ROLE.group]: "group", [ROLE.list]: "list", [ROLE.row]: "listitem", [ROLE.dialog]: "dialog",
}
const TAGS = { [ROLE.button]: "button", [ROLE.checkbox]: "button", [ROLE.switch]: "button", [ROLE.choice]: "button", [ROLE.slider]: "input", [ROLE.link]: "a" }

const CSS = `
.flodd-reader, .flodd-reader * { position: absolute; box-sizing: border-box; margin: 0; padding: 0; border: 0; background: none;
  color: transparent; font: 14px/1.2 sans-serif; white-space: nowrap; overflow: clip; outline: none; appearance: none; -webkit-appearance: none; border-radius: 8px;
  caret-color: transparent; resize: none; touch-action: pinch-zoom; user-select: none; -webkit-user-select: none; cursor: inherit; forced-color-adjust: none; -webkit-tap-highlight-color: transparent }
.flodd-reader button { padding: 0 16px; font-size: 16px; text-align: left; white-space: normal }
.flodd-reader a { text-decoration: none; -webkit-touch-callout: default }
.flodd-reader .words { white-space: pre-wrap; overflow-wrap: break-word }
.flodd-reader .field > * { width: 100%; height: 100%; font-size: 16px; cursor: text; user-select: text; -webkit-user-select: text }
.flodd-reader .field > ::placeholder { color: transparent }
.flodd-reader .field > ::selection { background: none }
.flodd-reader .field > :autofill { opacity: 0 }
.flodd-reader .scrolls { overflow: hidden scroll; scrollbar-width: none; overscroll-behavior: contain; scroll-behavior: auto }
.flodd-reader ::-webkit-slider-thumb { appearance: none; -webkit-appearance: none; width: 24px; height: 100%; background: none }
.flodd-reader ::-moz-range-thumb { width: 24px; height: 100%; border: 0; background: none }
.flodd-reader ::-moz-range-track { background: none }
.flodd-reader :is(a, button, input, textarea, .scrolls):focus-visible { outline: 2px solid #1a5fd0; outline-offset: -2px; box-shadow: inset 0 0 0 4px #fff }
.flodd-reader .typed > :focus-visible,
.flodd-reader.pressed :is(a, button, .scrolls):focus-visible { outline: none; box-shadow: none }`

// `acted` runs after a request changed the app, `now` draws a frame at once, `leave` takes the focus from the field,
// `keyboard` is the answer of typing.js.
export function reader({ e, app, canvas, acted, now, leave, keyboard, link }) {
  const style = document.createElement("style")
  style.textContent = CSS
  document.head.append(style)
  // Maestro turns the wheel only over an element of this name, and scrolls the page otherwise, which has nothing to scroll.
  const root = document.createElement("flutter-view")
  root.className = "flodd-reader"
  root.tabIndex = -1
  canvas.after(root)
  // The core moves what lies to the side into sight. The browser must not do it a second time.
  root.addEventListener("scroll", ev => { if (ev.target.scrollLeft) ev.target.scrollLeft = 0 }, true)
  // The elements say everything; the picture itself has nothing to add.
  root.setAttribute("aria-label", canvas.getAttribute("aria-label") ?? "")
  root.setAttribute("role", "region")
  canvas.removeAttribute("aria-label")

  const known = new Map() // key of an entry: { el, tag, role, ... } as last written
  const info = e.blood_alloc(8, 16) >>> 0
  let words = 0, count = 0, text = 0, bytes = 0
  let dirty = true, last = 0, before = 0, pushed = -COAST, timer = 0, urgent = false, quiet = false
  // Keys of elements that had the focus when they went away, for the way back from a dialog or screen.
  const trail = []
  let editing = null, pressed = null

  const act = (id, kind, value = 0) => {
    urgent = true
    const bits = e.fl_action(app, id, kind, value)
    acted()
    return bits
  }

  // Answers null when nothing changed.
  function read() {
    for (;;) {
      const answer = e.fl_semantics(app, words, count * LIST.words, text, bytes, info, 2)
      const [items, length] = new Uint32Array(e.memory.buffer, info, 2)
      if (answer === LIST.fresh) return items
      if (answer !== LIST.small) return null
      if (words) e.blood_free(words, count * LIST.words * 4)
      if (text) e.blood_free(text, bytes)
      count = Math.max(64, items * 2)
      bytes = Math.max(1024, length * 2)
      words = e.blood_alloc(count * LIST.words * 4, 16) >>> 0
      text = e.blood_alloc(bytes, 16) >>> 0
      if (!words || !text) throw new Error("out of memory")
    }
  }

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
      act(id, ASK.focus)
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
      act(id, ASK.focus)
      keyboard.put(text)
      node.set.value = text
      if (back) act(back.id, ASK.focus)
      else leave()
      keyboard.mirror()
    }
    own.addEventListener("input", filled)
    own.addEventListener("change", filled)
    return type
  }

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

  const kind = (role, flags) => role === ROLE.field && flags & FLAG.lines ? `${role} lines` : `${role}`

  function make(id, role, flags) {
    const el = document.createElement(TAGS[role] ?? "div")
    const node = { id, el, own: el, role, kind: kind(role, flags), set: {}, box: "", scroll: 0, spacer: null, parent: null }
    if (role === ROLE.text || role === ROLE.heading || role === ROLE.status) el.className = "words"
    if (ROLES[role]) el.setAttribute("role", ROLES[role])
    if (el.type === "submit") el.type = "button"
    if (role === ROLE.heading) { el.setAttribute("aria-level", "2"); el.tabIndex = -1 }
    if (role === ROLE.dialog) { el.setAttribute("aria-modal", "true"); el.tabIndex = -1 }
    if (role === ROLE.progress) { el.setAttribute("aria-valuemin", "0"); el.setAttribute("aria-valuemax", "100") }
    if (role === ROLE.slider) {
      Object.assign(el, { type: "range", min: 0, max: 100, step: 1 })
      el.addEventListener("input", () => act(id, ASK.set, el.value / 100))
      // The picture follows the finger; the browser's own slider must not.
      el.addEventListener("touchstart", ev => ev.preventDefault(), { passive: false })
    }
    const type = role === ROLE.field ? makeField(node, flags & FLAG.lines) : null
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
        act(id, ASK.scroll, el.scrollTop)
        return true
      }
      el.addEventListener("scroll", node.follow)
    }
    // Clicks with a finger or mouse have a count and reached the core as pointer events already.
    el.addEventListener("click", ev => {
      ev.stopPropagation()
      if (role === ROLE.link) {
        if (forBrowser(ev)) return
        ev.preventDefault()
      }
      if (ev.detail !== 0) return
      if (type) type()
      else if (node.taps) act(id, ASK.tap)
    })
    // A right click or the menu key. A finger that rests has reached the core already.
    el.addEventListener("contextmenu", ev => {
      // A finger that rests on a link opens the browser's menu for it.
      if (role === ROLE.link && !node.holds) return ev.stopPropagation()
      if (!node.holds || ev.pointerType === "touch") return
      ev.preventDefault()
      act(id, ASK.hold)
    })
    return node
  }

  const attribute = (node, name, value, el = node.el) => {
    if ((node.set[name] ?? null) === value) return
    node.set[name] = value
    if (value === null) el.removeAttribute(name)
    else el.setAttribute(name, value)
  }
  const words_of = (node, text) => { if (node.set.text !== text) node.el.textContent = node.el.said = node.set.text = text }
  const percent = v => `${Math.round(v * 100)}`

  function write(node, s, above) {
    const { el, role } = node
    const [x, y] = above ? [s.x - above.x, s.y - above.y + above.scroll] : [s.x, s.y]
    const box = `left:${x}px;top:${y}px;width:${s.w}px;height:${s.h}px`
    if (node.box !== box) { node.box = box; el.style.cssText = box }
    // Most tools look for `id`, Playwright's getByTestId for the other.
    attribute(node, "id", s.testId || null, node.own)
    attribute(node, "data-testid", s.testId || null, node.own)
    // The arrow keys move a slider the way it is seen.
    attribute(node, "dir", s.flags & FLAG.back ? "rtl" : null, node.own)
    node.x = s.x; node.y = s.y; node.taps = !!(s.flags & FLAG.taps); node.holds = !!(s.flags & FLAG.holds)
    if (role === ROLE.text || role === ROLE.heading || role === ROLE.status) {
      words_of(node, s.label)
      // In its size on the screen, the browser marks a word it finds at about the right place.
      if (node.font !== s.value) { node.font = s.value; el.style.fontSize = `${s.value}px` }
      return
    }
    // The name of a button is text, as everywhere on the web, so that tools and find in page see it.
    if (TAGS[role] === "button" || role === ROLE.link) words_of(node, s.label)
    else if (role !== ROLE.field) attribute(node, "aria-label", s.label || null)
    if (role === ROLE.group || role === ROLE.image) attribute(node, "role", s.label ? ROLES[role] : null)
    if (role === ROLE.checkbox || role === ROLE.switch) attribute(node, "aria-checked", `${!!(s.flags & FLAG.on)}`)
    if (role === ROLE.button) {
      attribute(node, "aria-disabled", node.taps ? null : "true")
      // A mouse that rests on a button without words is told what it does.
      attribute(node, "title", s.flags & FLAG.named ? s.label : null)
    }
    if (role === ROLE.link && node.set.address !== s.content) {
      node.set.address = s.content
      const to = address(s.content)
      attribute(node, "href", to)
      attribute(node, "target", to && "_blank")
      attribute(node, "rel", to && "noopener")
      // Without an address the browser would neither focus nor name it.
      attribute(node, "role", to ? null : "link")
      attribute(node, "tabindex", to ? null : "0")
    }
    if (role === ROLE.choice) attribute(node, "aria-pressed", `${!!(s.flags & FLAG.on)}`)
    if (role === ROLE.progress) attribute(node, "aria-valuenow", percent(s.value))
    if (role === ROLE.slider) {
      attribute(node, "aria-valuetext", `${percent(s.value)} %`)
      if (el.value !== percent(s.value)) el.value = percent(s.value)
    }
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
    if (role === ROLE.row) {
      attribute(node, "aria-posinset", `${s.row + 1}`)
      attribute(node, "aria-setsize", `${above?.rows ?? -1}`)
    }
    if (node.spacer) {
      node.rows = s.row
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
    const items = read()
    if (items === null) return
    const w = new Uint32Array(e.memory.buffer, words, items * LIST.words)
    const f = new Float32Array(e.memory.buffer, words, items * LIST.words)
    const utf8 = new Uint8Array(e.memory.buffer, text, bytes), decoder = new TextDecoder()
    const part = (at, length) => length ? decoder.decode(utf8.subarray(at, at + length)) : ""
    const active = document.activeElement
    let had = [...known.values()].find(n => n.own === active)
    const line = [], cursor = new Map()
    let typed = null
    // What is gone or became something else goes first. Then the rest is in order already and nothing with the focus has
    // to move.
    const key = at => BigInt(w[at + 1]) << 32n | BigInt(w[at])
    const stay = new Map()
    for (let at = 0; at < w.length; at += LIST.words) stay.set(key(at), kind(w[at + 2], w[at + 3]))
    for (const [id, node] of known) {
      if (stay.get(id) === node.kind) continue
      if (node === had && !stay.has(id)) trail.push(id)
      node.el.remove()
      known.delete(id)
    }
    if (trail.length > 20) trail.shift()
    // The field that is typed into went out of sight. Typing goes on without its element.
    if (had && had.own === keyboard.input() && !had.own.isConnected) { had = undefined; keyboard.mirror() }
    for (let i = 0, at = 0; i < items; i++, at += LIST.words) {
      const id = key(at), role = w[at + 2]
      let node = known.get(id)
      if (!node) known.set(id, node = make(id, role, w[at + 3]))
      line.push(node)
      const above = w[at + 4] === LIST.none ? null : line[w[at + 4]]
      write(node, {
        flags: w[at + 3], x: f[at + 5], y: f[at + 6], w: f[at + 7], h: f[at + 8], value: f[at + 9], reach: f[at + 10],
        label: part(w[at + 11], w[at + 12]), content: part(w[at + 13], w[at + 14]), row: w[at + 15],
        testId: part(w[at + 16], w[at + 17]),
      }, above)
      if (role === ROLE.field && w[at + 3] & FLAG.focused) typed = node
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
    standIn(typed)
    // Only now is there enough content to scroll to.
    for (const node of line) if (node.spacer) {
      // Somebody scrolled it and the event is still to come.
      if (node.el.scrollTop !== (node.shown ?? 0)) { node.scroll = node.shown ?? 0; continue }
      if (Math.abs(node.el.scrollTop - node.scroll) >= 1) node.el.scrollTop = node.scroll
      // The browser may round.
      node.shown = node.scroll = node.el.scrollTop
    }
    place(had, line[0])
  }

  const focus = node => {
    quiet = true
    ;(node?.own ?? root).focus({ preventScroll: true })
    quiet = false
  }

  // Keeps the focus somewhere sensible when its element is gone or a dialog opened.
  let dialog = null
  function place(had, first) {
    const opened = first?.role === ROLE.dialog ? first : null
    const fresh = opened && opened.id !== dialog
    const closed = !opened && dialog !== null
    dialog = opened?.id ?? null
    const here = document.activeElement
    const free = here === document.body || here === canvas || here === root || !here
    if (fresh && free) return focus(opened)
    if (!free || !(had || closed)) return
    // It was only moved.
    if (had && known.get(had.id) === had) return focus(had)
    // A row that scrolled away leaves the focus to its list.
    for (let up = had?.parent; up; up = up.parent) if (up.spacer && known.get(up.id) === up) return focus(up)
    for (let i = trail.length - 1; i >= 0; i--) if (known.has(trail[i])) return focus(known.get(trail.splice(i)[0]))
    if (had) focus([...known.values()].find(n => n.role === ROLE.heading))
  }

  // The focus also moves without the user, such as after Back. Browsers would then show its ring to someone who only
  // uses a mouse or a finger. Fields keep theirs, as everywhere on the web.
  document.addEventListener("pointerdown", () => root.classList.add("pressed"), true)
  document.addEventListener("keydown", ev => {
    if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key !== "Shift") root.classList.remove("pressed")
  }, true)

  // The next row must be there before the next Tab, even while the key is held.
  root.addEventListener("focusin", ev => {
    if (quiet) return
    const node = [...known.values()].find(n => n.own === ev.target)
    for (let up = node?.parent; up; up = up.parent) if (up.spacer) {
      act(node.id, ASK.show)
      return now()
    }
  })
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

  return {
    root, update,
    // How far each list is scrolled, or scrolls them there again.
    places(to) {
      if (!to) return [...known.values()].filter(n => n.spacer).map(n => [n.id, n.scroll])
      for (const [id, way] of to) act(id, ASK.scroll, way)
    },
    // Call it after each frame.
    frame(bits) {
      const at = performance.now(), moving = at - Math.max(before, pushed) < PAUSE
      before = at
      if (bits) dirty = true
      if (!dirty) return
      clearTimeout(timer)
      if (urgent || navigator.webdriver) return update()
      // After the frame, so that no picture waits for it, and in a movement only now and then.
      timer = setTimeout(update, last && moving ? Math.max(0, Math.min(PAUSE, Math.max(last, pushed + COAST) + LONGEST - at)) : 0)
    },
    // A finger or a wheel moves something now.
    push() { pushed = performance.now() },
    size: () => lay(root, canvas),
    // Answers true when a press on a link is for the browser and not for the app.
    leaves: ev => !!ev.target.closest?.(".flodd-reader a[href]") && forBrowser(ev),
    down(ev) {
      // A test tool scrolls to a control and presses it before the browser tells of the scrolling.
      if ([...known.values()].filter(node => node.follow?.()).length) now()
      pressed = [...known.values()].find(n => n.el === ev.target)
    },
    // After a press the keyboard goes on from the control that was pressed.
    up() {
      if (pressed && document.activeElement === canvas && (pressed.taps || pressed.role === ROLE.slider)) {
        quiet = true
        pressed.el.focus({ preventScroll: true, focusVisible: false })
        quiet = false
      }
      // The state must be right when the press is over: a test tool looks at once whether a checkbox is on.
      if (pressed?.taps) { urgent = true; now() }
      pressed = null
    },
  }
}
