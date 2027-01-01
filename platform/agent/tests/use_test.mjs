// Tests `flodd use` and `flodd test --on` in real apps: node platform/agent/tests/use_test.mjs [android|linux|macos|terminal|web]...
// Needs blood, a Mac for macos, xvfb and the files of GTK for linux, tmux for terminal, and playwright for web. For android it needs what
// platform/android/build.sh does, adb, and a phone or an emulator, which ANDROID_SERIAL names when there are several.
import assert from "node:assert/strict"
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { once } from "node:events"
import fs from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import { check, flodd, has, ROOT } from "./flodd.mjs"

const PORT = 8291, SCREEN = `flodd-use-${process.pid}`
const tmux = (...words) => spawnSync("tmux", words)
const sleep = ms => new Promise(done => setTimeout(done, ms))

async function steps(use, app, kind, file) {
  const source = fs.readFileSync(file, "utf8"), write = text => fs.writeFileSync(file, text)
  await use([], 0, 'text "Count: 0"')
  await use(["tap Add one", "tap Add one"], 0, 'text "Count: 2"', 'button "Add one"')
  await use(["tap Add one", "tap Add one", "state", "why Add one", "expect state.count is 4"], 0, "state count: 3 -> 4", '~ text "Count: 3" -> "Count: 4"', "  count: 4", "in its column",
    ...kind === "terminal" ? [] : [".blood:"])
  await use(["restart", "tap Add one", "tap Add one"])
  await use(["tap Nothing", "--wait", "0"], 1, 'step 1 `tap Nothing`: nothing on the screen is named "Nothing"', "Count: 2")
  for (const [step, why] of [["key Mod+K", 'no key "Mod+K"'], ["hear Hi", "its real server"], ["system dark", "its real system"]]) await use([step], 1, `step 1 \`${step}\`: `, why)
  // A step after a change is for the new code.
  write(source.replace("Add one", "Add more"))
  await use(["tap Add more"], 0, 'text "Count: 3"')
  write(`${source}\nfn broken( {`)
  await use(["tap Add more"], 1, 'text "Count: 4"', "the newest does not compile", "hello.blood:")
  write(source.replace("s.count += 1", "{ let none: Vec<u64> = []; s.count = none[s.count] }"))
  await use(["tap Add one"], 1, "the app crashed")
  write(source)
  await use(["restart"], 0, 'text "Count: 0"')
  const shot = path.join(os.tmpdir(), `${app}.png`)
  if (kind === "terminal") {
    await early(app)
    return use([`shot ${shot}`], 1, "has no picture")
  }
  await use([`shot ${shot}`])
  assert.equal(fs.readFileSync(shot).toString("latin1", 1, 4), "PNG")
  fs.rmSync(shot)
}

// A touch that already waits for a new version of the program meets what it draws first.
async function early(app) {
  const news = fs.mkdtempSync(path.join(os.tmpdir(), "flodd-early-")), ask = Buffer.alloc(28), answer = path.join(news, "answer")
  const rows = tmux("capture-pane", "-p", "-t", SCREEN).stdout.toString().split("\n"), row = rows.findIndex(r => r.includes("Add one"))
  // The number of the request, a touch, no id, and the cell in points.
  ask.writeUInt32LE(7), ask.writeUInt32LE(4, 4), ask.writeFloatLE((rows[row].indexOf("Add one") + 0.5) * 8, 16), ask.writeFloatLE((row + 0.5) * 16, 20)
  fs.writeFileSync(path.join(news, "ask"), ask)
  tmux("new-session", "-d", "-s", `${SCREEN}-early`, "-x", "90", "-y", "24", `FLODD_DEV='${news}' '${path.join(ROOT, "out/dev", `${app}-terminal`, app)}'`)
  try {
    for (const end = Date.now() + 10_000; !fs.existsSync(answer); await sleep(20)) assert(Date.now() < end, "no answer")
    has(fs.readFileSync(answer, "latin1"), "Count: 1")
  } finally {
    tmux("kill-session", "-t", `${SCREEN}-early`)
    fs.rmSync(news, { recursive: true })
  }
}

