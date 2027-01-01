import { ORDER, RESULT } from "./numbers.js"
import { rested } from "./decoder.js"

// Carries out what the app orders: timers and addresses of `flodd.Work`, pictures to decode, and all that other files add.
// The other orders of packages/flodd/core/app/work.blood, device.blood, gear.blood, safe.blood, record.blood, stream.blood, talk.blood, views.blood and database.blood by their number. Their files, such as fetch.js, keep.js and share.js, add themselves here,
// and `flodd tool page` takes only those that the app uses.
export const DEVICE = {}
const NONE = new Uint8Array(0)
const ROOM = 4096
const PATIENCE = 1000 // ms that a frame waits for letters

// Answers a function that takes all waiting orders. Call it after every call that can run the app.
// `decode` comes from decoder.js, `words` from words.js, `places` from history.js and
// `texts` from translation.js. `whole` is a promise for the second half of the module, see host.js.
export function jobs({ e, app, canvas, lend, ask, decode, words, places, service, texts, more, whole, store = "flodd" }) {
  Object.assign(DEVICE, { places, service, canvas, store })
  // How to stop the timers and requests that still run.
  const running = new Map()
  let room = 0, size = 0

  // With a way to stop it, more answers can follow.
  function answer(id, code, head = "", body = NONE, stop) {
    stop ? running.set(id, stop) : running.delete(id)
    const known = lend(new TextEncoder().encode(head), (h, hn) => lend(body, (b, bn) => e.fl_answer(app, id, code, h, hn, b, bn)))
    if (known) ask()
    run()
  }

  // The first half can take the address, the time and that nothing is saved, see platform/first/used.mjs. For any other answer the app may need all of the module.
  const later = async (kind, id, code, ...more) => {
    if (![ORDER.visit, ORDER.now, ORDER.online].includes(kind) && code !== RESULT.missing) await whole
    answer(id, code, ...more)
  }

  // `DEVICE.decodes` counts those on their way to the screen.
  async function picture(id, w, h) {
    DEVICE.decodes = (DEVICE.decodes ?? 0) + 1
    await whole
    let size = Number(e.fl_file(app, id, 0, 0))
//#ifdef SVG
    // It may be shown in another size by now, and then this one has no file any more.
    if (await rested(size)) size = Number(e.fl_file(app, id, 0, 0))
//#endif
    const file = lend(new Uint8Array(size), (at, n) => { e.fl_file(app, id, at, n); return new Uint8Array(e.memory.buffer, at, n).slice() })
    const pixels = size ? await decode(file, w, h) : null
    // The order needs its answer even without pixels, because only a few are given at a time.
    const hand = bytes => lend(bytes, (at, n) => e.fl_pixels(app, id, at, n / 4))
    let shows = 0
    try { shows = hand(pixels ?? NONE) } catch (err) { console.warn("a picture is not shown:", err.message); hand(NONE) }
    if (shows) ask()
    run()
    DEVICE.decodes--
  }

  function carryOut(kind, id, ms, name, head, body) {
    if (kind === ORDER.timer) {
      const timer = setTimeout(() => later(kind, id, RESULT.done), ms)
      running.set(id, () => clearTimeout(timer))
    }
    else if (kind === ORDER.decode) {
      const [w, h] = new Uint32Array(body.buffer)
      picture(id, w, h)
    }
    // The frame waits for these, so they are answered on the spot, except for the very first.
    else if (kind === ORDER.words || kind === ORDER.pieces) {
      const reply = () => lend(kind === ORDER.words ? words.measure(body) : words.draw(body), (b, bn) => e.fl_answer(app, id, RESULT.done, 0, 0, b, bn))
      // No frame comes until the other letters are there, so nothing is shown in two fonts one after the other. Without a network the system draws them.
      const { file, letters } = more ?? {}
      if (kind === ORDER.words && file && words.texts(body).some(text => letters.test(text))) {
        words.waits = true
        fetch(file, { signal: AbortSignal.timeout(PATIENCE) })
          .then(async got => {
            const all = new Uint8Array(await got.arrayBuffer())
            await whole
            if (!lend(all, (b, bn) => e.fl_answer(app, id, RESULT.fonts, 0, 0, b, bn))) throw new Error(`the server answers ${got.status}`)
            more = null
            words.fresh?.()
          })
          .catch(async err => { console.warn(`${file} is missing:`, err.message); await words.load(); reply() })
          .finally(() => { words.waits = false; ask() })
      }
      else if (words.ready()) reply()
      else words.load().then(() => { reply(); ask() })
    }
    else if (kind === ORDER.open) {
      // Another page of this website comes in the same tab, so that Back leads here again.
      if (`${name}/`.startsWith(`${location.origin}/`)) location.href = name
      // Anything else, such as javascript:, could run code in this page.
      else if (/^(https?|mailto|tel):/i.test(name)) window.open(name, "_blank", "noopener")
      else console.warn("not opened:", name)
    }
    else if (kind === ORDER.address) places.show(name, head)
    else if (kind === ORDER.visit) places.visit(to => answer(id, RESULT.done, "", new TextEncoder().encode(to)))
    else if (kind === ORDER.texts) texts(body)
    // Not from inside run(), which is still taking orders.
    else if (DEVICE[kind]) {
      const stop = DEVICE[kind]({ id, ms, name, head, body, until: end => running.set(id, end) }, async (code, bytes, head, more) => { await null; return later(kind, id, code, head, bytes, more) })
      if (typeof stop === "function") running.set(id, stop) // others answer with a promise
    }
    else if (kind === ORDER.forget) { running.get(id)?.(); running.delete(id) }
  }

  // The next order as numbers, texts and its own copy of the bytes.
  function next() {
    for (;;) {
      const need = Number(e.fl_work(app, room, size))
      if (!need) return null
      if (need > size) {
        if (room) e.blood_free(room, size)
        size = 0
        room = e.blood_alloc(Math.max(need, ROOM), 16) >>> 0
        if (!room) throw new Error("out of memory")
        size = Math.max(need, ROOM)
        continue
      }
      const view = new DataView(e.memory.buffer, room, need)
      let at = 12
      const chunk = () => {
        const n = view.getUint32(at, true), from = room + at + 4
        at += 4 + n
        return new Uint8Array(e.memory.buffer, from, n).slice()
      }
      const text = () => new TextDecoder().decode(chunk())
      return [view.getUint32(0, true), view.getUint32(4, true), view.getUint32(8, true), text(), text(), chunk()]
    }
  }

  function run() {
    for (let order; (order = next()); ) {
      // One that no browser can do, such as opening an address that is none, must not hold up the others.
      try { carryOut(...order) } catch (err) {
        if (err instanceof WebAssembly.RuntimeError) throw err // the app itself broke off
        console.warn("refused:", err.message)
        queueMicrotask(() => later(order[0], order[1], RESULT.refused))
      }
    }
  }
  return run
}
