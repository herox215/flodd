// Falling solids beside the page: a worker does the steps, so that no picture waits for one. It runs the module of the app, with a copy of the page's memory
// for each new tower, see packages/flodd/extras/matter/matter_far.blood. Where a browser or the rules of a website allow no such worker, the page does the steps itself.
import { DEVICE } from "./jobs.js"

// The worker, which gets its text from here and so must not use anything outside.
function steps() {
  let e, app, room = 0, size = 0
  onmessage = ({ data: { module, memory, order, number, app: of, spare } }) => {
    if (memory) {
      e = new WebAssembly.Instance(module).exports
      const more = memory.byteLength - e.memory.buffer.byteLength
      if (more > 0) e.memory.grow(more / 65536)
      new Uint8Array(e.memory.buffer).set(new Uint8Array(memory))
      app = of
      room = size = 0
    }
    if (!order) return
    // The memory may move with every call.
    const fit = count => {
      if (count <= size) return
      if (room) e.blood_free(room, size * 4)
      size = count * 2
      room = e.blood_alloc(size * 4, 16) >>> 0
    }
    fit(order.length)
    new Uint32Array(e.memory.buffer, room, order.length).set(order)
    const count = e.fl_far_do(app, room, order.length)
    fit(count)
    e.fl_far_read(app, room, count)
    const words = spare?.byteLength >= count * 4 ? spare : new ArrayBuffer(count * 8)
    new Uint32Array(words).set(new Uint32Array(e.memory.buffer, room, count))
    postMessage({ number, words, count }, [words])
  }
}

// Answers what the page calls after each frame.
DEVICE.matter = ({ e, app, module }, ask) => {
  if (!e.fl_far_ask) return () => {} // a development build of an app without this
  let worker, number = 0n, spare, gone = false
  const lost = why => {
    if (gone) return
    gone = true
    worker?.terminate()
    console.warn("no worker for what falls:", why)
    e.fl_far_tell(app, number, 0, 0)
    ask()
  }
  // Runs `use` with room for so many words in the module's memory.
  const lend = (count, use) => {
    const at = e.blood_alloc(count * 4, 16) >>> 0
    try { use(at) } finally { e.blood_free(at, count * 4) }
  }
  const next = () => {
    if (gone) return
    const count = e.fl_far_ask(app, number + 1n)
    if (count === 1) {
      const memory = e.memory.buffer.slice(0)
      worker.postMessage({ module, memory, app }, [memory])
    } else if (count) {
      number++
      let order
      lend(count, at => { e.fl_far_read(app, at, count); order = new Uint32Array(e.memory.buffer, at, count).slice() })
      worker.postMessage({ order, number, spare }, spare ? [spare] : [])
      spare = undefined
    }
  }
  try {
    const url = URL.createObjectURL(new Blob([`(${steps})()`], { type: "text/javascript" }))
    worker = new Worker(url)
    worker.onerror = ev => lost(ev.message)
    worker.onmessage = ({ data: { number, words, count } }) => {
      lend(count, at => {
        new Uint32Array(e.memory.buffer, at, count).set(new Uint32Array(words, 0, count))
        e.fl_far_tell(app, number, at, count)
      })
      spare = words
      next()
    }
  } catch (err) { lost(err.message) }
  return next
}
