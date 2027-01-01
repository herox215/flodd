// Keyboard, input methods and clipboard. A hidden <textarea> holds a copy of the focused field, the browser and its
// input method work on that copy, and every difference goes to the core as one edit. Positions are UTF-16 units.
import { ANSWER, EVENT, KEY, PURPOSE } from "./numbers.js"

const KEYS = { ArrowLeft: KEY.left, ArrowRight: KEY.right, Home: KEY.home, End: KEY.end, Enter: KEY.enter, Escape: KEY.escape, ArrowUp: KEY.up, ArrowDown: KEY.down }
// The keyboard for each purpose of a field that `fl_field` names. A password that is shown (6) uses the textarea.
const MODES = ["", "url", "email", "decimal", "tel", "", "", "email", "", "search", "numeric"]
export const secrecy = entry => entry === PURPOSE.password || entry === PURPOSE.new_password
export const MAC = /Mac|iP(hone|ad)/.test(navigator.platform)

// `lend` copies bytes into the module, `send` passes an event to the core, `ask` requests a frame and `now` draws one at once.
export function typing({ e, app, canvas, input: plain, lend, send, ask, now }) {
  // The element that has the focus: `plain`, or for a field with a purpose its own element from reader.js, because a browser
  // fills in a saved login only where it sees the real fields. `secret` is for a password that reader.js does not have yet.
  let input = plain, secret = null, own = () => null, taking = false
  // While nobody types, a reader must not find it on the page.
  const hide = () => plain.ariaHidden = !field.id || input !== plain || null
  const heard = new Set([plain])
  let field = { id: 0, text: "", lines: false, entry: 0 }, preview = "", composing = false, pending = null
  hide()
  let room = 0, size = 0
  // A frame measures new words, and until then the core does not know the letters of those that the system draws.
  let measured = true
  const at = e.blood_alloc(40, 16) >>> 0
  const numbers = n => new Int32Array(e.memory.buffer, at, n)

  // Reads a text that `call` copies into a buffer, which grows until the text fits.
  const read = call => {
    for (;;) {
      const n = Number(call(room, size))
      if (n <= size) return new TextDecoder().decode(new Uint8Array(e.memory.buffer, room, n))
      if (room) e.blood_free(room, size)
      size = Math.max(256, n * 2)
      room = e.blood_alloc(size, 16) >>> 0
    }
  }

  // Only a real password input keeps its text from readers, from the clipboard and from what a keyboard learns.
  function dress(entry) {
    const old = input
    input = (entry && !field.lines && own(field.id)) || plain
    if (input !== plain) {
      input.type = secrecy(entry) ? "password" : "text"
      if (!heard.has(input)) listen(input)
    } else if (secrecy(entry)) {
      if (!secret) {
        secret = Object.assign(document.createElement("input"), { type: "password", id: "secret", autocomplete: "off", tabIndex: -1 })
        plain.after(secret)
      }
      input = secret
      if (!heard.has(input)) listen(input)
    }
    if (old !== input && (old === plain || old === secret)) old.value = ""
    hide()
    input.enterKeyHint = field.lines ? "enter" : entry === 9 ? "search" : "done"
    input.inputMode = MODES[entry]
    input.autocapitalize = entry ? "none" : "sentences"
    input.spellcheck = !entry
    input.setAttribute("autocorrect", entry ? "off" : "on")
  }

  // Brings the input up to date with the field. Setting the value ends a composition, so it happens only for a real difference.
  function mirror() {
    measured = true
    const text = read((p, n) => e.fl_field(app, p, n, at, 10))
    const [anchor, caret, , , x, y, h, id, lines, entry] = numbers(10)
    const moved = id !== field.id || entry !== field.entry
    field = { id, text, anchor, caret, lines: lines === 1, entry }
    if (!id) {
      if (document.activeElement === input) input.blur()
      if (input === plain || input === secret) input.value = ""
      input = plain
      hide()
      return
    }
    // The own element of a field goes when the field is scrolled away.
    const dressed = moved || !input.isConnected
    if (dressed) dress(entry)
    if (dressed || input.value !== text) { composing = false; preview = ""; input.value = text }
    const [from, to] = [Math.min(anchor, caret), Math.max(anchor, caret)]
    if (input.selectionStart !== from || input.selectionEnd !== to) input.setSelectionRange(from, to, caret < anchor ? "backward" : "forward")
    if (input === plain || input === secret) {
      // An input method opens its suggestions next to the input.
      const r = canvas.getBoundingClientRect(), scale = canvas.width / r.width
      Object.assign(input.style, { left: `${r.left + x / scale}px`, top: `${r.top + y / scale}px`, height: `${h / scale}px`, bottom: "auto" })
    }
    if (document.activeElement !== input) {
      taking = true
      input.focus({ preventScroll: true })
      taking = false
    }
  }

  const half = (s, i) => i > 0 && i < s.length && s.charCodeAt(i) >= 0xdc00 && s.charCodeAt(i) <= 0xdfff

  // Sends what the browser changed in the input.
  function sync() {
    if (!field.id) return
    const old = field.text, now = input.value
    let from = 0, tail = 0
    while (from < old.length && from < now.length && old[from] === now[from]) from++
    while (half(old, from) || half(now, from)) from--
    while (tail < old.length - from && tail < now.length - from && old[old.length - 1 - tail] === now[now.length - 1 - tail]) tail++
    while (tail && (half(old, old.length - tail) || half(now, now.length - tail))) tail--
    const back = input.selectionDirection === "backward"
    const [start, end] = [input.selectionStart, input.selectionEnd]
    const [anchor, caret] = back ? [end, start] : [start, end]
    // The preview ends at the caret, or lies around it while the user moves inside it.
    let first = composing && preview ? now.lastIndexOf(preview, end) : -1
    if (composing && now.slice(end - preview.length, end) === preview) first = end - preview.length
    const until = first < 0 ? 0 : first + preview.length
    if (first < 0) first = 0
    lend(new TextEncoder().encode(now.slice(from, now.length - tail)), (p, n) => {
      numbers(7).set([from, old.length - tail, anchor, caret, first, until, field.id])
      e.fl_edit(app, p, n, at, 7)
    })
    mirror()
    measured = false
    ask()
  }

  function insert(text) {
    lend(new TextEncoder().encode(text), (p, n) => e.fl_text(app, p, n))
    mirror()
    measured = false
    ask()
  }

  const copied = () => read((p, n) => e.fl_copied(app, p, n))

  // The clipboard for the menu that the core draws. Call it while the user's tap is being handled.
  function clipboard(bits) {
    if (bits & ANSWER.copy) {
      const text = copied()
      const old = () => { pending = text; document.execCommand("copy"); pending = null }
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(old)
      else old()
    }
    if (bits & ANSWER.paste) navigator.clipboard?.readText?.().then(insert, err => console.warn("paste was refused:", err.message))
  }

  const key = (k, shift) => {
    if (!measured) now()
    const bits = send(EVENT.key, 0, k, shift ? 1 : 0, 0)
    mirror()
    return bits
  }

  // The browser's menu, and Firefox for Ctrl and C, copy only what the browser itself has selected. So a small element
  // with the selected text comes under the mouse then, until the next key or press.
  const twin = Object.assign(document.createElement("div"), { ariaHidden: "true" })
  twin.style.cssText = "position:absolute;width:2px;height:2px;overflow:hidden;opacity:0;white-space:pre;user-select:text;-webkit-user-select:text"
  twin.addEventListener("copy", ev => { ev.clipboardData.setData("text/plain", twin.textContent); ev.preventDefault(); ev.stopPropagation() })
  for (const type of ["pointerdown", "keydown"]) document.addEventListener(type, () => twin.remove(), true)
  function offer({ clientX = 0, clientY = 0 }, root = canvas.parentNode) {
    if (field.id || !(send(EVENT.key, 0, KEY.copy, 0, 0) & ANSWER.copy)) return
    twin.textContent = copied()
    const r = root.getBoundingClientRect()
    Object.assign(twin.style, { left: `${clientX - r.left - 1}px`, top: `${clientY - r.top - 1}px` })
    root.append(twin)
    getSelection().selectAllChildren(twin)
  }

  function keydown(ev) {
    if (ev.isComposing || ev.defaultPrevented) return
    const command = MAC ? ev.metaKey : ev.ctrlKey
    let k = KEYS[ev.key]
    // On a Cyrillic or Greek keyboard it is the Latin one on the same key.
    const letter = command && !ev.altKey ? (ev.key > "\u036f" && ev.code.startsWith("Key") ? ev.code[3] : ev.key).toLowerCase() : ""
    if (letter === "c") offer({})
    if (letter === "a") k = KEY.select_all
    else if (letter === "z") k = ev.shiftKey ? KEY.redo : KEY.undo
    else if (letter === "y" && !MAC) k = KEY.redo
    else if (command && (ev.key === (MAC ? "ArrowUp" : "Home"))) k = KEY.top
    else if (command && (ev.key === (MAC ? "ArrowDown" : "End"))) k = KEY.bottom
    else if ((MAC ? ev.altKey : ev.ctrlKey) && (k === KEY.left || k === KEY.right)) k = k === KEY.left ? KEY.word_left : KEY.word_right
    else if (MAC && command && (k === KEY.left || k === KEY.right)) k += 2
    else if (ev.ctrlKey || ev.metaKey || ev.altKey) return
    // Everything else edits the input, and sync() sees the result.
    if (k !== undefined && key(k, ev.shiftKey) & ANSWER.used) ev.preventDefault()
  }

  const copy = k => ev => {
    if (pending === null && !(key(k) & ANSWER.copy)) return
    ev.clipboardData.setData("text/plain", pending ?? copied())
    ev.preventDefault()
  }

  // An own element of a field also hears of things while it is not typed into.
  const hear = (el, type, use) => el.addEventListener(type, ev => { if (el === input || el === canvas) use(ev) })
  function keys(el) {
    hear(el, "keydown", keydown)
    hear(el, "copy", copy(KEY.copy))
    hear(el, "cut", copy(KEY.cut))
  }
  function listen(el) {
    heard.add(el)
    keys(el)
    hear(el, "paste", ev => { ev.preventDefault(); insert(ev.clipboardData.getData("text/plain")) })
    hear(el, "beforeinput", ev => {
      // The browser's undo list does not know what the core changed, and only an area has line breaks.
      const k = { historyUndo: KEY.undo, historyRedo: KEY.redo, insertLineBreak: KEY.enter, insertParagraph: KEY.enter }[ev.inputType]
      if (k === undefined || (k === KEY.enter && field.lines)) return
      ev.preventDefault()
      key(k)
    })
    hear(el, "compositionstart", () => { composing = true; preview = "" })
    hear(el, "compositionupdate", ev => { preview = ev.data })
    hear(el, "compositionend", () => { composing = false; preview = ""; sync() })
    hear(el, "input", sync)
  }
  keys(canvas)
  listen(plain)
  // Phone keyboards can move the caret by themselves.
  document.addEventListener("selectionchange", () => {
    if (document.activeElement !== input || input.value !== field.text) return
    const [from, to] = [Math.min(field.anchor, field.caret), Math.max(field.anchor, field.caret)]
    if (input.selectionStart !== from || input.selectionEnd !== to) sync()
  })
  // Selected text outside a field is copied from the canvas.
  canvas.tabIndex = -1
  return {
    mirror, offer,
    // Both are for the field with the focus.
    selectAll: () => key(KEY.select_all),
    replace(text) { input.value = text; sync() },
    // The same without a visit of the browser's focus.
    put(text) {
      const old = read((p, n) => e.fl_field(app, p, n, at, 10)), id = numbers(10)[7]
      lend(new TextEncoder().encode(text), (p, n) => {
        numbers(7).set([0, old.length, text.length, text.length, 0, 0, id])
        e.fl_edit(app, p, n, at, 7)
      })
    },
    input: () => input,
    // Whether the focus just now moves to the input for the core.
    taking: () => taking,
    // reader.js says which element belongs to a field.
    owned(by) { own = by },
    open: () => field.id !== 0,
    // After a pointer event: the focus must follow at once, or phones do not open the keyboard.
    pointer(bits) {
      mirror()
      if (!field.id) canvas.focus({ preventScroll: true })
      clipboard(bits)
    },
  }
}
