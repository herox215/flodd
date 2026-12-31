// Browser host for a Flodd app: moves events in and frames out, and sleeps while nothing moves.
import { AGAIN, ANIMATING, CHANGED, earlyGpu } from "./screen.js"
import { MAC, USED, typing } from "./typing.js"
import { pages } from "./history.js"
import { DEVICE, jobs } from "./jobs.js"
import { decoder } from "./decoder.js"
import { systemWords } from "./words.js"
import { REWORDED, reader } from "./reader.js"
import { translation } from "./translation.js"
import { printing } from "./print.js"
const KIND = { down: 1, move: 2, up: 3, cancel: 4, wheel: 5, key: 6, resize: 7, pause: 10, system: 11, hover: 12, around: 13 }
const ESCAPE = 7, BACK = 8
const HELD = 8, HAND = 16, BEAM = 32
const EDITED = 8, BACKS = 8
const GLIDE = 45 // ms in which about two thirds of the way are done
const LINE = 40, NOTCH = 120
const WIDE = 700 // from here on a page loads the pictures of its wide form
const SAVED = 200 // ms that the first frame waits for what is saved
const PAD_HELD = 4, PAD_ROLLS = 8, LULL = 100, MOUSE = 2, DARK = 4, STILL = 8, CONTRAST = 16, COVERED = 32 // see packages/flodd/embed.blood

// A file is given as its bytes or as what `fetch` answers.
async function bytesOf(file) {
  const got = await file
  if (!(got instanceof Response)) return got
  if (!got.ok) throw new Error(`${got.url} answers ${got.status}`)
  return new Uint8Array(await got.arrayBuffer())
}

// Compiles while the module still arrives, if the server names its type; browsers insist on that.
async function moduleOf(file) {
  const got = await file
  const streams = got instanceof Response && got.ok && got.headers.get("Content-Type")?.startsWith("application/wasm")
  const { instance, module } = await (streams ? WebAssembly.instantiateStreaming(got) : WebAssembly.instantiate(await bytesOf(got)))
//#ifdef MATTER COMPUTE
  DEVICE.module = module
//#endif
  return instance.exports
}

