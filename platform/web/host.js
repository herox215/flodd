// Browser host for a Flodd app: moves events in and frames out, and sleeps while nothing moves.
import { ANSWER, AROUND, EVENT, FRAME, KEY, WHEEL } from "./numbers.js"
import { earlyGpu } from "./screen.js"
import { MAC, typing } from "./typing.js"
import { pages } from "./history.js"
import { DEVICE, jobs } from "./jobs.js"
import { decoder } from "./decoder.js"
import { systemWords } from "./words.js"
import { reader } from "./reader.js"
import { translation } from "./translation.js"
import { printing } from "./print.js"
const GLIDE = 45 // ms in which about two thirds of the way are done
const LINE = 40, NOTCH = 120
const WIDE = 700 // from here on a page loads the pictures of its wide form
const UNSEEN = 100 // ms after which the start goes on without a frame
const SAVED = 200 // ms that the first frame waits for what is saved
const FINER = 1.5 // times as many pixels across and down as the screen shows, for who zooms into a page that is larger than it
const RESTS = 200 // ms after which the browser has zoomed
const LULL = 100 // ms without a wheel after which the fingers begin anew

// A file is given as its bytes or as what `fetch` answers.
async function bytesOf(file) {
  const got = await file
  if (!(got instanceof Response)) return got
  if (!got.ok) throw new Error(`${got.url} answers ${got.status}`)
  return new Uint8Array(await got.arrayBuffer())
}

// Compiles while the module still arrives, if the server names its type; browsers insist on that.
// Answers what the module exports, and for one in two halves also a promise that ends when both are there.
async function moduleOf(file, halves) {
  const got = await file
//#ifdef HALVES
  if (got.ok) return halvesOf(got, halves)
//#endif
  const streams = got instanceof Response && got.ok && got.headers.get("Content-Type")?.startsWith("application/wasm")
  const { instance, module } = await (streams ? WebAssembly.instantiateStreaming(got) : WebAssembly.instantiate(await bytesOf(got)))
//#ifdef MATTER COMPUTE
  DEVICE.module = module
//#endif
  return [instance.exports]
}

//#ifdef HALVES
// The file begins with a module of `end` bytes that has what the first frame needs, and from `next` on it holds one with the other functions, see
// packages/command/small/halves.blood. Each one starts as soon as it is there. When the first one calls a function of the other one before that,
// the page waits for it. So what the build did not go through should come after `whole`.
async function halvesOf(got, [end, next]) {
  const from = got.body.getReader(), chunks = []
  let size = 0, exports, bytes, rest
  // The bytes from `start` to `stop`, as soon as they are there.
  const part = async (start, stop) => {
    for (let chunk; size < stop && (chunk = (await from.read()).value); size += chunk.length) chunks.push(chunk)
    return new Blob(chunks).slice(start, stop).arrayBuffer()
  }
  // The same file at once. The browser has it already, or gets the rest now.
  const fetched = () => {
    const ask = new XMLHttpRequest()
    ask.open("GET", got.url, false)
    ask.overrideMimeType("text/plain; charset=x-user-defined")
    ask.send()
    const text = ask.responseText
    return Uint8Array.from({ length: text.length - next }, (_, i) => text.charCodeAt(next + i))
  }
  // It takes what they share from the end of the table, one function after the other.
  const shared = () => {
    let at = exports.table.length
    return { "": Object.create(exports, { "": { get: () => exports.table.get(--at) } }) }
  }
  const begin = () => { new WebAssembly.Instance(rest ?? new WebAssembly.Module(bytes ?? fetched()), shared()) }
  const first = await part(0, end), started = WebAssembly.instantiate(first, { "": { "": begin } }).then(all => exports = all.instance.exports)
  const whole = part(next, Infinity).then(async all => {
    rest = await WebAssembly.compile(bytes = all)
    bytes = chunks.length = 0
    await started
    // An older Chrome refuses to start so large a module at once, as `begin` does. The first byte says whether that has happened.
    if (!new Uint8Array(exports.memory.buffer)[0]) await WebAssembly.instantiate(rest, shared())
  })
  // `start` waits for it later, and then says what went wrong.
  whole.catch(() => {})
  return [await started, whole]
}
//#endif

