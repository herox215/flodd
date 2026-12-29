// Carries out what the app orders: requests, timers and storage of `flodd.Work`, and pictures to decode.
// The numbers are those of packages/flodd/embed_work.blood.
const JOB = { fetch: 1, timer: 2, load: 3, save: 4, remove: 5, forget: 6, decode: 7, words: 8, pieces: 9, open: 10, address: 11, visit: 12, texts: 13 }
export const RESULT = { done: 0, offline: 1, timeout: 2, missing: 3, storage: 4, refused: 5, dismissed: 6, conflict: 7 }
// The orders of packages/flodd/device.blood and database.blood by their number. Their files share.js, photo.js, note.js and database.js add themselves here,
// and page.py takes only those that the app uses.
export const DEVICE = {}
const NONE = new Uint8Array(0)
const ROOM = 4096

// Keys and bytes in the browser's database `name`. Each step waits for the one before.
function storage(name) {
  let db, last = Promise.resolve()
  const done = request => new Promise((ok, fail) => {
    request.onsuccess = () => ok(request.result)
    request.onerror = request.onblocked = () => fail(request.error ?? new Error("the database is in use"))
  })
  const open = () => {
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => request.result.createObjectStore("bytes")
    return done(request)
  }
  const step = async (mode, use) => {
    // A failed open is tried again by the next step.
    db ??= await open()
    const change = db.transaction("bytes", mode)
    const finished = new Promise((ok, fail) => {
      change.oncomplete = ok
      change.onabort = () => fail(change.error ?? new Error("the change was undone"))
    })
    // A failure of the request also ends the transaction, so only one of them is reported.
    finished.catch(() => {})
    const result = await done(use(change.objectStore("bytes")))
    await finished
    return result
  }
  return (mode, use) => {
    const result = last.then(() => step(mode, use))
    last = result.catch(() => {})
    return result
  }
}

// Answers a function that takes all waiting orders. Call it after every call that can run the app.
// `decode` comes from decoder.js, `words` from words.js, `places` from history.js and
// `texts` from translation.js.
export function jobs({ e, app, lend, ask, decode, words, places, service, texts, store = "flodd" }) {
  const stored = storage(store)
  Object.assign(DEVICE, { places, service })
  // How to stop the timers and requests that still run.
  const running = new Map()
  let room = 0, size = 0

  function answer(id, code, head = "", body = NONE) {
    running.delete(id)
    const known = lend(new TextEncoder().encode(head), (h, hn) => lend(body, (b, bn) => e.fl_answer(app, id, code, h, hn, b, bn)))
    if (known) ask()
    run()
  }

  async function request(id, ms, url, head, body) {
    const stop = new AbortController()
    let late = false, cancelled = false
    const limit = setTimeout(() => { late = true; stop.abort() }, ms)
    running.set(id, () => { cancelled = true; clearTimeout(limit); stop.abort() })
    const [method, ...lines] = head.split("\n")
    let ready
    try {
      const target = new URL(url, location.href)
      if (!/^https?:$/.test(target.protocol)) throw new TypeError(`${target.protocol} is not supported`)
      const headers = lines.map(l => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()])
      ready = new Request(target, { method, headers, body: body.length ? body : undefined, signal: stop.signal })
    } catch (err) {
      clearTimeout(limit)
      console.warn("request refused:", err.message)
      // Not from inside run(), which is still taking orders.
      queueMicrotask(() => { if (!cancelled) answer(id, RESULT.refused) })
      return
    }
    let result
    try {
      const reply = await fetch(ready)
      const bytes = new Uint8Array(await reply.arrayBuffer())
      result = [reply.status, [...reply.headers].map(([k, v]) => `${k}: ${v}`).join("\n"), bytes]
    } catch {
      result = [late ? RESULT.timeout : RESULT.offline]
    }
    clearTimeout(limit)
    if (!cancelled) answer(id, ...result)
  }

  function keep(id, mode, use) {
    stored(mode, use).then(
      found => mode === "readwrite" ? answer(id, RESULT.done) : found ? answer(id, RESULT.done, "", found) : answer(id, RESULT.missing),
      err => {
        console.warn("storage failed:", err.message)
        // The browser gives an embedded page no storage at all.
        answer(id, err.name === "SecurityError" ? RESULT.refused : RESULT.storage)
      })
  }

  async function picture(id, w, h) {
    const size = Number(e.fl_file(app, id, 0, 0))
    const file = lend(new Uint8Array(size), (at, n) => { e.fl_file(app, id, at, n); return new Uint8Array(e.memory.buffer, at, n).slice() })
    const pixels = size ? await decode(file, w, h) : null
    // The order needs its answer even without pixels, because only a few are given at a time.
    const hand = bytes => lend(bytes, (at, n) => e.fl_pixels(app, id, at, n / 4))
    let shows = 0
    try { shows = hand(pixels ?? NONE) } catch (err) { console.warn("a picture is not shown:", err.message); hand(NONE) }
    if (shows) ask()
    run()
  }

  function carryOut(kind, id, ms, name, head, body) {
    if (kind === JOB.fetch) request(id, ms, name, head, body)
    else if (kind === JOB.timer) {
      const timer = setTimeout(() => answer(id, RESULT.done), ms)
      running.set(id, () => clearTimeout(timer))
    }
    else if (kind === JOB.load) keep(id, "readonly", s => s.get(name))
    else if (kind === JOB.save) {
      // The ready-made first picture shows an app without saved data, so from now on it is left out.
      try { localStorage.flodd = 1 } catch {}
      keep(id, "readwrite", s => s.put(body, name))
    }
    else if (kind === JOB.remove) keep(id, "readwrite", s => s.delete(name))
    else if (kind === JOB.decode) {
      const [w, h] = new Uint32Array(body.buffer)
      picture(id, w, h)
    }
    // The frame waits for these, so they are answered on the spot, except for the very first.
    else if (kind === JOB.words || kind === JOB.pieces) {
      const reply = () => lend(kind === JOB.words ? words.measure(body) : words.draw(body), (b, bn) => e.fl_answer(app, id, RESULT.done, 0, 0, b, bn))
      if (words.ready()) reply()
      else words.load().then(() => { reply(); ask() })
    }
    else if (kind === JOB.open) {
      // Anything else, such as javascript:, could run code in this page.
      if (/^(https?|mailto|tel):/i.test(name)) window.open(name, "_blank", "noopener")
      else console.warn("not opened:", name)
    }
    else if (kind === JOB.address) places.show(name, head)
    else if (kind === JOB.visit) places.visit(to => answer(id, RESULT.done, "", new TextEncoder().encode(to)))
    else if (kind === JOB.texts) texts(body)
    // Not from inside run(), which is still taking orders.
    else if (DEVICE[kind]) DEVICE[kind]({ ms, name, head, body }, (code, bytes) => queueMicrotask(() => answer(id, code, "", bytes)))
    else if (kind === JOB.forget) { running.get(id)?.(); running.delete(id) }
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
    for (let order; (order = next()); ) carryOut(...order)
  }
  return run
}