// `shaders` holds the texts of platform/gpu/box.vert and box.frag. Without them the CPU draws.
// `paths` lists the addresses that have a page of their own, see history.js.
// `service` is a promise of the registered service worker, for note.js. A single file has none.
// `more` is for `fonts` with only the letters that the app's own texts need: `file` has the others, and `letters` matches them.
// `pictures` maps names for `ui.image` to their bytes or to the address of a file. A file is loaded at once when `data-pictures` has its
// place in this list: the build knows what the first window has, on a phone and after a comma in a wide window. It stands at the ready-made first picture,
// and goes with it when the app shows something else, or at the canvas of a page without one. All others that a screen shows, also
// further down, come right after the ready-made first picture has gone, so that they do not hold up what is seen.
export async function start({ wasm, fonts, more, pictures = {}, canvas, input, shaders, paths, service, onFrame }) {
  const core = {}, screenOf = earlyGpu(canvas, shaders, core, () => ask())
  // The first picture may have loaded a file already. Its name has a hash, so whatever the browser has is right, also from a server that says nothing about that.
  const load = file => fetch(file, { priority: "low", cache: "force-cache" }), names = Object.keys(pictures)
  const first = document.getElementById("first"), [narrow = "", wide = narrow] = ((first ?? canvas).dataset.pictures ?? "").split(","), needed = (innerWidth < WIDE ? narrow : wide).split(" ").filter(Boolean)
  const early = Object.fromEntries(needed.map(i => [names[i], load(pictures[names[i]])]))
  const [e, given] = await Promise.all([moduleOf(wasm), bytesOf(fonts)])
  e.__wasm_call_ctors?.()

  // Runs `use` with `bytes` copied into the module's memory.
  const lend = (bytes, use) => {
    const at = e.blood_alloc(Math.max(1, bytes.length), 16) >>> 0
    if (!at) throw new Error("out of memory")
    new Uint8Array(e.memory.buffer, at, bytes.length).set(bytes)
    try { return use(at, bytes.length) } finally { e.blood_free(at, Math.max(1, bytes.length)) }
  }

  const box = () => canvas.getBoundingClientRect()
  const scale = () => Math.min(3, window.devicePixelRatio || 1)
  // As large as the browser shows it, which is in whole pixels of the screen. Else it would stretch the picture and blur it.
  const room = () => {
    const r = box(), dense = scale(), long = (from, to) => (Math.round(to * dense) - Math.round(from * dense)) / dense
    return [long(r.left, r.right), long(r.top, r.bottom)]
  }
  let [w, h] = room(), dense = scale()
  const app = lend(given, (at, n) => e.fl_open(w, h, scale(), at, n))
  if (!app) throw new Error("the fonts could not be read")
  // The first frame takes about as long as all before it, so the page can answer in between.
  await new Promise(done => setTimeout(done))
  const words = systemWords()
  const useSystem = () => e.fl_event(app, KIND.system, 0, scale(), 0, 0, 0)
  useSystem()
  const picture = (name, bytes) => lend(new TextEncoder().encode(name), (n, nn) => lend(bytes, (b, bn) => e.fl_picture(app, n, nn, b, bn)))
  const addPicture = (name, bytes) => { if (!bytes.length || !picture(name, bytes)) console.warn(`${name} is not a picture`) }
  const loads = {}, later = new Map(), none = new Uint8Array()
  // One that does not come, as on a bad line, is asked for again after 1, 4 and 16 seconds, from the server and not from what the browser keeps.
  const get = (name, file, rest = 1000) => {
    loads[name] = bytesOf(file).then(bytes => { addPicture(name, bytes); ask() }, err => {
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
  const now = (all = true) => {
    cancelAnimationFrame(asked)
    // The clock of requestAnimationFrame, which must not run backwards.
    frame(document.timeline.currentTime, all)
  }
  const screen = await screenOf(Object.assign(core, { e, app }))
  asked = 0
  const surface = () => {
    const size = e.fl_size(app)
    screen.size(Number(size >> 32n), Number(size & 0xffffffffn))
  }

  // A step of a wheel or a key moves the page smoothly, as browsers do. `rest` is what is left of the way.
  const calm = matchMedia("(prefers-reduced-motion: reduce)")
  let rest = 0, over = [0, 0], glided = 0, padded = -LULL
  const roll = (id, x, y, way) => { voice.push(); return send(KIND.wheel, id, x, y, way) }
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
    e.fl_event(app, KIND.wheel, 0, ...over, part, performance.now())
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
    const is = (fine.matches && MOUSE) | (night.matches && DARK) | (calm.matches && STILL) | (covered && COVERED)
//#ifdef CONTRAST
      | (sharp.matches && CONTRAST)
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
    e.fl_event(app, KIND.around, is, known ? parseInt(known[1], 16) : -1, text, letters(language) << 10 | letters(more.at(-1) ?? ""), 0)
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
    if (words.waits) return
    if (rest) step(now)
    const t0 = performance.now()
    let bits = screen.frame(now, all)
    // Words come in a few rounds: measured, then drawn, and once more for rows that came into view.
    for (let round = 0; bits & AGAIN && words.ready() && round < 8; round++) { work(); bits = screen.frame(now, all) }
    if (bits & AGAIN) ask()
    const core = performance.now() - t0
    work()
    if (bits & EDITED) keyboard.mirror()
    places.sync(bits >>> BACKS)
    voice.frame(bits & (CHANGED | REWORDED))
    if (bits & CHANGED && mouse) hover()
    if (bits & CHANGED) looked = false
    loadShown()
//#ifdef MATTER
    fall ??= DEVICE.matter({ e, app, module: DEVICE.module }, ask)
    fall()
//#endif
    onFrame?.({ core, changed: !!(bits & CHANGED) })
    if (bits & ANIMATING || rest) ask()
  }

  const send = (kind, id, a, b, c) => {
    const bits = e.fl_event(app, kind, id, a, b, c, performance.now())
    // A hidden page gets no frames, so the last orders are taken here.
    work()
    ask()
    return bits
  }
  const places = pages(() => {
    // Here Back leaves the screen, so the text field must not take it.
    if (keyboard.open()) send(KIND.key, 0, ESCAPE, 0, 0)
    send(KIND.key, 0, BACK, 0, 0)
    keyboard.mirror()
  }, paths)
  const work = jobs({ e, app, canvas, lend, ask, decode: decoder(), words, more, places, service, texts: all => translated(all) })
  const keyboard = typing({ e, app, canvas, input, lend, send, ask, now })
  const voice = reader({ e, app, canvas, now, keyboard, link: places.link, acted: () => { work(); ask() }, leave: () => send(KIND.key, 0, ESCAPE, 0, 0) })
  printing({ voice, resize: high => { send(KIND.resize, 0, w, high ?? h, scale()); now() } })
  const translated = translation({ e, app, lend, ask, root: voice.root })
  // Two fingers, or Ctrl and the wheel, zoom the browser's page, unless they are on something that the app zooms.
  let held = 0
  // Where the mouse is without a pressed button. What lies there also changes when the page moves under it.
  let mouse = null
  // What pressed last: "mouse", "touch" or "pen". Not every browser says it for `contextmenu`.
  let by = "mouse"
  // That press is for the browser and its menu, up to its end: another button, or Ctrl with a click on a Mac.
  let theirs = false
  function hover([x, y] = mouse) {
    const bits = e.fl_event(app, KIND.hover, 0, x, y, 0, performance.now())
    const look = bits & HAND ? "pointer" : bits & BEAM ? "text" : ""
    for (const el of [canvas, voice.root]) if (el.style.cursor !== look) el.style.cursor = look
    if (bits & USED) ask()
  }
  const pointer = kind => ev => {
    if (ev.pointerType === "mouse") {
      const r = box()
      mouse = ev.buttons ? null : [ev.clientX - r.left, ev.clientY - r.top]
      if (kind === KIND.move && mouse) return hover()
    }
    if (kind === KIND.down) {
      by = ev.pointerType
      theirs = ev.button > 0 || (MAC && ev.ctrlKey)
    }
    if (theirs) {
      if (kind === KIND.down && !voice.leaves(ev)) keyboard.offer(ev, voice.root)
      return
    }
    if (kind === KIND.down && voice.leaves(ev)) return
    const r = box()
    if (kind === KIND.down) {
      rest = 0
      voice.down(ev)
      // The click goes to what has the pointer. A browser offers saved logins only after a click on the field itself.
      const fills = ev.target.autocomplete && ev.target.autocomplete !== "off"
      ;(fills ? ev.target : canvas).setPointerCapture(ev.pointerId)
    }
    if (kind === KIND.move) voice.push()
    // The pointer must not take the focus from the text input.
    ev.preventDefault()
    const bits = send(kind, ev.pointerId, ev.clientX - r.left, ev.clientY - r.top, ev.pointerType === "mouse" ? 1 : 0)
    held = bits & HELD
    if (kind !== KIND.move) keyboard.pointer(bits)
    if (kind === KIND.up) voice.up()
  }
  // The reader's elements lie over the canvas, so a pointer meets either.
  for (const el of [canvas, voice.root]) {
    el.addEventListener("pointerdown", pointer(KIND.down))
    el.addEventListener("pointermove", pointer(KIND.move))
    el.addEventListener("pointerup", pointer(KIND.up))
    el.addEventListener("pointercancel", pointer(KIND.cancel))
    el.addEventListener("pointerleave", ev => { if (mouse && !voice.root.contains(ev.relatedTarget) && ev.relatedTarget !== canvas) { mouse = null; hover([-1, -1]) } })
    for (const type of ["touchstart", "touchmove"]) el.addEventListener(type, ev => { if (held && ev.cancelable) ev.preventDefault() }, { passive: false })
    el.addEventListener("mousedown", ev => ev.preventDefault())
    // Holding a finger selects a word; the browser's own menu would end the touch.
    el.addEventListener("contextmenu", ev => { if (by !== "mouse") ev.preventDefault() })
    el.addEventListener("wheel", ev => {
      const r = box()
      const [x, y] = [ev.clientX - r.left, ev.clientY - r.top]
      const unit = [1, LINE, h][ev.deltaMode]
      // Two fingers on a touchpad come as a wheel with Ctrl held, too.
      if (ev.ctrlKey) {
        if (send(KIND.wheel, 2, x, y, ev.deltaY * unit) & HELD) ev.preventDefault()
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
        if (ev.timeStamp - padded > LULL) { roll(PAD_HELD, x, y, 0); roll(PAD_ROLLS, x, y, 0) }
        padded = ev.timeStamp
        roll((side ? 1 : 0) | PAD_ROLLS, x, y, way + left)
      }
    }, { passive: false })
  }

  // The input hears keys only while a field has the focus.
  document.addEventListener("keydown", ev => {
    if (ev.defaultPrevented || ev.target === keyboard.input()) return
    if (ev.key === "Escape" && send(KIND.key, 0, ESCAPE, 0, 0) & USED) ev.preventDefault()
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
    send(KIND.resize, 0, w, h, scale())
    surface()
    voice.size()
    // The browser shows the new size right after this, so the picture for it cannot wait for the next frame.
    now()
  }
  new ResizeObserver(resized).observe(canvas)
  // On another screen the same size can have more pixels, which is nothing to the observer.
  const watch = () => matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener("change", () => { resized(); watch() }, { once: true })
  watch()
  document.addEventListener("visibilitychange", () => { if (document.hidden) send(KIND.pause, 0, 0, 0, 0) })
  surface()
  voice.size()
  // The first frame shows the address that the page was opened with and what the host answers at once, such as the date, and does not change right after.
  work()
  await null
//#ifdef KEEP
  // What somebody has saved belongs to it, or an app with a dark look of its own would begin in a light one.
  if (DEVICE.kept) {
    cancelAnimationFrame(asked)
    asked = -1
    await Promise.race([DEVICE.kept, new Promise(done => setTimeout(done, SAVED))])
  }
//#endif
  now()
  const waits = () => DEVICE.decodes || words.waits || screen.late?.()
  // The app shows the same as the ready-made first picture, and more, so nothing holds it up. Photos and shaders fade over, see page.blood.
  if (first && !first.dataset.soft && !waits()) { first.remove(); ask() }
  return {
    // `draw` is for when the ready-made picture has gone, and for hot reload, which gives a running app another state.
    exports: e, app, draw: ask,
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
    // A tap that came before the app was ready, at a place on the page.
    tap(x, y) {
      const r = box()
      send(KIND.down, 0, x - r.left, y - r.top, 0)
      keyboard.pointer(send(KIND.up, 0, x - r.left, y - r.top, 0))
    },
  }
}
