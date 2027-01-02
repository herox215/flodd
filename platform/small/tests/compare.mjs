// Uses an app from two modules in the same random way: node compare.mjs MODULE.wasm MODULE.wasm [STEPS]. Everything they answer has to be equal.
import fs from "node:fs"
import crypto from "node:crypto"
import path from "node:path"

const FONTS = fs.readFileSync(new URL("../../../assets/WorkSans.fonts", import.meta.url))
const WORDS = ["a", "Milk", "ß€", "\n", "hello world ", "שלום", "😀", "x".repeat(300)], STEPS = Number(process.argv[4] ?? 1500), ROOM = 1 << 20, PIXELS = 1700 * 1700
const files = process.argv.slice(2, 4)

// Always the same numbers, so that a difference can be found again.
let seed = 1
const random = () => (seed = seed * 48271 % 2147483647) / 2147483647
const pick = list => list[Math.floor(random() * list.length)]

const apps = files.map(file => {
  const e = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(file)), {}).exports
  e.__wasm_call_ctors?.()
  const room = size => e.blood_alloc(size, 16) >>> 0
  const put = bytes => {
    const at = room(Math.max(bytes.length, 1))
    new Uint8Array(e.memory.buffer, at, bytes.length).set(bytes)
    return [at, bytes.length]
  }
  const app = e.fl_open(390, 844, 2, ...put(FONTS))
  // New memory may hold what was there before, which is no answer of the app.
  const empty = size => { const at = room(size); new Uint8Array(e.memory.buffer, at, size).fill(0); return at }
  const pixels = empty(PIXELS * 4), damage = empty(256), words = empty(ROOM), bytes = empty(ROOM), info = empty(256)
  const hash = parts => {
    const h = crypto.createHash("sha256")
    for (const [at, size] of parts) h.update(new Uint8Array(e.memory.buffer, at, size))
    return h.digest("hex")
  }
  let spent = 0
  return {
    shown(now) {
      const extent = e.fl_size(app), count = Number(extent >> 32n) * Number(extent & 0xffffffffn), start = performance.now()
      const answer = e.fl_frame(app, now, pixels, count, damage, 64)
      spent += performance.now() - start
      return `${answer} ${hash([[pixels, count * 4]])}`
    },
    event: (...a) => e.fl_event(app, ...a),
    text(given) {
      const at = put(given)
      e.fl_text(app, ...at)
      e.blood_free(...at)
    },
    read: () => `${e.fl_semantics(app, words, ROOM / 4, bytes, ROOM, info, 64)} ${hash([[words, ROOM], [bytes, ROOM]])}`,
    orders: () => `${e.fl_work(app, bytes, ROOM)} ${hash([[bytes, ROOM]])}`,
    close: () => e.fl_close(app),
    spent: () => `${Math.round(spent)} ms`,
  }
})

let step = 0, now = 1000
function every(use) {
  const answers = apps.map(use)
  if (answers.some(answer => answer !== answers[0])) {
    console.error(`${files.join(" and ")} differ in step ${step}`)
    process.exit(1)
  }
}
const event = (kind, id = 0, a = 0, b = 0, c = 0) => every(app => app.event(kind, id, a, b, c, now))
const show = () => every(app => app.shown(now))

for (; step < STEPS; step++) {
  now += pick([1, 8, 16, 16, 16, 40, 300])
  const what = random()
  let x = random() * 390, y = random() * 844
  if (what < 0.35) {
    event(1, 1, x, y)
    for (let moves = pick([0, 0, 0, 3, 6]); moves; moves--) {
      x += random() * 120 - 60; y += random() * 180 - 90; now += 8
      event(2, 1, x, y)
      show()
    }
    now += pick([20, 60, 700])
    event(pick([3, 3, 3, 4]), 1, x, y)
  } else if (what < 0.45) event(5, pick([0, 4, 8]), x, y, random() * 600 - 300)
  else if (what < 0.6) event(6, Math.floor(random() * 21), pick([0, 1]))
  else if (what < 0.75) {
    const given = new TextEncoder().encode(pick(WORDS))
    every(app => app.text(given))
  } else if (what < 0.78) event(7, 0, pick([390, 600, 320, 844]), pick([844, 500, 390]), pick([1, 1.5, 2]))
  else if (what < 0.8) event(11, 0, pick([1, 1.3, 2]))
  else if (what < 0.87) event(12, 0, x, y)
  else if (what < 0.95) every(app => app.read())
  else every(app => app.orders())
  for (let frames = pick([1, 1, 3]); frames; frames--) { show(); now += 16 }
}
every(app => app.close())
console.log(`ok: ${files.map(f => path.basename(f)).join(" and ")} are the same in ${STEPS} steps, ${apps.map(app => app.spent()).join(" and ")} for the frames`)
