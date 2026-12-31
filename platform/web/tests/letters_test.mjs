// Opens a website whose fonts come in two parts, and looks at what is on the screen when a letter needs the second one.
//   platform/web/build.sh notes && NODE_PATH=$(npm root -g) node platform/web/tests/letters_test.mjs
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname } from "node:path"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const KINDS = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm" }
const page_text = await readFile("out/notes/index.html", "utf8")
const rest = page_text.match(/file: ?"([^"]+\.fonts)"/)?.[1]
assert(rest, "the fonts of notes come in one part")
const all = await readFile(execFileSync("sh", ["tools/flodd", "letters", "notes"], { encoding: "utf8" }).trim())
assert((await readFile(`out/notes/${rest}`)).length < all.length * 0.6, "the second part has letters of the first one again")
// `late` is how long the second part takes, or null when it never comes.
let asked = [], late = 0
const server = createServer(async (req, res) => {
  const path = req.url === "/" ? "/index.html" : req.url.split("?")[0]
  // What a browser gets in advance would hide what this looks for.
  if (req.headers["sec-purpose"]?.startsWith("prefetch")) return res.writeHead(503).end()
  asked.push(path.slice(1))
  if (path.slice(1) === rest) {
    if (late === null) return res.writeHead(503).end()
    await new Promise(done => setTimeout(done, late))
  }
  try {
    const body = await readFile(`out/notes${path}`)
    res.writeHead(200, { "Content-Type": KINDS[extname(path)] ?? "application/octet-stream" }).end(body)
  } catch { res.writeHead(404).end() }
})
await new Promise(done => server.listen(0, "127.0.0.1", done))
const browser = await chromium.launch()
const wait = ms => new Promise(done => setTimeout(done, ms))

// Types `text` into the first field and answers the screen at the end, and every other one on the way that was not there before.
async function typed(text, { delay, whole = false, chip = false, words = 1500 }) {
  late = delay
  asked = []
  const context = await browser.newContext({ viewport: { width: 420, height: 700 }, serviceWorkers: "block" })
  const page = await context.newPage()
  // As if the site had come with all letters at once.
  if (whole) {
    await page.route("**/*.fonts", route => route.fulfill({ body: all }))
    await page.route("**/", route => route.fulfill({ contentType: "text/html", body: page_text.replace(/letters: ?\/\[[^\]]*\]\//, "letters: /(?!)/") }))
  }
  await page.goto(`http://127.0.0.1:${server.address().port}/${chip ? "" : "#cpu"}`)
  await page.waitForFunction(() => window.flodd)
  await wait(400)
  const early = asked.includes(rest)
  await page.mouse.click(150, 94)
  await page.keyboard.insertText("abc ")
  await wait(300)
  const seen = []
  const shot = async () => (await page.locator("#app").screenshot()).toString("base64")
  const before = await shot()
  await page.keyboard.insertText(text)
  for (const end = Date.now() + words; Date.now() < end;) { const now = await shot(); if (now !== seen.at(-1)) seen.push(now) }
  await context.close()
  return { before, seen, early, asked: asked.includes(rest) }
}

const text = "Zoë łódź"
// One after the other, because a busy computer would show other screens on the way.
for (const chip of [false, true]) {
  const whole = await typed(text, { whole: true, delay: 0, chip }), quick = await typed(text, { delay: 0, chip })
  const slow = await typed(text, { delay: 700, chip }), never = await typed(text, { delay: null, chip })
  assert(!quick.early, "the second part comes although no letter needs it")
  assert(quick.asked && slow.asked, "nobody asks for the second part")
  const known = new Set([whole.before, ...whole.seen])
  assert(whole.seen.at(-1) !== whole.before)
  assert(known.has(quick.before) && known.has(slow.before), "texts look different with the first part")
  for (const [name, run] of Object.entries({ quick, slow })) {
    assert(run.seen.every(screen => known.has(screen)), `${name}: a screen was shown that all letters at once never give`)
    assert(known.has(run.seen.at(-1)) && run.seen.at(-1) !== run.before, `${name}: the word is missing`)
  }
  assert(never.seen.at(-1) !== never.before && !known.has(never.seen.at(-1)), "without the second part the system has to draw the word")
  console.log(`ok: a word is shown once its letters are there and only then, and without a network the system draws it (${chip ? "graphics chip" : "software"})`)
}
await browser.close()
server.close()
