// What `Work.save` of packages/flodd/work.blood keeps: orders 3 to 5, in the database of the browser.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./orders.js"

// Keys and bytes in the browser's database `name`. Each step waits for the one before.
export function storage(name) {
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
    // A browser can drop the connection, as Safari does while a phone rests. A new one works.
    const result = last.then(() => step(mode, use).catch(() => { db?.close(); db = undefined; return step(mode, use) }))
    last = result.catch(() => {})
    return result
  }
}

let stored
const keeps = (mode, use, done) => {
  stored ??= storage(DEVICE.store)
  return stored(mode, use).then(
    found => mode === "readwrite" ? done(RESULT.done) : found ? done(RESULT.done, found) : done(RESULT.missing),
    err => {
      console.warn("storage failed:", err.message)
      // The browser gives an embedded page no storage at all.
      done(err.name === "SecurityError" ? RESULT.refused : RESULT.storage)
    })
}
DEVICE[ORDER.load] = ({ name }, done) => {
  const told = keeps("readonly", s => s.get(name), done)
  // The first frame of an app that has saved something waits for this, see host.js. The answer itself comes right after `told`.
  try { if (localStorage.flodd) DEVICE.kept = told.then(() => new Promise(next => setTimeout(next))) } catch {}
}
DEVICE[ORDER.save] = ({ name, body }, done) => {
  // The ready-made first picture shows an app without saved data, so from now on it is left out.
  try { localStorage.flodd = 1 } catch {}
  keeps("readwrite", s => s.put(body, name), done)
}
DEVICE[ORDER.remove] = ({ name }, done) => keeps("readwrite", s => s.delete(name), done)
