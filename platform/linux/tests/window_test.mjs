// Uses the window of a new app as a person does, with a mouse and a keyboard:
//   node platform/linux/tests/window_test.mjs
// Needs what platform/linux/build.sh needs, and xvfb, xdotool, setxkbmap and ImageMagick.
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { fileURLToPath } from "node:url"

const flodd = fileURLToPath(new URL("../../../flodd", import.meta.url)), keyring = fileURLToPath(new URL("keyring.c", import.meta.url))
const LONG = "https://example.org/Ä/".repeat(20)
const APP = `namespace windowed

@derive(Eq, flodd.Keep) enum Msg { Start, Beat, Typed(str), Pressed, Hurry, Kept, Read, Second, Saved, Loaded }

@derive(flodd.Keep) struct State { beats: u32 = 0, hurries: u32 = 0, text: str = "", pressed: str = "", secret: str = "", loaded: str = "" }

fn on(mut s: State, move m: Msg, mut w: flodd.Work<Msg>) {
    match m {
        .Start => {
            let _ = w.after(50.0, .Beat)
            let _ = w.shortcuts(["Mod+K"], .Pressed)
            let _ = w.keep_secret("first", "one", .Kept)
            let _ = w.save_then("${LONG}", [52], .Saved)
        }
        .Beat => {
            s.beats += 1
            let _ = w.after(50.0, .Beat)
            let _ = w.save("said", std.bytes.of_str("{\\"beats\\":\${s.beats},\\"hurries\\":\${s.hurries},\\"text\\":\\"\${s.text}\\",\\"pressed\\":\\"\${s.pressed}\\",\\"secret\\":\\"\${s.secret}\\",\\"loaded\\":\\"\${s.loaded}\\"}"))
        }
        .Typed(t) => s.text = t
        .Pressed => s.pressed = if w.reply() is .Ok(r) { r.text() } else { "none" }
        .Hurry => { s.hurries += 1; let _ = w.after(0.0, .Hurry) }
        .Kept => { let _ = w.secret("first", .Read) }
        .Read => { let _ = w.keep_secret("second", if w.reply() is .Ok(r) { r.text() } else { "none" }, .Second) }
        .Second => s.secret = if w.reply().is_ok() { "kept" } else { "lost" }
        .Saved => { let _ = w.load("${LONG}", .Loaded) }
        .Loaded => s.loaded = if w.reply() is .Ok(r) { r.text() } else { "none" }
    }
}

fn view(s: State, mut ui: flodd.Ui<Msg>) {
    let th = flodd.Theme.light()
    ui.column(flodd.Style { w: .Fill, h: .Fill }) { mut ui =>
        ui.text_field(s.text, "Type", th) { t => .Typed(t.clone()) }
        ui.button("Hurry", th, .Hurry)
        ui.text("\${s.hurries}", flodd.TextStyle { size: 40.0 })
    }
}
`

const dir = mkdtempSync(join(tmpdir(), "flodd-window-")), said = join(dir, "data/flodd/windowed/said")
const run = (...words) => execFileSync(words[0], words.slice(1), { cwd: dir, env, maxBuffer: 1 << 24, stdio: ["ignore", "pipe", "inherit"] })
const state = () => existsSync(said) ? JSON.parse(readFileSync(said, "utf8")) : {}
const seen = async (what, fits) => {
  for (let i = 0; i < 100; i++) { if (fits(state())) return; await sleep(50) }
  assert.fail(`${what}: ${JSON.stringify(state())}`)
}
const env = { ...process.env, LD_LIBRARY_PATH: dir, KEYRING: join(dir, "keyring"), XDG_DATA_HOME: join(dir, "data"), GSETTINGS_BACKEND: "memory" }
let screen, app
try {
  run(flodd, "create", "--name", "Windowed", "--platforms", "linux")
  rmSync(join(dir, "app_tests.blood"))
  writeFileSync(join(dir, "app.blood"), APP)
  run("sh", "-c", `clang -shared -fPIC "$0" $(pkg-config --cflags --libs gio-2.0) -o libsecret-1.so.0`, keyring)
  run(flodd, "build", "debug")

  screen = spawn("Xvfb", ["-displayfd", "3", "-screen", "0", "1024x768x24"], { stdio: ["ignore", "ignore", "ignore", "pipe"] })
  env.DISPLAY = `:${String((await once(screen.stdio[3], "data"))[0]).trim()}`
  app = spawn(join(dir, "build/debug/linux/windowed"), [], { env, stdio: ["ignore", "inherit", "inherit"] })
  await seen("the app does not run", s => s.beats)

  // Each secret waits for the one before, and what the app orders with an answer happens once.
  await seen("secrets", s => s.secret === "kept")
  assert.equal(readFileSync(env.KEYRING, "utf8"), "keep first\nread first\nkeep second\n")
  // A key can be longer than the name of a file.
  await seen("a long key", s => s.loaded === "4")

  run("xdotool", "mousemove", "300", "20", "click", "1", "type", "ab")
  await seen("typing", s => s.text === "ab")
  // Ctrl and A, C, V and K by their places. With a Russian keyboard they give other letters.
  run("setxkbmap", "ru,us")
  await sleep(300)
  run("xdotool", "keydown", "37", "key", "38", "key", "54", "keyup", "37", "key", "End", "keydown", "37", "key", "55", "keyup", "37", "key", "38")
  await seen("copying with a Russian keyboard", s => s.text === "ababф")
  run("xdotool", "keydown", "37", "key", "45", "keyup", "37")
  await seen("a shortcut with a Russian keyboard", s => s.pressed === "Mod+K")

  // An app that orders the next timer at once still draws.
  run("xdotool", "mousemove", "40", "70", "click", "1")
  await seen("timers", s => s.hurries > 1000)
  const shot = () => run("import", "-window", "root", "gray:-")
  await sleep(300)
  const before = shot()
  await sleep(300)
  assert(!before.equals(shot()), "the window stands still")
  assert.equal(app.exitCode, null)
  console.log("ok")
} finally {
  for (const child of [app, screen]) if (child && child.exitCode === null && child.signalCode === null) { child.kill(); await once(child, "exit") }
  rmSync(dir, { recursive: true, force: true })
}