// What was tried out becomes a test, which finds an empty app each time and leaves alone what the person saved.
async function tests(use, app, kind, file) {
  const add = ["tap New note", "type Milk", "key Enter"], folder = path.join(path.dirname(file), "tests")
  await use([...add, "expect 1 shown of 1", "see"])
  await use(["--save", "milk"], 0, `saved examples/${app}/tests/milk.steps`)
  assert(fs.readFileSync(path.join(folder, "milk.steps"), "utf8").endsWith(`${add.join("\n")}\nexpect 1 shown of 1\n`))
  await use(["restart", "expect Milk", ...add, "expect 2 shown of 2"])
  fs.writeFileSync(path.join(folder, "wrong.steps"), `# A comment\n\n${add.join("\n")}\nrestart\nexpect 2 shown of 2\n`)
  fs.writeFileSync(path.join(folder, "alone.steps"), "open notes/5\n")
  await check(["test", app, "--on", kind], 1, "1 of 2 failed", "tests/wrong.steps:7: `expect 2 shown of 2`", '  text "Milk"', "left out")
  await check(["test", app, "milk", "--on", kind], 0, "ok, 1 passed")
  await use([], 0, "2 shown of 2")
  // The steps in the app count from when it was opened.
  await use(["--save", "nothing"], 1, "not saved: a test needs a step that says")
}

// Prepared answers stand in for the server, in a new version of the code too, and somebody can change them while the app runs.
async function answers(use, app, kind, file) {
  const change = (name, from, to) => { const at = path.join(path.dirname(file), name); fs.writeFileSync(at, fs.readFileSync(at, "utf8").replace(from, to)) }
  await use(["tap Sign in", "expect Milk", 'sent POST /login {"from": "app"}', "unsent POST /items"], 0, "/api/items: 200, as prepared")
  await use(["reply GET /items 500", "tap Load", "expect Status 500"], 0, "/api/items: 500, as prepared")
  change("app.blood", '"Load"', '"Load all"')
  await use(["tap Load all", "expect Bread", "mock shop", "reply DELETE /items", "tap Load all", "tap Load all", "expect Eggs"])
  change("mocks/items.txt", "Milk", "Honey")
  await use(["tap Load all", "expect Honey"])
  change("mocks/shop.mock", "reply GET /items more.txt", "reply GET /items no.txt")
  await use([], 1, "mocks/shop.mock:4: `reply GET /items no.txt`: no.txt: ")
  change("mocks/shop.mock", "reply GET /items no.txt", "")
  change("mocks/shop.mock", "reply Battery", "# Battery")
  const test = (name, ...lines) => { fs.mkdirSync(path.join(path.dirname(file), "tests"), { recursive: true }); fs.writeFileSync(path.join(path.dirname(file), "tests", `${name}.steps`), `${lines.join("\n")}\n`) }
  test("listed", "mock shop", "tap Sign in", "expect Honey")
  test("own", "mock shop", "reply /login 401", "tap Sign in", "expect Refused with 401")
  test("other", "mock else", "tap Sign in")
  fs.writeFileSync(path.join(path.dirname(file), "mocks/else.mock"), "reply * offline\n")
  await check(["test", app, "--on", kind], 0, "tests/own.steps: `reply` works only without --on", "tests/other.steps: it needs `flodd dev --mock else`", "ok, 1 passed")
}

