// Runs an app without a browser, to see what a website shows at first. The module is a build with `embed_first.blood`.
import fs from "node:fs"
import { ORDER, RESULT } from "../web/orders.js"

// The numbers of the events are those of reader.js.
const RESIZE = 7, AROUND = 13, DARK = 4
const WORDS = 18, MOST = 20000, NONE = 0xffffffff

// Answers `open(address, w, h)`, which gives the app in a window of that size after its first frame.
export async function opener(module, fonts) {
  const code = await WebAssembly.compile(fs.readFileSync(module))
  return (address, w, h) => {
    const e = new WebAssembly.Instance(code, {}).exports
    e.__wasm_call_ctors?.()
    const put = bytes => {
      const at = e.blood_alloc(Math.max(bytes.length, 1), 16) >>> 0
      new Uint8Array(e.memory.buffer, at, bytes.length).set(bytes)
      return [at, bytes.length]
    }
    const text = (at, length) => new TextDecoder().decode(new Uint8Array(e.memory.buffer, at, length))
    const app = e.fl_open(w, h, 1, ...put(fonts))
    const named = greet(e, app, put, text, address)
    e.fl_frame(app, 0, 0, 0, 0, 0)
    return {
      // The address and the title that the app gave itself, if any.
      ...named,
      // Much faster than another start.
      resize(w, h) {
        e.fl_event(app, RESIZE, 0, w, h, 1, 0)
        e.fl_frame(app, 0, 0, 0, 0, 0)
      },
      // Lets the system be dark, or light again.
      shade(on) {
        e.fl_event(app, AROUND, on ? DARK : 0, -1, 0, 0, 0)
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
      // What the app says that the page is about, or null when it has no `about.blood`.
      about() {
        if (!e.fl_about) return null
        const [at, size] = put(new Uint8Array(Number(e.fl_about(app, 0, 0))))
        e.fl_about(app, at, size)
        return JSON.parse(text(at, size))
      },
      // What a screen reader is told, see reader.blood.
      entries() {
        const [words] = put(new Uint8Array(MOST * WORDS * 4)), [info] = put(new Uint8Array(8)), [letters, room] = put(new Uint8Array(1 << 22))
        if (e.fl_semantics(app, words, MOST * WORDS, letters, room, info, 2) !== 1) return []
        const [count] = new Uint32Array(e.memory.buffer, info, 1)
        const n = new Uint32Array(e.memory.buffer, words, count * WORDS), f = new Float32Array(e.memory.buffer, words, count * WORDS)
        return Array.from({ length: count }, (_, i) => {
          const at = i * WORDS, part = k => text(letters + n[at + k], n[at + k + 1])
          return { role: n[at + 2], inside: n[at + 4] === NONE ? -1 : n[at + 4], y: f[at + 6], h: f[at + 8], label: part(11), content: part(13) }
        })
      },
    }
  }
}

// Answers the orders of the start as on a first visit to `address`, with nothing saved. The rest waits, because the app
// shows this frame before it hears from a server or a timer.
function greet(e, app, put, text, address) {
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
    if (kind === ORDER.load) e.fl_answer(app, id, RESULT.missing, 0, 0, 0, 0)
    // The app asks again for the next address, which never comes.
    if (kind === ORDER.visit && !visited) {
      visited = true
      e.fl_answer(app, id, RESULT.done, 0, 0, ...put(new TextEncoder().encode(address)))
    }
  }
}
