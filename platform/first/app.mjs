// Runs an app without a browser, to see what a website shows at first. The module is a build with `embed_first.blood`.
import fs from "node:fs"
import { ORDER, RESULT } from "../web/orders.js"

// The numbers of the events are those of reader.js.
const RESIZE = 7, AROUND = 13
// What a system can be like, as in embed.blood.
export const DARK = 4, STILL = 8, CONTRAST = 16
const WORDS = 18, MOST = 20000, NONE = 0xffffffff
const CHANGED = 1, ANIMATING = 2, AGAIN = 64 // what a frame answers, see screen.js
const SOON = 1000 // ms of a timer that belongs to how a page appears

// Two letters as ten bits, as host.js has them.
const letters = two => /^[a-z]{2}$/i.test(two) ? (two.charCodeAt(0) & 31) << 5 | two.charCodeAt(1) & 31 : 0
const tongue = language => { const [two, ...more] = language.split("-"); return letters(two) << 10 | letters(more.at(-1) ?? "") }

// Answers `open(address, w, h, { language, scale, files })`, which gives the app in a window of that size after its first frame. `files` are its
// pictures, a list of [name, bytes].
export async function opener(module, fonts) {
  const code = await WebAssembly.compile(fs.readFileSync(module))
  return (address, w, h, { language = "", scale = 1, files = [] } = {}) => {
    const e = new WebAssembly.Instance(code, {}).exports
    e.__wasm_call_ctors?.()
    const put = bytes => {
      const at = e.blood_alloc(Math.max(bytes.length, 1), 16) >>> 0
      new Uint8Array(e.memory.buffer, at, bytes.length).set(bytes)
      return [at, bytes.length]
    }
    const text = (at, length) => new TextDecoder().decode(new Uint8Array(e.memory.buffer, at, length))
    const app = e.fl_open(w, h, scale, ...put(fonts))
    const around = look => e.fl_event(app, AROUND, look, -1, 0, tongue(language), 0)
    around(0)
    const waits = []
    const named = greet(e, app, put, text, address, waits)
    for (const [name, bytes] of files) e.fl_picture(app, ...put(new TextEncoder().encode(name)), ...put(bytes))
    e.fl_frame(app, 0, 0, 0, 0, 0)
    return {
      // The address and the title that the app gave itself, if any.
      ...named,
      // Much faster than another start.
      resize(w, h) {
        e.fl_event(app, RESIZE, 0, w, h, 1, 0)
        e.fl_frame(app, 0, 0, 0, 0, 0)
      },
      // Lets the system be as `look` says, such as DARK, or as usual again.
      system(look = 0) {
        around(look)
        e.fl_frame(app, 0, 0, 0, 0, 0)
      },
      // The frame as lines, see embed_first.blood.
      commands() {
        const [at, size] = put(new Uint8Array(Number(e.fl_first(app, 0, 0))))
        e.fl_first(app, at, size)
        const lines = text(at, size).split("\n")
        e.blood_free(at, size)
        return lines
      },
      // Whether the window has the picture `name`, which is one of `files`.
      seen: name => e.fl_seen(app, ...put(new TextEncoder().encode(name))) > 0,
      // The number of a picture in these lines.
      key: name => `${BigInt.asUintN(64, e.fl_key(...put(new TextEncoder().encode(name))))}`,
      // What the commands `from` to `to` of the frame draw into the box `x`, `y`, `w`, `h`, as the mean colours of `across` by `down` spots: red, green,
      // blue and alpha from 0 to 1, multiplied with the alpha. They are drawn over black and over white, which shows how much of them is clear.
      still(from, to, [x, y, w, h], across, down) {
        const size = e.fl_size(app), wide = Number(size >> 32n), high = Number(size & 0xffffffffn), [px, room] = put(new Uint8Array(wide * high * 4))
        const drawn = paper => {
          do e.fl_still(app, BigInt(from), BigInt(to), paper, px, room / 4); while (e.fl_decode(app))
          return new Uint8Array(e.memory.buffer, px, room).slice()
        }
        const [dark, light] = [drawn(0xff000000), drawn(0xffffffff)], out = new Float32Array(across * down * 4)
        const [left, top, right, low] = [x, y, x + w, y + h].map(v => Math.round(v * scale))
        for (let i = 0; i < across * down; i++) {
          // At least one pixel for each spot, also in a small box.
          const span = (at, all, from, to) => [from + Math.floor((to - from) * at / all), Math.max(from + Math.floor((to - from) * at / all) + 1, from + Math.floor((to - from) * (at + 1) / all))]
          const [x0, x1] = span(i % across, across, left, right), [y0, y1] = span(Math.floor(i / across), down, top, low)
          let n = 0
          for (let py = Math.max(y0, 0); py < Math.min(y1, high); py++) for (let px = Math.max(x0, 0); px < Math.min(x1, wide); px++, n++) {
            const at = (py * wide + px) * 4
            for (let k = 0; k < 3; k++) out[i * 4 + k] += dark[at + k] / 255
            out[i * 4 + 3] += 1 - (light[at + 1] - dark[at + 1]) / 255
          }
          for (let k = 0; k < 4; k++) out[i * 4 + k] /= n || 1
        }
        e.blood_free(px, room)
        return out
      },
      // What the app says that the page is about, or null when it has no `about.blood`.
      about() {
        if (!e.fl_about) return null
        const [at, size] = put(new Uint8Array(Number(e.fl_about(app, 0, 0))))
        e.fl_about(app, at, size)
        return JSON.parse(text(at, size))
      },
      // Which of the pictures `names` each element shows, or the address of one from the web, by the number of the element.
      pictures(names) {
        const known = put(new TextEncoder().encode(names.join("\n"))), [at, size] = put(new Uint8Array(Number(e.fl_shown(app, ...known, 0, 0))))
        e.fl_shown(app, ...known, at, size)
        return new Map(text(at, size).split("\n").filter(Boolean).map(line => [line.slice(0, line.indexOf(" ")), line.slice(line.indexOf(" ") + 1)]))
      },
      // The window as red, green, blue and alpha, once what moves at the start has come to rest, or null when the core alone cannot draw it.
      pixels() {
        const wide = Math.round(w * scale), high = Math.round(h * scale), shown = new Uint32Array(wide * high)
        const [damage] = put(new Uint8Array(16)), [px] = put(new Uint8Array(wide * high * 4))
        // The first frame was drawn for nobody, so all of it comes once more.
        for (const wider of [1, 0]) e.fl_event(app, RESIZE, 0, w + wider, h, scale, 0)
        let bits = ANIMATING
        for (let time = 0; time < 3000 && (bits & ANIMATING || waits.length); time += 100) {
          for (const id of waits.splice(0)) e.fl_answer(app, id, RESULT.done, 0, 0, 0, 0)
          bits = e.fl_frame(app, time, 0, 0, damage, 4)
          // Letters that only the system has.
          if (bits & AGAIN) return null
          if (bits & CHANGED) {
            // The core draws only what is new, and finds there which pictures it needs.
            const [left, top, across, down] = new Int32Array(e.memory.buffer, damage, 4)
            e.fl_rows(app, top, px, wide * down)
            const rows = new Uint32Array(e.memory.buffer, px, wide * down)
            for (let y = 0; y < down; y++) shown.set(rows.subarray(y * wide + left, y * wide + left + across), (top + y) * wide + left)
          }
          if (e.fl_decode(app)) bits |= ANIMATING
          greet(e, app, put, text, null, waits)
        }
        return { w: wide, h: high, bytes: new Uint8Array(shown.buffer) }
      },
      // What a screen reader is told, see reader.blood.
      entries() {
        const [words] = put(new Uint8Array(MOST * WORDS * 4)), [info] = put(new Uint8Array(8)), [letters, room] = put(new Uint8Array(1 << 22))
        if (e.fl_semantics(app, words, MOST * WORDS, letters, room, info, 2) !== 1) return []
        const [count] = new Uint32Array(e.memory.buffer, info, 1)
        const n = new Uint32Array(e.memory.buffer, words, count * WORDS), f = new Float32Array(e.memory.buffer, words, count * WORDS)
        return Array.from({ length: count }, (_, i) => {
          const at = i * WORDS, part = k => text(letters + n[at + k], n[at + k + 1])
          return { id: `${BigInt(n[at + 1]) << 32n | BigInt(n[at])}`, role: n[at + 2], inside: n[at + 4] === NONE ? -1 : n[at + 4], y: f[at + 6], w: f[at + 7], h: f[at + 8], label: part(11), content: part(13) }
        })
      },
    }
  }
}

// Answers the orders of the start as on a first visit to `address`, with nothing saved. The rest waits, because the app
// shows this frame before it hears from a server or a timer. `waits` gets what only `pixels` answers.
function greet(e, app, put, text, address, waits) {
  const named = {}
  let visited = false
  const [at, size] = put(new Uint8Array(1 << 16))
  for (;;) {
    const need = Number(e.fl_work(app, at, size))
    if (!need || need > size) return named
    const order = new DataView(e.memory.buffer, at, need), kind = order.getUint32(0, true), id = order.getUint32(4, true)
    if (kind === ORDER.address) {
      const length = order.getUint32(12, true), head = 16 + length
      named.address = text(at + 16, length)
      named.title = text(at + head + 4, order.getUint32(head, true))
    }
    if (kind === ORDER.timer && order.getUint32(8, true) <= SOON) waits.push(id)
    if (kind === ORDER.load) e.fl_answer(app, id, RESULT.missing, 0, 0, 0, 0)
    // The app asks again for the next address, which never comes.
    if (kind === ORDER.visit && !visited && address !== null) {
      visited = true
      e.fl_answer(app, id, RESULT.done, 0, 0, ...put(new TextEncoder().encode(address)))
    }
  }
}
