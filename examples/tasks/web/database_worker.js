// Runs SQLite beside the page, for database.js. The databases lie in the browser's private folder "flodd" for the site, which
// only a worker may use without waiting. platform/database/web makes the module.
//
// One tab at a time may have a database open. A tab that wants one tells the others, and the one that has it closes it after
// the work it has in hand.
const REFUSED = 5, STORAGE = 4
let e, memory, last
const open = new Map() // by name: where the C code keeps the database, how to let go of its lock, and its files
const files = [] // by the number that the C code knows them by
const wanted = new Set()
const channel = new BroadcastChannel("flodd databases")

const bytes = (at, n) => new Uint8Array(e.memory.buffer, at, n)
const failing = (work, bad) => { try { return work() } catch (err) { console.warn("database file:", err.message); return bad } }

// Each write to a file of the browser is slow, and SQLite writes a change as many small parts one behind the other. So they
// are put together until something else happens to the file. Before an answer everything is written. SQLite may not go on
// with a file that lacks something, so it is of no use any more after a failure and the database is opened again.
function joined(file) {
  const part = new Uint8Array(1 << 18)
  let from = 0, n = 0
  const put = (bytes, at) => { if (file.write(bytes, { at }) !== bytes.length) throw new Error("the disk is full") }
  const settle = () => {
    if (own.broken) throw new Error("an earlier write failed")
    own.broken = true
    if (n) put(part.subarray(0, n), from)
    n = 0
    own.broken = false
  }
  const settled = work => (...args) => { settle(); return file[work](...args) }
  const own = {
    broken: false, settle, read: settled("read"), truncate: settled("truncate"), getSize: settled("getSize"), flush: settled("flush"),
    close: () => { try { if (!own.broken) settle() } finally { file.close() } },
    write: (bytes, { at }) => {
      if (at !== from + n || n + bytes.length > part.length) { settle(); from = at }
      if (bytes.length > part.length) put(bytes, at)
      else { part.set(bytes, n); n += bytes.length }
      return bytes.length
    },
  }
  return own
}

const host = {
  find: (at, n) => { const name = new TextDecoder().decode(bytes(at, n)); return files.findIndex(f => f?.name === name) },
  read: (f, at, n, from) => failing(() => files[f].read(bytes(at, n), { at: from }), -1),
  write: (f, at, n, to) => failing(() => files[f].write(bytes(at, n), { at: to }), -1),
  size: f => failing(() => files[f].getSize(), -1),
  cut: (f, n) => failing(() => { files[f].truncate(n); return 0 }, 1),
  flush: f => failing(() => { files[f].flush(); return 0 }, 1),
  now: () => Date.now(),
  random: (at, n) => { crypto.getRandomValues(bytes(at, n)) },
}

// A file that is gone with the page, for a page in a single file that the browser gives no storage.
function memoryFile() {
  let data = new Uint8Array(65536), size = 0
  return {
    read: (to, { at }) => { const part = data.subarray(Math.min(at, size), Math.min(at + to.length, size)); to.set(part); return part.length },
    write: (from, { at }) => {
      if (at + from.length > data.length) { const more = new Uint8Array((at + from.length) * 2); more.set(data); data = more }
      data.set(from, at)
      size = Math.max(size, at + from.length)
      return from.length
    },
    truncate: n => { data.fill(0, n, size); size = n },
    getSize: () => size, flush() {}, close() {},
  }
}

async function storedFile(name) {
  if (!navigator.storage?.getDirectory) throw new DOMException("this page may not store anything", "SecurityError")
  const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle("flodd", { create: true })
  // A name can hold what a file name cannot.
  const file = await folder.getFileHandle(encodeURIComponent(name), { create: true })
  for (let tries = 0; ; tries++) {
    // The tab before may be closing just now.
    try { return await file.createSyncAccessHandle() } catch (err) { if (tries === 20) throw err }
    await new Promise(done => setTimeout(done, 50))
  }
}

async function start(name) {
  const release = memory ? () => {} : await new Promise(got => {
    navigator.locks.request(`flodd database ${name}`, () => new Promise(let_go => got(let_go)))
    channel.postMessage(name)
  })
  const own = [], db = { at: 0, own, release }
  try {
    for (const part of ["", "-journal", "-wal"]) {
      const file = joined(memory ? memoryFile() : await storedFile(name + part))
      file.name = name + part
      own.push(file)
      const free = files.indexOf(undefined)
      files[free < 0 ? files.length : free] = file
    }
  } catch (err) { stop(name, db); throw err }
  db.at = e.alloc(4)
  bytes(db.at, 4).fill(0)
  open.set(name, db)
  return db
}

async function begin({ module, fleeting }) {
  // Asking for the folder fails where the page may not store anything.
  if (fleeting) memory = !await navigator.storage?.getDirectory().catch(() => null)
  e = (await WebAssembly.instantiate(module, { host })).instance.exports
}

function stop(name, db = open.get(name)) {
  wanted.delete(name)
  if (!db) return
  if (db.at) { e.close(db.at); e.free(db.at) }
  for (const file of db.own) { failing(file.close); files[files.indexOf(file)] = undefined }
  open.delete(name)
  db.release()
}

async function run({ name, steps, change, count, body }) {
  const db = open.get(name) ?? await start(name)
  const lent = [new TextEncoder().encode(name + "\0"), steps, body].map(from => {
    const at = e.alloc(from.length + 1) >>> 0
    if (at) bytes(at, from.length).set(from)
    return at
  })
  if (lent.includes(0)) throw new Error("no memory")
  const result = e.run(db.at, lent[0], lent[1], steps.length, change, count, lent[2], body.length) >>> 0
  // Only now, because the memory can have grown.
  const [code, at, n] = new Uint32Array(e.memory.buffer, result, 3)
  const answer = bytes(at, n).slice()
  lent.forEach(at => e.free(at))
  for (const file of db.own) file.settle()
  return [code, code ? new TextDecoder().decode(answer) : answer]
}

onmessage = ({ data }) => {
  if (data.module) {
    last = begin(data).catch(err => console.warn("SQLite did not start:", err.message))
    return
  }
  last = last.then(() => run(data)).catch(err => [err.name === "SecurityError" ? REFUSED : STORAGE, err.message]).then(([code, answer]) => {
    if (code) postMessage({ id: data.id, code, why: answer })
    else postMessage({ id: data.id, code, body: answer }, [answer.buffer])
    if (wanted.has(data.name) || open.get(data.name)?.own.some(file => file.broken)) stop(data.name)
  })
}

channel.onmessage = ({ data: name }) => {
  wanted.add(name)
  last = last?.then(() => { if (wanted.has(name)) stop(name) })
}
