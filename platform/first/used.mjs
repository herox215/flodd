// Finds out which functions of an app the first frame of a website needs, for packages/command/small/halves.blood:
//   node platform/first/used.mjs COUNTED.wasm FONTS WEBSITE.json [PAGES.json] > USED
// COUNTED.wasm is what `flodd tool counted` makes of the finished module: its functions note in its memory that they ran. USED has the same bytes.
// It starts the app with the scripts of the page, platform/web/host.js, on small and wide windows and with other systems, and lets them come as far as
// they do without the rest of the module. What it does not go through still works, but then the page waits for the rest.
import fs from "node:fs"
import path from "node:path"

const NOTES = 1024 // bytes at the start of the memory
const MOST = 20 // pages
const FRAMES = 30, STEP = 100 // ms
const PATIENCE = 5000 // ms for the start
const [module, fonts, website, pages] = process.argv.slice(2)
const json = file => JSON.parse(fs.readFileSync(file, "utf8")), names = json(website).pictures.map(file => path.basename(file))
const letters = fs.readFileSync(fonts), code = fs.readFileSync(module), used = new Uint8Array(NOTES)

// As much of a browser as the scripts use until then.
let time, frames, drawn, instance, dark, wide
const nothing = () => {}, never = new Promise(nothing), shape = (w, h) => ({ left: 0, top: 0, right: w, bottom: h, width: w, height: h })
// Each letter of the system is half as wide as high, which is about what they are.
const paint = {
  canvas: {}, save: nothing, beginPath: nothing, rect: nothing, clip: nothing, fillText: nothing, restore: nothing, clearRect: nothing, putImageData() { drawn = true },
  measureText(text) {
    const high = parseFloat(paint.font.split(" ")[1]), width = text.length * high / 2
    return { width, actualBoundingBoxLeft: 0, actualBoundingBoxRight: width, actualBoundingBoxAscent: high * 0.8, actualBoundingBoxDescent: high * 0.2 }
  },
  getImageData: (x, y, w, h) => ({ data: new Uint8Array(w * h * 4).fill(128) }),
}
const canvas = () => ({ dataset: {}, style: {}, getContext: () => paint, getBoundingClientRect: () => shape(innerWidth, innerHeight) })
const later = setTimeout, start_of = WebAssembly.instantiate
const browser = {
  document: { getElementById: () => null, querySelector: () => null, createElement: canvas, addEventListener: nothing, documentElement: { dataset: {} }, baseURI: "https://localhost/", timeline: { get currentTime() { return time } } },
  navigator: { onLine: true, userAgent: "", platform: "" }, history: { state: null, replaceState: nothing, pushState: nothing },
  addEventListener: nothing, getComputedStyle: () => ({ fontSize: "16px" }), ImageData: class { data = { set: nothing } },
  matchMedia: query => ({ matches: query.includes("scheme: dark") || query.includes("motion") || query.includes("contrast") ? dark : wide, addEventListener: nothing }),
  requestAnimationFrame: next => frames.push(next), cancelAnimationFrame(id) { frames[id - 1] = nothing },
  // Files come after the rest of the module.
  fetch: () => never,
  // After the first frame no time ends, so `start` waits for the rest for ever.
  setTimeout: (next, ms = 0) => drawn || ms ? 0 : later(next, 0),
}
for (const [name, value] of Object.entries(browser)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
globalThis.window = globalThis
// Node starts modules of its own, too.
WebAssembly.instantiate = async (given, ...more) => { const all = await start_of(given, ...more); if (given === code) instance = all.instance; return all }

const { DEVICE } = await import("../web/jobs.js"), { ORDER, RESULT } = await import("../web/numbers.js"), { start } = await import("../web/host.js")
for (const file of ["now", "gear"]) await import(`../web/${file}.js`)
let loads
DEVICE[ORDER.load] = (_, done) => { loads.push(() => done(RESULT.missing)) }
DEVICE.matter = () => nothing

const rest = () => new Promise(done => setImmediate(done))

async function go(address, language, [w, h, scale], other) {
  Object.assign(globalThis, { innerWidth: w, innerHeight: h, devicePixelRatio: scale, visualViewport: { width: w, scale: 1 }, location: new URL(`https://localhost/#${encodeURI(address)}`) })
  document.documentElement.clientWidth = w
  Object.assign(navigator, { language: language || "en-US", languages: [language || "en-US"] })
  Object.assign(document.documentElement.dataset, language && { language, languages: language })
  time = 0; frames = []; loads = []; drawn = false; dark = other; wide = w > 700
  const started = start({ wasm: code, fonts: letters, pictures: Object.fromEntries(names.map(name => [name, name])), canvas: canvas(), paths: null })
  // It only ends when something is wrong.
  started.catch(err => { throw err })
  // The first frame can take more than one, such as when the system has to measure words.
  for (const from = performance.now(); !drawn && !frames.length && performance.now() - from < PATIENCE;) await new Promise(done => later(done, 1))
  // What moves at the start, and what the app does when it hears that nothing is saved.
  for (let i = 0; i < FRAMES; i++) {
    await rest()
    if (drawn) for (const answer of loads.splice(0)) answer()
    time += STEP
    for (const next of frames.splice(0)) next(time)
  }
  new Uint8Array(instance.exports.memory.buffer, 0, NOTES).forEach((bits, i) => { used[i] |= bits })
}

const PHONE = [390, 844, 3], DESK = [1280, 800, 1]
for (const { address, language } of pages ? json(pages).slice(0, MOST) : [{ address: "", language: "" }]) {
  await go(address, language, PHONE, false)
  await go(address, language, DESK, true)
}
// The start is what most people open, so it has more windows.
for (const [i, size] of [[320, 568, 2], [360, 740, 3], [412, 823, 1.75], [768, 1024, 2], [1920, 1080, 1]].entries()) await go("", "", size, i % 2 > 0)
fs.writeFileSync(1, used)