// Starts `flodd dev` for an app, on a Mac behind all other windows. Answers how to stop it.
function start(kind, app, home, more) {
  const dev = ["tools/flodd", "dev", app, ...more], env = { ...process.env, XDG_DATA_HOME: home, FLODD_BEHIND: "1" }
  if (kind === "terminal") {
    tmux("new-session", "-d", "-s", SCREEN, "-x", "90", "-y", "24", `cd '${ROOT}' && XDG_DATA_HOME='${home}' ${dev.join(" ")} --terminal`)
    return () => tmux("kill-session", "-t", SCREEN)
  }
  const words = { linux: ["xvfb-run", "-a", ...dev, "--window"], macos: [...dev, "--window"], android: [...dev, "--android"], web: [...dev, "--port", `${PORT}`] }[kind]
  const child = spawn(words[0], words.slice(1), { cwd: ROOT, env, stdio: "ignore", detached: true })
  return async () => { process.kill(-child.pid); if (child.exitCode === null && child.signalCode === null) await once(child, "exit") }
}

// Plays with a copy of an example, so that a test that fails leaves no change behind.
async function session(kind, example, play, ...more) {
  const app = `used_${example}_${kind}`, folder = path.join(ROOT, "examples", app), home = fs.mkdtempSync(path.join(os.tmpdir(), "flodd-use-"))
  // An app saves here on a Mac, whatever XDG_DATA_HOME says.
  const mac = kind === "macos" ? path.join(os.homedir(), "Library/Application Support/flodd", app) : ""
  for (const place of [folder, mac]) assert(!place || !fs.existsSync(place), `${place} is in the way`)
  let stop, browser, phone
  const use = (words, code = 0, ...parts) => check(["use", app, "--on", kind, ...words], code, ...parts), facts = path.join(ROOT, "out/dev", `${app}-${kind}`, "session.json")
  try {
    const own = path.join(ROOT, "platform/agent/tests", example)
    if (fs.existsSync(own)) for (const name of ["embed.blood", "package.blood"]) {
      fs.mkdirSync(folder, { recursive: true })
      fs.writeFileSync(path.join(folder, name), fs.readFileSync(path.join(ROOT, "examples/hello", name), "utf8").replace(/\bhello\b/g, example))
    }
    fs.cpSync(fs.existsSync(own) ? own : path.join(ROOT, "examples", example), folder, { recursive: true })
    for (const name of fs.readdirSync(folder).filter(n => n.endsWith(".blood"))) {
      const file = path.join(folder, name)
      fs.writeFileSync(file, fs.readFileSync(file, "utf8").replaceAll(`namespace ${example}`, `namespace ${app}`).replace(`name: "${example}"`, `name: "${app}"`))
    }
    if (fs.existsSync(own)) await check(["tool", "fill", app])
    stop = start(kind, app, home, more)
    for (const end = Date.now() + (kind === "android" ? 120_000 : 20_000); !fs.existsSync(facts); await sleep(50)) assert(Date.now() < end, `${kind} did not start`)
    if (kind === "android") phone = JSON.parse(fs.readFileSync(facts, "utf8"))
    if (kind === "web") {
      await use([], 1, `no page shows the app. Open http://localhost:${PORT}`)
      const global = execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim()
      browser = await createRequire(path.join(global, "x.js"))("playwright").chromium.launch()
      await (await browser.newPage()).goto(`http://localhost:${PORT}`)
      await sleep(1000)
    }
    await play(use, app, kind, path.join(folder, `${example}.blood`))
    console.log(`${kind}, ${example}: ok`)
  } finally {
    await browser?.close()
    await stop?.()
    // With all that it saved.
    if (phone) spawnSync("adb", ["-s", phone.serial, "uninstall", phone.package])
    for (const end = Date.now() + 5000; fs.existsSync(facts) && Date.now() < end;) await sleep(50)
    for (const place of [folder, home, mac]) if (place) fs.rmSync(place, { recursive: true, force: true })
  }
  has((await flodd("use", app, "--on", kind))[1], "no app runs on")
}

// All end before the first mistake is told, so that none leaves its app running and its copy behind.
const ends = await Promise.allSettled((process.argv.length > 2 ? process.argv.slice(2) : ["linux", "terminal", "web"]).map(async kind => {
  await session(kind, "hello", steps)
  await session(kind, "notes", tests)
  await session(kind, "shop", answers, "--mock", "shop")
}))
for (const end of ends) if (end.status === "rejected") throw end.reason
