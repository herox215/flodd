// A new app catches the mouse, on X11 and, where sway is, on Wayland too:
//   node platform/linux/tests/catch_test.mjs
// Needs what platform/linux/build.sh needs, and xvfb and xdotool.
import assert from "node:assert/strict"
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { once } from "node:events"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { fileURLToPath } from "node:url"

const flodd = fileURLToPath(new URL("../../../flodd", import.meta.url))
const APP = `namespace caught

@derive(Copy, Eq, flodd.Keep) enum Msg { Start, Play, Mouse }

@derive(flodd.Keep) struct State { mouse: flodd.CaughtMouse = flodd.CaughtMouse.new(), x: f32 = 0.0, y: f32 = 0.0, wheel: f32 = 0.0, left: u32 = 0, right: u32 = 0, clicks: u32 = 0 }

fn on(mut s: State, move m: Msg, mut w: flodd.Work<Msg>) {
    match m {
        .Play => { s.clicks += 1; s.mouse = w.catch_mouse(.Mouse) }
        .Mouse => {
            s.mouse.hear(mut w, .Mouse)
            s.x += s.mouse.x
            s.y += s.mouse.y
            s.wheel += s.mouse.wheel
            if s.mouse.hit(.Left) { s.left += 1 }
            if s.mouse.hit(.Right) { s.right += 1 }
            if s.mouse.has(.Left) && s.mouse.has(.Right) { s.mouse.free(mut w) }
        }
        .Start => {}
    }
    let _ = w.save("said", std.bytes.of_str("{\\"caught\\":\${s.mouse.is_caught()},\\"x\\":\${s.x},\\"y\\":\${s.y},\\"wheel\\":\${s.wheel},\\"left\\":\${s.left},\\"right\\":\${s.right},\\"clicks\\":\${s.clicks}}"))
}

fn view(s: State, mut ui: flodd.Ui<Msg>) {
    let th = flodd.Theme.light()
    ui.column(flodd.Style { w: .Fill, h: .Fill }) { mut ui =>
        ui.tappable(flodd.Style { w: .Fill, h: .Fill, main: .Center, cross: .Center }, .Play) { mut ui => ui.text("Play \${s.clicks}", th.title()) }
    }
}
`

const dir = mkdtempSync(join(tmpdir(), "flodd-catch-")), said = join(dir, "data/flodd/caught/said")
const env = { ...process.env, XDG_DATA_HOME: join(dir, "data"), GSETTINGS_BACKEND: "memory" }
const run = (...words) => execFileSync(words[0], words.slice(1), { cwd: dir, env, stdio: ["ignore", "pipe", "inherit"] })
const state = () => { try { return JSON.parse(readFileSync(said, "utf8")) } catch { return {} } }
const seen = async (what, fits) => {
  for (let i = 0; i < 100; i++) { if (fits(state())) return; await sleep(30) }
  assert.fail(`${what}: ${JSON.stringify(state())}`)
}
const has = name => !spawnSync("sh", ["-c", `command -v ${name}`]).status
const children = []
const start = (words, more = {}) => { const child = spawn(words[0], words.slice(1), { env, stdio: ["ignore", "ignore", "inherit"], ...more }); children.push(child); return child }
const end = async () => { for (const child of children.splice(0).reverse()) if (child.exitCode === null && child.signalCode === null) { child.kill(); await once(child, "exit") } }

// What a person does, with a hand for each system. `click` takes 1 left and 3 right.
async function play({ goto, by, click, down, up, wheel, escape, place }) {
  rmSync(said, { force: true })
  await goto(400, 300)
  for (let i = 0; i < 50 && !state().caught; i++) { await click(1); await sleep(200) }
  await seen("a click catches the mouse", s => s.caught)
  const { clicks } = state()
  // Much further than the screen is wide.
  // Each step is waited for: an app that gets no time cannot bring the mouse back to the middle, and the edge of this small screen would stop it.
  for (let i = 1; i <= 20; i++) { await by(90, -30); await seen("it has no edge", s => s.x === 90 * i && s.y === -30 * i) }
  await by(-7, 3)
  await seen("the other way", s => s.x === 1793 && s.y === -597)
  await click(1)
  await click(3)
  await seen("its buttons", s => s.left === 1 && s.right === 1)
  await wheel()
  await seen("its wheel", s => s.wheel === 100)
  assert.equal(state().clicks, clicks, "a click pressed what is on the screen")
  await escape()
  await seen("Escape frees it", s => !s.caught)
  if (place) assert.deepEqual(place(), [400, 300], "the mouse is where it was")
  await by(20, 20)
  await sleep(100)
  assert.equal(state().x, 1793)
  await click(1)
  await seen("once more", s => s.caught && s.clicks === clicks + 1)
  // The app gives it back by itself.
  await down(1)
  await down(3)
  await seen("the app frees it", s => !s.caught && s.left === 2)
  await up(1)
  await up(3)
}

try {
  run(flodd, "create", "--name", "Caught", "--platforms", "linux")
  rmSync(join(dir, "app_tests.blood"))
  writeFileSync(join(dir, "app.blood"), APP)
  run(flodd, "build", "debug")
  const app = join(dir, "build/debug/linux/caught")

  const screen = start(["Xvfb", "-noreset", "-displayfd", "3", "-screen", "0", "960x720x24"], { stdio: ["ignore", "ignore", "ignore", "pipe"] })
  env.DISPLAY = `:${String((await once(screen.stdio[3], "data"))[0]).trim()}`
  env.GDK_BACKEND = "x11"
  start([app])
  const x = (...words) => run("xdotool", ...words.map(String))
  const hand = {
    goto: (left, top) => x("mousemove", left, top), by: (dx, dy) => x("mousemove_relative", "--", dx, dy), click: n => x("click", n), down: n => x("mousedown", n),
    up: n => x("mouseup", n), wheel: () => x("click", 5), escape: () => x("key", "Escape"), place: () => x("getmouselocation").toString().match(/\d+/g).slice(0, 2).map(Number)
  }
  await play(hand)
  children.pop().kill()
  console.log("X11 ok")

  if (has("sway")) {
    // sway in a window of that screen, so that the same hand plays.
    env.XDG_RUNTIME_DIR = join(dir, "run")
    mkdirSync(env.XDG_RUNTIME_DIR, { mode: 0o700 })
    writeFileSync(join(dir, "sway.conf"), "output * resolution 960x720\ndefault_border none\n")
    Object.assign(env, { WLR_BACKENDS: "x11", WLR_RENDERER: "pixman", GDK_BACKEND: "wayland" })
    start(["sway", "-c", join(dir, "sway.conf")], { stdio: "ignore" })
    const socket = () => readdirSync(env.XDG_RUNTIME_DIR).find(name => /^wayland-\d+$/.test(name))
    for (let i = 0; i < 100 && !socket(); i++) await sleep(50)
    env.WAYLAND_DISPLAY = socket()
    start([app])
    // sway reckons the way from where it holds the mouse.
    await play({ ...hand, by: (dx, dy) => { x("mousemove", 400 + dx, 300 + dy); x("mousemove", 400, 300) }, place: null })
    console.log("Wayland ok")
  } else console.log("no sway here, so nothing was tried on Wayland")
} finally {
  await end()
  rmSync(dir, { recursive: true, force: true })
}