// `shaders` holds the texts of platform/gpu/box.vert and box.frag. Without them the CPU draws.
// `paths` lists the addresses that have a page of their own, see history.js.
// `service` is a promise of the registered service worker, for note.js. A single file has none.
// `more` is for `fonts` with only the letters that the app's own texts need: `file` has the others, and `letters` matches them.
// `pictures` maps names for `ui.image` to their bytes or to the address of a file. A file is loaded at once when `data-pictures` has its
// place in this list: the build knows what the first window has, on a phone and after a comma in a wide window. It stands at the ready-made first picture,
// and goes with it when the app shows something else, or at the canvas of a page without one. All others that a screen shows, also
// further down, come right after the ready-made first picture has gone, so that they do not hold up what is seen.
export async function start({ wasm, halves, fonts, more, pictures = {}, canvas, input, shaders, paths, service, onFrame }) {
  const core = {}, screenOf = earlyGpu(canvas, shaders, core, () => ask())
  // The first picture may have loaded a file already. Its name has a hash, so whatever the browser has is right, also from a server that says nothing about that.
  const load = file => fetch(file, { priority: "low", cache: "force-cache" }), names = Object.keys(pictures)
  const first = document.getElementById("first"), [narrow = "", wide = narrow] = ((first ?? canvas).dataset.pictures ?? "").split(","), needed = (innerWidth < WIDE ? narrow : wide).split(" ").filter(Boolean)
  const early = Object.fromEntries(needed.map(i => [names[i], load(pictures[names[i]])]))
  const [[e, whole], given] = await Promise.all([moduleOf(wasm, halves), bytesOf(fonts)])
  e.__wasm_call_ctors?.()

  // Runs `use` with `bytes` copied into the module's memory.
  const lend = (bytes, use) => {
    const at = e.blood_alloc(Math.max(1, bytes.length), 16) >>> 0
    if (!at) throw new Error("out of memory")
    new Uint8Array(e.memory.buffer, at, bytes.length).set(bytes)
    try { return use(at, bytes.length) } finally { e.blood_free(at, Math.max(1, bytes.length)) }
  }

  const box = () => canvas.getBoundingClientRect()
  // A phone that shows a page as a computer does lays it out 980 pixels wide and zooms out until that fits. All its pixels would be five times those
  // of the screen, which takes long, and pictures would go for others while one sees them. So it gets as many as the screen has, and some more for
  // who zooms in. `part` is how much of the page is as large as the screen without zooming out.
  const scale = () => {
    const { width, scale } = visualViewport, part = width * scale / document.documentElement.clientWidth
    return Math.min(3, window.devicePixelRatio || 1) * (part < 0.95 ? Math.min(1, scale, part * FINER) : 1)
  }
  // As large as the browser shows it, which is in whole pixels of the screen. Else it would stretch the picture and blur it.
  const room = () => {
    const r = box(), dense = scale(), long = (from, to) => (Math.round(to * dense) - Math.round(from * dense)) / dense
    return [long(r.left, r.right), long(r.top, r.bottom)]
  }
  let [w, h] = room(), dense = scale()
  const app = lend(given, (at, n) => e.fl_open(w, h, dense, at, n))
  if (!app) throw new Error("the fonts could not be read")
  // The first frame takes about as long as all before it, so the page can answer in between.
  await new Promise(done => setTimeout(done))
  const words = systemWords()
  const useSystem = () => e.fl_event(app, EVENT.system_text, 0, dense, 0, 0, 0)
  useSystem()
  const picture = (name, bytes) => lend(new TextEncoder().encode(name), (n, nn) => lend(bytes, (b, bn) => e.fl_picture(app, n, nn, b, bn)))
  const addPicture = (name, bytes) => { if (!bytes.length || !picture(name, bytes)) console.warn(`${name} is not a picture`) }
  const loads = {}, later = new Map(), none = new Uint8Array()
  // One that does not come, as on a bad line, is asked for again after 1, 4 and 16 seconds, from the server and not from what the browser keeps.
  const get = (name, file, rest = 1000) => {
    loads[name] = bytesOf(file).then(async bytes => { await whole; addPicture(name, bytes); ask() }, err => {
      console.warn(`${name} is missing:`, err.message)
      if (rest < 20000) setTimeout(() => get(name, fetch(pictures[name], { cache: "reload" }), rest * 4), rest)
    })
  }
  for (const [name, file] of Object.entries(pictures)) {
    if (file instanceof Uint8Array) addPicture(name, file)
    else if (early[name]) get(name, early[name])
    else later.set(name, file)
  }
  const loadNow = name => { if (later.has(name)) get(name, load(later.get(name))); later.delete(name) }
  // Loads the files that a screen shows now for the first time.
  let looked = false, covered = !!first
  const loadShown = () => {
    if (looked || first?.isConnected) return
    looked = true
    if (covered) { covered = false; tellAround() }
    for (const name of [...later.keys()]) if (picture(name, none)) loadNow(name)
  }

  let asked = -1 // not 0, so that a picture which is there early asks for no frame before there is a screen
//#ifdef MATTER
  let fall
//#endif
  const ask = () => { asked ||= requestAnimationFrame(frame) }
//#ifdef HELD
  // Gamepads are looked up before a picture, see held.js. After it the next one would show what is pressed now a picture too late.
  let last
  DEVICE.after = now => { if (asked && last === now) { cancelAnimationFrame(asked); asked = 0; ask() } }
//#endif
  const now = (all = true) => {
    cancelAnimationFrame(asked)
    // The clock of requestAnimationFrame, which must not run backwards.
    frame(document.timeline.currentTime, all)
  }
  const screen = await screenOf(Object.assign(core, { e, app, whole }))
  asked = 0
  const surface = () => {
    const size = e.fl_size(app)
    screen.size(Number(size >> 32n), Number(size & 0xffffffffn))
  }

  // A step of a wheel or a key moves the page smoothly, as browsers do. `rest` is what is left of the way.
  const calm = matchMedia("(prefers-reduced-motion: reduce)")
  let rest = 0, over = [0, 0], glided = 0, padded = -LULL
  const roll = (id, x, y, way) => { voice.push(); return send(EVENT.wheel, id, x, y, way) }
  const glide = (x, y, way) => {
    voice.push()
    if (calm.matches) return roll(0, x, y, way)
    if (!rest) glided = document.timeline.currentTime
    rest += way
    over = [x, y]
    ask()
  }
  const step = now => {
    const part = Math.abs(rest) < 1 ? rest : rest * (1 - Math.exp((glided - now) / GLIDE))
    rest -= part
    glided = now
    e.fl_event(app, EVENT.wheel, 0, ...over, part, performance.now())
  }

  // What the system is like. Some browsers keep its accent colour to themselves.
  const fine = matchMedia("(hover: hover) and (pointer: fine)"), night = matchMedia("(prefers-color-scheme: dark)")
//#ifdef CONTRAST
  const sharp = matchMedia("(prefers-contrast: more), (forced-colors: active)")
//#endif
  // Two letters as ten bits, see embed.blood.
  const letters = two => /^[a-z]{2}$/i.test(two) ? (two.charCodeAt(0) & 31) << 5 | two.charCodeAt(1) & 31 : 0
  const tellAround = () => {
    const ink = document.createElement("canvas").getContext("2d")
    ink.fillStyle = "#000001"
    ink.fillStyle = "AccentColor"
    const known = /^#(?!000001)(\w{6})$/.exec(ink.fillStyle)
    const is = (fine.matches && AROUND.mouse) | (night.matches && AROUND.dark) | (calm.matches && AROUND.still) | (covered && AROUND.covered)
//#ifdef CONTRAST
      | (sharp.matches && AROUND.contrast)
//#endif
    // The size of texts that the person set in the browser, whose usual one is 16.
    const text = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16
    let tongue = navigator.language
//#ifdef LANGUAGES
    // A page of a website with several languages has one of them, and the person only the region.
    const { language: own } = document.documentElement.dataset
    if (own) tongue = navigator.languages.find(one => one.startsWith(own)) ?? own
//#endif
    const [language, ...more] = tongue.split("-")
    e.fl_event(app, EVENT.around, is, known ? parseInt(known[1], 16) : -1, text, letters(language) << 10 | letters(more.at(-1) ?? ""), 0)
  }
  tellAround()
  const wishes = [fine, night, calm]
//#ifdef CONTRAST
  wishes.push(sharp)
//#endif
  for (const wish of wishes) wish.addEventListener("change", () => { tellAround(); ask() })
  addEventListener("languagechange", () => { tellAround(); ask() })

  function frame(now, all) {
    asked = 0
//#ifdef HELD
    last = now
//#endif
    if (words.waits) return
    if (rest) step(now)
    const t0 = performance.now()
    let bits = screen.frame(now, all)
    // Words come in a few rounds: measured, then drawn, and once more for rows that came into view.
    for (let round = 0; bits & FRAME.again && words.ready() && round < 8; round++) { work(); bits = screen.frame(now, all) }
    if (bits & FRAME.again) ask()
    const core = performance.now() - t0
    work()
    if (bits & FRAME.edited) keyboard?.mirror()
    // A frame that waits for words does not say how many screens there are.
    if (!(bits & FRAME.again)) places.sync(bits >>> FRAME.backs)
    voice?.frame(bits & (FRAME.changed | FRAME.reworded))
    if (bits & FRAME.changed && mouse) hover()
    if (bits & FRAME.changed) looked = false
    loadShown()
//#ifdef MATTER
    fall ??= DEVICE.matter({ e, app, module: DEVICE.module }, ask)
    fall()
//#endif
    onFrame?.({ core, changed: !!(bits & FRAME.changed) })
    if (bits & FRAME.animating || rest) ask()
  }

  const send = (kind, id, a, b, c) => {
    const bits = e.fl_event(app, kind, id, a, b, c, performance.now())
    // A hidden page gets no frames, so the last orders are taken here.
    work()
    ask()
    return bits
  }
  let keyboard, voice, translated
  // Where the mouse is without a pressed button. What lies there also changes when the page moves under it.
  let mouse = null
  const places = pages(() => {
    // Here Back leaves the screen, so the text field must not take it.
    if (keyboard?.open()) send(EVENT.key, 0, KEY.escape, 0, 0)
    send(EVENT.key, 0, KEY.back, 0, 0)
    keyboard?.mirror()
  }, paths)
  const work = jobs({ e, app, canvas, lend, ask, decode: decoder(), words, more, places, service, whole, texts: all => translated?.(all) })
  surface()
  // The build has not seen what an address behind the # shows.
  if (location.hash) await whole
  // The first frame shows the address that the page was opened with and what the host answers at once, such as the date, and does not change right after.
  work()
  await null
//#ifdef KEEP
  // What somebody has saved belongs to it, or an app with a dark look of its own would begin in a light one.
  if (DEVICE.kept) {
    cancelAnimationFrame(asked)
    asked = -1
    await whole
    await Promise.race([DEVICE.kept, new Promise(done => setTimeout(done, SAVED))])
  }
//#endif
  now()
  const waits = () => DEVICE.decodes || words.waits || screen.late?.()
  // The app shows the same as the ready-made first picture, and more, so nothing holds it up. Photos and shaders fade over, see page.blood.
  if (first && !first.dataset.soft && !waits()) { first.remove(); ask() }
  // The browser shows it before all that hears and answers somebody is made, which needs the rest of the module. A page in the background gets no frames.
  // The page itself keeps a tap on the ready-made first picture, see page.blood.
  let missed
  const tapped = ev => { missed = ev }
  if (!first) addEventListener("click", tapped)
  await Promise.all([whole, new Promise(done => { requestAnimationFrame(() => setTimeout(done)); setTimeout(done, UNSEEN) })])
  keyboard = typing({ e, app, canvas, input, lend, send, ask, now })
  voice = reader({ e, app, canvas, now, keyboard, link: places.link, acted: () => { work(); ask() }, leave: () => send(EVENT.key, 0, KEY.escape, 0, 0) })
  printing({ voice, resize: high => { send(EVENT.resize, 0, w, high ?? h, dense); now() } })
  words.fresh = voice.fonts
  translated = translation({ e, app, lend, ask, root: voice.root })
  // Two fingers, or Ctrl and the wheel, zoom the browser's page, unless they are on something that the app zooms.
  let held = 0
  // What pressed last: "mouse", "touch" or "pen". Not every browser says it for `contextmenu`.
  let by = "mouse"
  // That press is for the browser and its menu, up to its end: another button, or Ctrl with a click on a Mac.
  let theirs = false
  function hover([x, y] = mouse) {
    const bits = e.fl_event(app, EVENT.hover, 0, x, y, 0, performance.now())
    const look = bits & ANSWER.hand ? "pointer" : bits & ANSWER.beam ? "text" : ""
    for (const el of [canvas, voice.root]) if (el.style.cursor !== look) { el.style.cursor = look; el.style.setProperty("--over", look || "text") }
    if (bits & ANSWER.used) ask()
  }
  // How large the browser shows the page when a second finger comes, 0 with one. A browser that zooms does not always say that it has taken the first one.
  let zoom = 0
  // Whether what was pressed leaves the browser free to select text, and whether the mouse does that now.
  let free = false, marks = false, finger
  const pointer = kind => ev => {
    if (ev.pointerType === "mouse") {
      const r = box()
      mouse = ev.buttons ? null : [ev.clientX - r.left, ev.clientY - r.top]
      if (kind === EVENT.move && mouse) return hover()
    }
    if (kind === EVENT.down) {
      by = ev.pointerType
      theirs = ev.button > 0 || (MAC && ev.ctrlKey)
    }
    if (theirs) {
      if (kind === EVENT.down && !voice.leaves(ev)) keyboard.offer(ev, voice.root)
      return
    }
    if (kind === EVENT.down && voice.leaves(ev)) return
    const r = box()
    if (kind === EVENT.down) {
      rest = 0
      zoom = ev.isPrimary ? 0 : visualViewport.scale
      voice.down(ev)
      // The click goes to what has the pointer. A browser offers saved logins only after a click on the field itself.
      const fills = ev.target.autocomplete && ev.target.autocomplete !== "off"
      const bits = send(kind, ev.pointerId, ev.clientX - r.left, ev.clientY - r.top, ev.pointerType === "mouse" ? 1 : 0)
      free = bits & ANSWER.free && ev.target !== canvas
      finger = ev
      marks = free && ev.pointerType === "mouse"
      ev.target.closest(".words")?.classList.toggle("fixed", !free)
      if (marks) {
        send(EVENT.cancel, ev.pointerId, 0, 0, 0)
        return keyboard.mirror()
      }
      if (ev.pointerType === "mouse") voice.clear()
      ;(fills ? ev.target : canvas).setPointerCapture(ev.pointerId)
      ev.preventDefault()
      held = bits & ANSWER.held
      return keyboard.pointer(bits)
    }
    if (marks) return
    if (kind === EVENT.move) voice.push()
    // The pointer must not take the focus from the text input.
    ev.preventDefault()
    const bits = send(zoom && zoom !== visualViewport.scale ? EVENT.cancel : kind, ev.pointerId, ev.clientX - r.left, ev.clientY - r.top, ev.pointerType === "mouse" ? 1 : 0)
    held = bits & ANSWER.held
    if (kind !== EVENT.move) keyboard.pointer(bits)
    if (kind === EVENT.up) voice.up()
    // A tap takes the selection away, a swipe keeps it.
    if (kind === EVENT.up && finger && Math.abs(ev.clientX - finger.clientX) + Math.abs(ev.clientY - finger.clientY) < 10) voice.clear()
  }
  // Where the mouse is beside the texts, the selection begins or ends at the nearest one. Firefox puts its end elsewhere after this, so it is done once more
  // before anybody sees it.
  let start = null
  const ends = (ev, on) => {
    const at = voice.beside(ev), chosen = getSelection(), put = () => start ? chosen.setBaseAndExtent(...start, ...at) : chosen.extend(...at)
    if (!on || !chosen.rangeCount) start = at
    if (!at) return
    if (on) { ev.preventDefault(); put() }
    requestAnimationFrame(put)
  }
  // The reader's elements lie over the canvas, so a pointer meets either.
  for (const el of [canvas, voice.root]) {
    el.addEventListener("pointerdown", pointer(EVENT.down))
    el.addEventListener("pointermove", pointer(EVENT.move))
    el.addEventListener("pointerup", pointer(EVENT.up))
    el.addEventListener("pointercancel", pointer(EVENT.cancel))
    el.addEventListener("pointerleave", ev => { if (mouse && !voice.root.contains(ev.relatedTarget) && ev.relatedTarget !== canvas) { mouse = null; hover([-1, -1]) } })
    for (const type of ["touchstart", "touchmove"]) el.addEventListener(type, ev => { if (held && ev.cancelable) ev.preventDefault() }, { passive: false })
    el.addEventListener("mousedown", ev => {
      if (marks) ends(ev, ev.shiftKey)
      else ev.preventDefault()
    })
    el.addEventListener("mousemove", ev => { if (marks && ev.buttons) ends(ev, true) })
    // A finger that rests selects a word, and then no longer moves the page. Elsewhere the browser's own menu would end the touch.
    el.addEventListener("contextmenu", ev => { if (by !== "mouse" && !free) ev.preventDefault() })
    el.addEventListener("selectstart", () => {
      if (!free || !finger) return
      send(EVENT.cancel, finger.pointerId, 0, 0, 0)
      finger = null
    })
    el.addEventListener("wheel", ev => {
      const r = box()
      const [x, y] = [ev.clientX - r.left, ev.clientY - r.top]
      const unit = [1, LINE, h][ev.deltaMode]
      // Two fingers on a touchpad come as a wheel with Ctrl held, too.
      if (ev.ctrlKey) {
        if (send(EVENT.wheel, WHEEL.zoom, x, y, ev.deltaY * unit) & ANSWER.held) ev.preventDefault()
        return
      }
      ev.preventDefault()
      // Shift turns a wheel sideways; some browsers already do that themselves.
      const side = ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)
      const way = (side && ev.deltaX || ev.deltaY) * unit
      // A wheel turns in notches. A touchpad sends many small ways, which are smooth already. Now and then one of them is as long
      // as a notch, so what follows a touchpad closely is still the touchpad.
      const notch = ev.deltaMode > 0 || (ev.wheelDeltaY && ev.wheelDeltaY % NOTCH === 0)
      if (!side && notch && ev.timeStamp - padded > LULL) glide(x, y, way)
      else {
        // A page cannot tell fingers on a touchpad from what rolls on after them, only that new ones came.
        // What a first way as long as a notch has left goes along, unless they turn around.
        const left = !side && rest * way > 0 ? rest : 0
        rest = 0
        if (ev.timeStamp - padded > LULL) { roll(WHEEL.held, x, y, 0); roll(WHEEL.rolls, x, y, 0) }
        padded = ev.timeStamp
        roll((side ? 1 : 0) | WHEEL.rolls, x, y, way + left)
      }
    }, { passive: false })
  }

  // The input hears keys only while a field has the focus.
  document.addEventListener("keydown", ev => {
    if (ev.defaultPrevented || ev.target === keyboard.input()) return
    if (ev.key === "Escape" && send(EVENT.key, 0, KEY.escape, 0, 0) & ANSWER.used) ev.preventDefault()
    // What lies over the canvas has its own keys, such as Space for a video.
    if (ev.target !== document.body && ev.target !== canvas && !voice.root.contains(ev.target)) return
    // The keys that scroll any page. A list with the focus scrolls by itself, and Space presses a control.
    if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.target.matches("input, textarea, [role=textbox], .scrolls")) return
    if (ev.key === " " && ev.target.matches("button")) return
    const leaf = h * 0.9, end = 1e7
    const way = { ArrowDown: LINE, ArrowUp: -LINE, PageDown: leaf, PageUp: -leaf, " ": ev.shiftKey ? -leaf : leaf, End: end, Home: -end }[ev.key]
    if (!way) return
    ev.preventDefault()
    if (Math.abs(way) === end) roll(0, w / 2, h / 2, way)
    else glide(w / 2, h / 2, way)
  })

  const resized = () => {
    const [width, height] = room()
    // The observer also reports the size that the app opened with.
    if (!width || !height || (width === w && height === h && scale() === dense)) return
    w = width; h = height; dense = scale()
    useSystem()
    send(EVENT.resize, 0, w, h, dense)
    surface()
    voice.size()
    // The browser shows the new size right after this, so the picture for it cannot wait for the next frame.
    now()
  }
  new ResizeObserver(resized).observe(canvas)
  // On another screen the same size can have more pixels, which is nothing to the observer.
  const watch = () => matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener("change", () => { resized(); watch() }, { once: true })
  watch()
  // Nor does it hear of zooming. While that goes on, the browser stretches what is there.
  let zooms
  visualViewport.addEventListener("resize", () => { clearTimeout(zooms); zooms = setTimeout(resized, RESTS) })
  document.addEventListener("visibilitychange", () => { if (document.hidden) send(EVENT.pause, 0, 0, 0, 0) })
  voice.size()
  // What the first frame has said to them.
  keyboard.mirror()
  voice.frame(FRAME.changed)
  // A tap that came before the app was ready, at a place on the page.
  const tap = (x, y) => {
    const r = box()
    send(EVENT.down, 0, x - r.left, y - r.top, 0)
    keyboard.pointer(send(EVENT.up, 0, x - r.left, y - r.top, 0))
  }
  removeEventListener("click", tapped)
  if (missed) tap(missed.clientX, missed.clientY)
  return {
    // `draw` is for when the ready-made picture has gone, and for hot reload, which gives a running app another state.
    exports: e, app, draw: ask, tap,
    // Settles once the window shows the pictures `names` in full, and no shader is on its way.
    async calm(names) {
      names.forEach(loadNow)
      await Promise.all(names.map(name => loads[name]))
      // What is there before a round is in its picture.
      for (let more = true; more;) {
        more = waits()
        now(false)
        await new Promise(done => setTimeout(done, 20))
        more ||= waits()
      }
    },
  }
}
